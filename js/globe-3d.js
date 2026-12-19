// The real 3D globe, drawn with WebGL through three.js.
//
// What's on it:
//   - the Earth itself, from NASA's Blue Marble (day) and Earth at Night
//     pictures (assets/earth/), with the real day and night line: the side
//     facing the Sun right now is lit, and city lights show on the dark side
//   - country borders and country names (assets/borders.json), with more
//     names showing as you zoom in
//   - or, in "Dots" look, the original style: about 11,000 dots for land
//     (assets/land-dots.json) on a sea in the page's colors
//   - a soft orange glow around the edge
//   - one pin per place, taller when more stories happen there, with a ring
//     that pulses outward, and the place's name once you zoom in
//
// You spin it by dragging. A flick keeps it turning for a moment, then it
// slows down and goes back to a gentle spin. Pinch, scroll or use the + and
// − buttons to zoom; double-tap a spot to zoom in on it. The arrow keys,
// + and − work too once the globe has keyboard focus.
//
// It only draws while it's on screen, so it costs nothing while you read
// further down the page. Phones and slower computers get the smaller Earth
// pictures; the sharper ones only download on a big screen once you zoom.
//
// Colors come from the CSS variables in css/styles.css, so dark mode and
// any fork's colors apply here too.

import * as THREE from "../assets/vendor/three/three.module.min.js";
import { reducedMotion } from "./dom.js";

const RAD = Math.PI / 180;
const FOV = 35;              // camera's field of view, in degrees
const FIT = 1.24;            // how much of the view the globe and pins need (radius 1 plus room)
const MAX_TILT = 1.25;       // how far you can tilt toward a pole, in radians
const TAP_RADIUS = 26;       // how close (in CSS pixels) a tap must land to a pin
const SPIN_SPEED = 0.00006;  // gentle spin, radians per millisecond
export const MIN_ZOOM = 1;
export const MAX_ZOOM = 6;   // 6 times closer than the whole-globe view

// Pass colors straight through. The page's colors are already what we want
// on screen, so three.js shouldn't convert them.
THREE.ColorManagement.enabled = false;

// lat/lon in degrees -> a point on a sphere of radius r.
// Longitude 0 faces the camera when the globe isn't turned.
function toVector(lat, lon, r = 1) {
  const phi = lat * RAD;
  const lambda = lon * RAD;
  return new THREE.Vector3(r * Math.cos(phi) * Math.sin(lambda), r * Math.sin(phi), r * Math.cos(phi) * Math.cos(lambda));
}

function cssColor(element, name, fallback) {
  const value = getComputedStyle(element).getPropertyValue(name).trim();
  return new THREE.Color(value || fallback);
}

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

// Where the Sun is overhead right now, as lat/lon. A well-known short
// formula (good to about a degree), which is plenty to draw the day and
// night line.
export function sunPosition(date = new Date()) {
  const d = (date.getTime() - Date.UTC(2000, 0, 1, 12)) / 86400000; // days since J2000
  const g = (357.529 + 0.98560028 * d) * RAD;                         // mean anomaly
  const q = 280.459 + 0.98564736 * d;                                 // mean longitude
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD; // ecliptic longitude
  const e = (23.439 - 0.00000036 * d) * RAD;                          // tilt of Earth's axis
  const declination = Math.asin(Math.sin(e) * Math.sin(L));
  const rightAscension = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
  const siderealDegrees = (18.697374558 + 24.06570982441908 * d) * 15;
  let lon = (rightAscension / RAD - siderealDegrees) % 360;
  if (lon < -180) lon += 360;
  if (lon > 180) lon -= 360;
  return { lat: declination / RAD, lon };
}

export function createGlobe3D(container, { groups, land, borders, center, onPin, isPaused, look = "live", sharp = false, onZoom = () => {} }) {
  // ----- Renderer, scene and camera -----
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.setClearColor(0x000000, 0); // see-through, so the card shows behind
  const canvas = renderer.domElement;
  canvas.setAttribute("role", "img");
  canvas.setAttribute("tabindex", "0");
  canvas.setAttribute("aria-label", "3D globe with a pin for each story. Drag to spin, pinch or scroll to zoom. With keyboard focus, the arrow keys spin it and plus and minus zoom. The place buttons below it open the same stories.");

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.01, 100);
  const globe = new THREE.Group(); // everything that spins
  scene.add(globe);

  // ----- Sea (the "Dots" look) -----
  const seaMaterial = new THREE.ShaderMaterial({
    uniforms: { sea: { value: new THREE.Color() }, rim: { value: new THREE.Color() } },
    vertexShader: `
      varying vec3 vNormal;
      void main() {
        vNormal = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 sea;
      uniform vec3 rim;
      varying vec3 vNormal;
      void main() {
        // Light from the top left, and a warm edge (stronger where the
        // surface turns away from us, which is what an atmosphere does).
        float light = 0.82 + 0.22 * max(dot(vNormal, normalize(vec3(-0.5, 0.6, 0.7))), 0.0);
        float edge = pow(1.0 - max(vNormal.z, 0.0), 3.0);
        gl_FragColor = vec4(mix(sea * light, rim, edge * 0.55), 1.0);
      }`,
  });
  const sea = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 48), seaMaterial);
  globe.add(sea);

  // ----- Land dots (the "Dots" look) -----
  const positions = new Float32Array(land.length * 3);
  land.forEach(([lat, lon], i) => toVector(lat, lon, 1.003).toArray(positions, i * 3));
  const landGeometry = new THREE.BufferGeometry();
  landGeometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const landMaterial = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { color: { value: new THREE.Color() }, scale: { value: 300 }, size: { value: 0.0105 } },
    vertexShader: `
      uniform float scale;
      uniform float size;
      varying float vFacing;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        // How squarely this dot faces us: 1 in the middle, 0 at the edge.
        vFacing = dot(normalize(normalMatrix * position), normalize(-mv.xyz));
        gl_PointSize = size * scale / -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform vec3 color;
      varying float vFacing;
      void main() {
        // Points are squares. Cut them into circles.
        vec2 c = gl_PointCoord - 0.5;
        if (dot(c, c) > 0.25) discard;
        // Fade dots out as they turn toward the edge.
        gl_FragColor = vec4(color, smoothstep(0.0, 0.4, vFacing));
      }`,
  });
  const landDots = new THREE.Points(landGeometry, landMaterial);
  globe.add(landDots);

  // ----- The Earth itself (the "Day and night" and "Daylight" looks) -----
  // three.js wraps a picture round a sphere starting from a different side
  // than our lat/lon math, so the sphere is turned a quarter turn to match.
  const earthMaterial = new THREE.ShaderMaterial({
    uniforms: {
      dayMap: { value: null },
      nightMap: { value: null },
      sun: { value: new THREE.Vector3(0, 0, 1) }, // toward the Sun, in view space
      live: { value: 1 },                         // 1 = day and night, 0 = daylight everywhere
      rim: { value: new THREE.Color() },
      lights: { value: new THREE.Color("#ffc27a") },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormal;
      void main() {
        vUv = uv;
        vNormal = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform sampler2D dayMap;
      uniform sampler2D nightMap;
      uniform vec3 sun;
      uniform float live;
      uniform vec3 rim;
      uniform vec3 lights;
      varying vec2 vUv;
      varying vec3 vNormal;
      void main() {
        vec3 n = normalize(vNormal);
        vec3 day = texture2D(dayMap, vUv).rgb;
        vec3 night = texture2D(nightMap, vUv).rgb;

        // Daylight everywhere: a soft light from the top left.
        vec3 flat_ = day * (0.88 + 0.22 * max(dot(n, normalize(vec3(-0.5, 0.6, 0.7))), 0.0));

        // Day and night: lit by the real Sun, with a soft dusk band, and
        // the city lights picture (warmed up a little) on the dark side.
        float facing = dot(n, normalize(sun));
        float dayAmount = smoothstep(-0.10, 0.20, facing);
        vec3 lit = day * (0.50 + 0.80 * clamp(facing + 0.35, 0.0, 1.0));
        vec3 dark = night * 1.35 * mix(vec3(1.0), lights, 0.45) + day * 0.08;
        vec3 sunlit = mix(dark, lit, dayAmount);

        vec3 color = mix(flat_, sunlit, live);
        // A thin warm atmosphere at the edge.
        float edge = pow(1.0 - max(n.z, 0.0), 3.0);
        gl_FragColor = vec4(mix(color, rim, edge * 0.45), 1.0);
      }`,
  });
  const earth = new THREE.Mesh(new THREE.SphereGeometry(1, 128, 64), earthMaterial);
  earth.rotation.y = -Math.PI / 2;
  earth.visible = false;
  globe.add(earth);

  // ----- Country borders -----
  const borderMaterial = new THREE.LineBasicMaterial({ transparent: true, depthWrite: false });
  let borderLines = null;
  if (borders?.lines?.length) {
    const segments = [];
    for (const line of borders.lines) {
      for (let i = 0; i + 3 < line.length; i += 2) {
        toVector(line[i + 1], line[i], 1.0015).toArray(segments, segments.length);
        toVector(line[i + 3], line[i + 2], 1.0015).toArray(segments, segments.length);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(segments, 3));
    borderLines = new THREE.LineSegments(geometry, borderMaterial);
    borderLines.renderOrder = 1;
    globe.add(borderLines);
  }

  // ----- Glow around the edge (doesn't need to spin) -----
  const glowMaterial = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
    uniforms: { glow: { value: new THREE.Color() }, strength: { value: 1 } },
    vertexShader: `
      varying vec3 vNormal;
      void main() {
        vNormal = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 glow;
      uniform float strength;
      varying vec3 vNormal;
      void main() {
        // We see the inside of a slightly bigger sphere. Its normals point
        // away from us most strongly right next to the globe's edge, and
        // turn sideways at its own edge, so this fades the glow outward.
        float i = pow(clamp(-vNormal.z * 2.1, 0.0, 1.0), 3.0) * strength;
        gl_FragColor = vec4(glow, clamp(i, 0.0, 1.0));
      }`,
  });
  const glow = new THREE.Mesh(new THREE.SphereGeometry(1.14, 64, 48), glowMaterial);
  scene.add(glow);

  // ----- Earth pictures -----
  // The small pair loads first. The sharp pair only on a big screen, and
  // only once you zoom in far enough to see the difference.
  const loader = new THREE.TextureLoader();
  const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();
  let earthReady = false;
  let sharpState = sharp ? "waiting" : "never";

  function loadTexture(url) {
    return new Promise((resolve, reject) => loader.load(url, (texture) => {
      texture.anisotropy = Math.min(8, maxAnisotropy);
      resolve(texture);
    }, undefined, reject));
  }

  function loadEarth(size) {
    return Promise.all([loadTexture(`assets/earth/day-${size}.jpg`), loadTexture(`assets/earth/night-${size}.jpg`)])
      .then(([day, night]) => {
        earthMaterial.uniforms.dayMap.value?.dispose();
        earthMaterial.uniforms.nightMap.value?.dispose();
        earthMaterial.uniforms.dayMap.value = day;
        earthMaterial.uniforms.nightMap.value = night;
        earthReady = true;
        applyLook();
      });
  }

  function maybeLoadSharp() {
    if (sharpState !== "waiting" || !earthReady || zoom < 2 || currentLook === "dots") return;
    sharpState = "loading";
    loadEarth("4k").then(() => (sharpState = "done")).catch(() => (sharpState = "never"));
  }

  // ----- Pins -----
  const pinMaterial = new THREE.MeshBasicMaterial();
  const conflictMaterial = new THREE.MeshBasicMaterial(); // pins from the Conflicts tab
  const stemGeometry = new THREE.CylinderGeometry(0.0055, 0.0055, 1, 6).translate(0, 0.5, 0);
  const headGeometry = new THREE.SphereGeometry(0.024, 16, 12);
  const ringGeometry = new THREE.RingGeometry(0.022, 0.032, 40).rotateX(-Math.PI / 2);
  const UP = new THREE.Vector3(0, 1, 0);

  // A "quiet" conflict pin (the time slider, on a day with no logged
  // update for that conflict) is drawn faded and doesn't pulse.
  const quietMaterial = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.35 });
  let pinScale = 1; // pins shrink a little as you zoom in (see placeCamera)

  function makePins(list) {
    return list.map((group) => {
      const normal = toVector(group.lat, group.lon).normalize();
      const height = 0.06 + 0.03 * Math.min(group.stories.length, 6);
      const material = group.quiet ? quietMaterial : group.kind === "conflict" ? conflictMaterial : pinMaterial;
      const holder = new THREE.Group();
      holder.position.copy(normal);
      holder.quaternion.setFromUnitVectors(UP, normal); // the pin's "up" points out of the globe
      holder.scale.setScalar(pinScale);

      const stem = new THREE.Mesh(stemGeometry, material);
      stem.scale.y = height;
      const head = new THREE.Mesh(headGeometry, material);
      head.position.y = height;
      const ringMaterial = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
      const ring = new THREE.Mesh(ringGeometry, ringMaterial);
      ring.position.y = 0.002;
      ring.visible = !group.quiet;
      holder.add(stem, head, ring);
      globe.add(holder);
      const label = document.createElement("span");
      label.className = group.kind === "conflict" ? "globe-label globe-label-pin is-conflict" : "globe-label globe-label-pin";
      label.textContent = group.place;
      label.hidden = true;
      labelLayer.append(label);
      return { group, holder, head, ring, label, phase: Math.random() };
    });
  }

  // ----- Names over the globe -----
  // Plain page text laid over the canvas, so it stays sharp and readable.
  const labelLayer = document.createElement("div");
  labelLayer.className = "globe-labels";
  labelLayer.setAttribute("aria-hidden", "true");
  const countryLabels = (borders?.labels || []).map(([name, lat, lon], rank) => {
    const node = document.createElement("span");
    node.className = "globe-label globe-label-country";
    node.textContent = name;
    node.hidden = true;
    labelLayer.append(node);
    return { node, rank, local: toVector(lat, lon, 1.002), width: name.length * 6.4 + 8 };
  });

  let pins = makePins(groups);

  function ringColors() {
    const accent = pinMaterial.color;
    for (const pin of pins) pin.ring.material.color = pin.group.kind === "conflict" ? conflictMaterial.color : accent;
  }

  // Swaps in a new set of pins (the time slider moving to another day).
  function setGroups(next) {
    for (const pin of pins) {
      globe.remove(pin.holder);
      pin.ring.material.dispose();
      pin.label.remove();
    }
    hovered = null;
    pins = makePins(next);
    ringColors();
    lastLabelKey = "";
    requestDraw();
  }

  // ----- Looks -----
  let currentLook = look;
  function applyLook() {
    const showEarth = currentLook !== "dots" && earthReady;
    earth.visible = showEarth;
    sea.visible = !showEarth;
    landDots.visible = !showEarth;
    earthMaterial.uniforms.live.value = currentLook === "live" ? 1 : 0;
    applyBorderColor();
    container.dataset.look = showEarth ? currentLook : "dots";
    lastLabelKey = "";
    requestDraw();
  }

  function setLook(next) {
    currentLook = next;
    if (next !== "dots" && !earthReady) loadEarth("2k").catch(() => console.warn("Earth pictures didn't load; keeping the dots."));
    applyLook();
    maybeLoadSharp();
  }

  function applyBorderColor() {
    if (earth.visible) {
      borderMaterial.color = new THREE.Color("#ffffff");
      borderMaterial.opacity = 0.5;
    } else {
      borderMaterial.color = cssColor(container, "--globe-land", "#4a4038");
      borderMaterial.opacity = 0.35;
    }
  }

  // ----- Colors from the page's CSS -----
  function applyTheme() {
    seaMaterial.uniforms.sea.value = cssColor(container, "--globe-sea", "#fff4ea");
    seaMaterial.uniforms.rim.value = cssColor(container, "--globe-rim", "#f58220");
    earthMaterial.uniforms.rim.value = cssColor(container, "--globe-glow", "#f58220");
    landMaterial.uniforms.color.value = cssColor(container, "--globe-land", "#3a3a3a");
    glowMaterial.uniforms.glow.value = cssColor(container, "--globe-glow", "#f58220");
    glowMaterial.uniforms.strength.value = document.documentElement.dataset.theme === "dark" ? 1 : 0.7;
    const accent = cssColor(container, "--accent", "#f58220");
    const conflictColor = cssColor(container, "--conflict", "#d32f2f");
    pinMaterial.color = accent;
    conflictMaterial.color = conflictColor;
    quietMaterial.color = conflictColor;
    ringColors();
    applyBorderColor();
    requestDraw();
  }
  const themeWatcher = new MutationObserver(applyTheme);
  themeWatcher.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  // ----- Size and zoom -----
  // zoom 1 shows the whole globe. Higher numbers bring the camera closer:
  // its distance from the globe's surface shrinks by the zoom factor.
  let fitDistance = 4;
  let zoom = MIN_ZOOM;
  let targetZoom = MIN_ZOOM;
  let viewHeight = 1;
  let pixelRatio = 1;

  function placeCamera() {
    camera.position.set(0, 0, 1 + (fitDistance - 1) / zoom);
    // Coming closer makes everything bigger on screen. Land dots and pins
    // shrink a little to make up for it, so they don't cover whole countries.
    pinScale = Math.pow(zoom, -0.65);
    landMaterial.uniforms.size.value = 0.0105 * Math.pow(zoom, -0.55);
    for (const pin of pins) pin.holder.scale.setScalar(pinScale);
  }

  function resize() {
    const width = container.clientWidth;
    const height = container.clientHeight;
    if (!width || !height) return;
    pixelRatio = Math.min(window.devicePixelRatio || 1, 2); // sharper on phones, capped to save battery
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    // Back the camera off until the globe fits both ways.
    const halfHeight = Math.tan((FOV * RAD) / 2);
    const fitHeight = FIT / halfHeight;
    const fitWidth = FIT / (halfHeight * camera.aspect);
    fitDistance = Math.max(fitHeight, fitWidth);
    viewHeight = height;
    placeCamera();
    camera.updateProjectionMatrix();
    // Turns the dots' size (in globe units) into screen pixels.
    landMaterial.uniforms.scale.value = (height * pixelRatio) / (2 * halfHeight);
    lastLabelKey = "";
    requestDraw();
  }
  const sizeWatcher = new ResizeObserver(resize);
  sizeWatcher.observe(container);

  function setZoom(value, { instant = false } = {}) {
    targetZoom = clamp(value, MIN_ZOOM, MAX_ZOOM);
    if (instant || reducedMotion.matches) zoom = targetZoom;
    idleUntil = performance.now() + 6000;
    // Zoomed in, a finger drag in any direction moves the globe. Zoomed all
    // the way out, up and down drags scroll the page again.
    canvas.style.touchAction = targetZoom > 1.02 ? "none" : "";
    onZoom(targetZoom);
    requestDraw();
  }

  // ----- Turning -----
  // rotation.y turns the globe east-west, rotation.x tilts it north-south.
  const home = { lat: center.lat, lon: center.lon };
  let turn = -center.lon * RAD;
  let tilt = clamp(center.lat * RAD, -MAX_TILT, MAX_TILT);
  let spinVelocity = 0;      // radians per millisecond, from a flick
  let tiltVelocity = 0;
  let anim = null;           // an animated turn to a place
  let idleUntil = 0;         // the gentle spin waits until this time

  function focus(lat, lon, { zoomTo } = {}) {
    const targetTurn = -lon * RAD;
    // Take the short way round.
    const delta = ((((targetTurn - turn) % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI)) - Math.PI;
    const toTilt = clamp(lat * RAD, -MAX_TILT, MAX_TILT);
    spinVelocity = tiltVelocity = 0;
    idleUntil = performance.now() + 6000;
    if (zoomTo !== undefined) setZoom(zoomTo);
    if (reducedMotion.matches) {
      turn += delta;
      tilt = toTilt;
      anim = null;
      requestDraw();
      return;
    }
    anim = { fromTurn: turn, toTurn: turn + delta, fromTilt: tilt, toTilt, start: performance.now(), duration: 1000 };
    requestDraw();
  }

  // ----- Finding things under a finger -----
  const worldPosition = new THREE.Vector3();
  const worldNormal = new THREE.Vector3();
  const toCamera = new THREE.Vector3();
  const raycaster = new THREE.Raycaster();
  const unitSphere = new THREE.Sphere(new THREE.Vector3(), 1);

  // Does a point on the globe (in world space) face the camera?
  function facesCamera(point, limit) {
    worldNormal.copy(point).normalize();
    toCamera.copy(camera.position).sub(point).normalize();
    return worldNormal.dot(toCamera) > limit;
  }

  function toScreen(point, rect) {
    const screen = point.clone().project(camera);
    return { x: ((screen.x + 1) / 2) * rect.width, y: ((1 - screen.y) / 2) * rect.height };
  }

  function pinAt(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    let best = null;
    let bestDistance = TAP_RADIUS;
    for (const pin of pins) {
      pin.head.getWorldPosition(worldPosition);
      if (!facesCamera(worldPosition, 0.12)) continue; // far side of the globe
      const { x, y } = toScreen(worldPosition, rect);
      const distance = Math.hypot(rect.left + x - clientX, rect.top + y - clientY);
      if (distance < bestDistance) {
        best = pin;
        bestDistance = distance;
      }
    }
    return best;
  }

  // The lat/lon under a point on the screen, or null if it misses the globe.
  function placeAt(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const hit = raycaster.ray.intersectSphere(unitSphere, new THREE.Vector3());
    if (!hit) return null;
    globe.updateMatrixWorld();
    const local = hit.applyMatrix4(globe.matrixWorld.clone().invert());
    return { lat: Math.asin(clamp(local.y, -1, 1)) / RAD, lon: Math.atan2(local.x, local.z) / RAD };
  }

  // ----- Dragging, flicking, pinching and tapping -----
  const pointers = new Map(); // fingers (or the mouse) currently down
  let drag = null;
  let pinch = null;
  let hovered = null;
  let lastTap = null;
  const tip = document.createElement("div");
  tip.className = "globe-tip";
  tip.hidden = true;

  function pinchDistance() {
    const [a, b] = [...pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y) || 1;
  }

  function onDown(event) {
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    canvas.setPointerCapture(event.pointerId);
    anim = null;
    spinVelocity = tiltVelocity = 0;
    if (pointers.size === 2) {
      // Second finger: switch from spinning to zooming.
      drag = null;
      pinch = { distance: pinchDistance(), zoom: targetZoom };
      return;
    }
    if (pointers.size > 2) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY, time: performance.now(), downTime: performance.now(), moved: false };
  }

  function showTip(pin, event) {
    if (pin !== hovered) {
      hovered = pin;
      canvas.style.cursor = pin ? "pointer" : "";
      tip.hidden = !pin;
      if (pin) {
        const { place, stories, kind } = pin.group;
        const first = stories[0]?.label || "";
        const short = first.length > 64 ? `${first.slice(0, 62)}…` : first;
        const more = stories.length > 1 ? ` (+${stories.length - 1} more)` : "";
        tip.replaceChildren(
          Object.assign(document.createElement("strong"), { textContent: kind === "conflict" ? `${place} · conflict` : place }),
          Object.assign(document.createElement("span"), { textContent: `${short}${more}` }),
        );
      }
      lastLabelKey = "";
      requestDraw();
    }
    if (pin) {
      const rect = container.getBoundingClientRect();
      const x = Math.min(event.clientX - rect.left + 12, rect.width - 40);
      tip.style.transform = `translate(${x}px, ${event.clientY - rect.top - 44}px)`;
    }
  }

  function onMove(event) {
    if (pointers.has(event.pointerId)) pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pinch && pointers.size >= 2) {
      setZoom(pinch.zoom * (pinchDistance() / pinch.distance), { instant: true });
      return;
    }
    if (!drag) {
      // Mouse hover: show which place a pin is.
      if (event.pointerType === "mouse") showTip(pinAt(event.clientX, event.clientY), event);
      return;
    }
    if (event.pointerId !== drag.id) return;
    const now = performance.now();
    // A full-width drag turns about 140 degrees when zoomed out, less as
    // you zoom in, so the ground under your finger keeps up with it.
    const perPixel = 2.4 / canvas.clientWidth / zoom;
    const dx = (event.clientX - drag.x) * perPixel;
    const dy = (event.clientY - drag.y) * perPixel;
    const dt = Math.max(now - drag.time, 1);
    if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > 6) drag.moved = true;
    turn += dx;
    tilt = clamp(tilt + dy, -MAX_TILT, MAX_TILT);
    // Remember how fast the finger was moving, for the flick.
    spinVelocity = spinVelocity * 0.5 + (dx / dt) * 0.5;
    tiltVelocity = tiltVelocity * 0.5 + (dy / dt) * 0.5;
    drag.x = event.clientX;
    drag.y = event.clientY;
    drag.time = now;
    if (hovered) showTip(null, event);
    requestDraw();
  }

  function onUp(event) {
    pointers.delete(event.pointerId);
    if (pinch) {
      if (pointers.size < 2) pinch = null;
      idleUntil = performance.now() + 4000;
      return;
    }
    if (!drag || event.pointerId !== drag.id) return;
    const now = performance.now();
    const wasTap = !drag.moved && now - drag.downTime < 600;
    // A finger that stopped before lifting shouldn't flick.
    if (now - drag.time > 80) spinVelocity = tiltVelocity = 0;
    drag = null;
    idleUntil = now + 4000;
    if (wasTap) {
      const pin = pinAt(event.clientX, event.clientY);
      if (pin) {
        lastTap = null;
        onPin(pin.group);
      } else if (lastTap && now - lastTap.time < 350 && Math.hypot(event.clientX - lastTap.x, event.clientY - lastTap.y) < 30) {
        // Double tap (or double click) on the globe: zoom in on that spot.
        lastTap = null;
        const place = placeAt(event.clientX, event.clientY);
        if (place) focus(place.lat, place.lon, { zoomTo: targetZoom * 2 });
      } else {
        lastTap = { time: now, x: event.clientX, y: event.clientY };
      }
    }
    requestDraw();
  }

  function onCancel(event) {
    // The browser took over, usually to scroll the page up or down.
    pointers.delete(event.pointerId);
    drag = null;
    pinch = null;
    spinVelocity = tiltVelocity = 0;
    idleUntil = performance.now() + 4000;
  }

  function onLeave(event) {
    if (event.pointerType !== "mouse") return;
    hovered = null;
    tip.hidden = true;
    canvas.style.cursor = "";
    lastLabelKey = "";
  }

  // Scroll wheel or trackpad: zoom. At the ends (all the way in or out)
  // the scroll goes to the page instead, so the globe never traps it.
  function onWheel(event) {
    const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1);
    if (delta > 0 && targetZoom <= MIN_ZOOM + 0.001) return;
    if (delta < 0 && targetZoom >= MAX_ZOOM - 0.001) return;
    event.preventDefault();
    setZoom(targetZoom * Math.exp(-delta * 0.0022));
  }

  // Two fingers on the globe should zoom it, not the page.
  function onTouchStart(event) {
    if (event.touches.length >= 2) event.preventDefault();
  }

  function onKey(event) {
    const step = (12 * RAD) / zoom;
    let handled = true;
    if (event.key === "ArrowLeft") turn += step;
    else if (event.key === "ArrowRight") turn -= step;
    else if (event.key === "ArrowUp") tilt = clamp(tilt + step, -MAX_TILT, MAX_TILT);
    else if (event.key === "ArrowDown") tilt = clamp(tilt - step, -MAX_TILT, MAX_TILT);
    else if (event.key === "+" || event.key === "=") setZoom(targetZoom * 1.6);
    else if (event.key === "-" || event.key === "_") setZoom(targetZoom / 1.6);
    else if (event.key === "0") reset();
    else handled = false;
    if (handled) {
      event.preventDefault();
      anim = null;
      idleUntil = performance.now() + 6000;
      requestDraw();
    }
  }

  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointercancel", onCancel);
  canvas.addEventListener("pointerleave", onLeave);
  canvas.addEventListener("wheel", onWheel, { passive: false });
  canvas.addEventListener("touchstart", onTouchStart, { passive: false });
  canvas.addEventListener("keydown", onKey);

  function reset() {
    focus(home.lat, home.lon, { zoomTo: MIN_ZOOM });
  }

  // ----- Names: which ones to show, and where -----
  let lastLabelKey = "";
  const labelPoint = new THREE.Vector3();

  function updateLabels() {
    const width = container.clientWidth;
    const height = container.clientHeight;
    const key = `${turn.toFixed(4)}|${tilt.toFixed(4)}|${zoom.toFixed(3)}|${width}|${height}|${pins.length}`;
    if (key === lastLabelKey) return;
    lastLabelKey = key;
    globe.updateMatrixWorld();
    const rect = { width, height };
    const taken = []; // boxes already used, so names don't pile up

    const place = (node, point, boxWidth, priority) => {
      const { x, y } = toScreen(point, rect);
      if (x < 4 || y < 8 || x > width - 4 || y > height - 4) return false;
      const box = { left: x - boxWidth / 2, right: x + boxWidth / 2, top: y - 9, bottom: y + 9 };
      if (!priority && taken.some((t) => box.left < t.right && box.right > t.left && box.top < t.bottom && box.bottom > t.top)) return false;
      taken.push(box);
      node.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
      return true;
    };

    // Place names above the pins, once zoomed in a little (or hovered).
    // Pins with more stories come first, so they win when names overlap.
    for (const pin of pins) {
      let shown = false;
      if (zoom >= 1.5 || pin === hovered) {
        pin.head.getWorldPosition(worldPosition);
        if (facesCamera(worldPosition, 0.25)) {
          const { x, y } = toScreen(worldPosition, rect);
          const boxWidth = pin.group.place.length * 6.8 + 16;
          const box = { left: x - boxWidth / 2, right: x + boxWidth / 2, top: y - 26, bottom: y - 6 };
          const clear = !taken.some((t) => box.left < t.right && box.right > t.left && box.top < t.bottom && box.bottom > t.top);
          if (x > 4 && y > 20 && x < width - 4 && y < height && (clear || pin === hovered)) {
            taken.push(box);
            pin.label.style.transform = `translate(${x.toFixed(1)}px, ${(y - 16).toFixed(1)}px) translate(-50%, -50%)`;
            shown = true;
          }
        }
      }
      pin.label.hidden = !shown;
    }

    // Country names: the biggest few once you zoom in, more as you go.
    const countryCount = earth.visible || currentLook === "dots"
      ? Math.round(clamp(10 * Math.pow(zoom - 1.2, 1.6), 0, countryLabels.length))
      : 0;
    for (const label of countryLabels) {
      let shown = false;
      if (label.rank < countryCount) {
        labelPoint.copy(label.local).applyMatrix4(globe.matrixWorld);
        if (facesCamera(labelPoint, 0.3)) shown = place(label.node, labelPoint, label.width, false);
      }
      label.node.hidden = !shown;
    }
  }

  // ----- Sun -----
  const sunLocal = new THREE.Vector3();
  let sunCheckedAt = 0;
  function updateSun(now) {
    if (now - sunCheckedAt > 60000 || sunCheckedAt === 0) {
      const { lat, lon } = sunPosition();
      sunLocal.copy(toVector(lat, lon));
      sunCheckedAt = now;
    }
    // The shader works in view space: turn the Sun with the globe, then
    // into the camera's frame (the camera never turns, so that's it).
    earthMaterial.uniforms.sun.value.copy(sunLocal).applyEuler(globe.rotation).normalize();
  }

  // ----- Drawing loop -----
  let frame = null;
  let onScreen = false;
  let lastTime = performance.now();

  function draw(now) {
    frame = null;
    const dt = Math.min(now - lastTime, 50); // cap, so a hidden tab doesn't jump
    lastTime = now;
    let moving = false;

    if (Math.abs(targetZoom - zoom) > 0.0005) {
      zoom += (targetZoom - zoom) * (1 - Math.exp(-dt / 110));
      if (Math.abs(targetZoom - zoom) <= 0.0005) zoom = targetZoom;
      placeCamera();
      maybeLoadSharp();
      moving = true;
    }

    if (anim) {
      const t = Math.min(1, (now - anim.start) / anim.duration);
      const ease = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      turn = anim.fromTurn + (anim.toTurn - anim.fromTurn) * ease;
      tilt = anim.fromTilt + (anim.toTilt - anim.fromTilt) * ease;
      if (t === 1) anim = null;
      moving = true;
    } else if (!drag && !pinch && (Math.abs(spinVelocity) > 1e-6 || Math.abs(tiltVelocity) > 1e-6)) {
      turn += spinVelocity * dt;
      tilt = clamp(tilt + tiltVelocity * dt, -MAX_TILT, MAX_TILT);
      const slow = Math.exp(-dt / 420);
      spinVelocity *= slow;
      tiltVelocity *= slow;
      moving = true;
    } else if (!drag && !pinch && now > idleUntil && !isPaused() && !reducedMotion.matches && zoom < 1.3) {
      // The gentle spin only runs zoomed out, so it never pulls a place
      // you're looking at out from under you.
      turn += SPIN_SPEED * dt;
      moving = true;
    }

    globe.rotation.set(tilt, turn, 0);
    if (earth.visible) updateSun(now);

    // Pulsing rings: each grows and fades, then starts again.
    const pulse = !reducedMotion.matches;
    for (const pin of pins) {
      const t = pulse ? (now / 1800 + pin.phase) % 1 : 0.35;
      const size = 1 + t * 2.6;
      pin.ring.scale.set(size, 1, size);
      pin.ring.material.opacity = 0.7 * (1 - t);
      pin.head.scale.setScalar(pin === hovered ? 1.5 : 1);
    }

    renderer.render(scene, camera);
    updateLabels();
    // Keep drawing while something moves or pulses, and only on screen.
    if (onScreen && !document.hidden && (moving || pulse || drag || pinch)) frame = requestAnimationFrame(draw);
  }

  function requestDraw() {
    if (frame === null && onScreen) {
      lastTime = performance.now();
      frame = requestAnimationFrame(draw);
    }
  }

  const visibility = new IntersectionObserver(([entry]) => {
    onScreen = entry.isIntersecting;
    if (onScreen) requestDraw();
  });
  visibility.observe(container);
  const onVisibilityChange = () => { if (!document.hidden) requestDraw(); };
  document.addEventListener("visibilitychange", onVisibilityChange);
  // Turning "Calm motion" off starts the spin and pulses again.
  document.addEventListener("motionchange", requestDraw);

  // Swap the canvas in, fading it up over the flat globe it replaces.
  canvas.classList.add("globe-canvas");
  container.replaceChildren(canvas, labelLayer, tip);
  applyTheme();
  resize();
  setLook(look);

  return {
    mode: "3d",
    center: () => ({ lat: tilt / RAD, lon: -turn / RAD }),
    focus,
    setGroups,
    setLook,
    zoomBy: (factor) => setZoom(targetZoom * factor),
    reset,
    zoomLevel: () => targetZoom,
    // Where a place is on screen, in page pixels, for where the globe will
    // be once a turn to it finishes (for the market lines).
    screenPoint(lat, lon) {
      const end = anim ? { turn: anim.toTurn, tilt: anim.toTilt } : { turn, tilt };
      const point = toVector(lat, lon, 1.08).applyEuler(new THREE.Euler(end.tilt, end.turn, 0));
      const visible = point.clone().normalize().dot(camera.position.clone().sub(point).normalize()) > 0.12;
      const screen = point.project(camera);
      const rect = canvas.getBoundingClientRect();
      return { x: rect.left + ((screen.x + 1) / 2) * rect.width, y: rect.top + ((1 - screen.y) / 2) * rect.height, visible };
    },
    destroy() {
      visibility.disconnect();
      sizeWatcher.disconnect();
      themeWatcher.disconnect();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      document.removeEventListener("motionchange", requestDraw);
      if (frame !== null) cancelAnimationFrame(frame);
      earthMaterial.uniforms.dayMap.value?.dispose();
      earthMaterial.uniforms.nightMap.value?.dispose();
      renderer.dispose();
    },
  };
}
