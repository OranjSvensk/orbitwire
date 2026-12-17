// The real 3D globe, drawn with WebGL through three.js.
//
// What's on it:
//   - a sphere for the sea, lit a little from the top left
//   - about 11,000 dots for land (from assets/land-dots.json)
//   - a soft orange glow around the edge
//   - one pin per place, taller when more stories happen there,
//     with a ring that pulses outward
//
// You spin it by dragging. A flick keeps it turning for a moment, then it
// slows down and goes back to a gentle spin. It only draws while it's on
// screen, so it costs nothing while you read further down the page.
//
// Colors come from the CSS variables in css/styles.css, so dark mode and
// any fork's colors apply here too.

import * as THREE from "../assets/vendor/three/three.module.min.js";
import { reducedMotion } from "./dom.js";

const RAD = Math.PI / 180;
const FOV = 35;              // camera's field of view, in degrees
const FIT = 1.24;            // how much of the view the globe and pins need (radius 1 plus room)
const MAX_TILT = 1.1;        // how far you can tilt toward a pole, in radians
const TAP_RADIUS = 26;       // how close (in CSS pixels) a tap must land to a pin
const SPIN_SPEED = 0.00006;  // gentle spin, radians per millisecond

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

export function createGlobe3D(container, { groups, land, center, onPin, isPaused }) {
  // ----- Renderer, scene and camera -----
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.setClearColor(0x000000, 0); // see-through, so the card shows behind
  const canvas = renderer.domElement;
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", "3D globe with a pin for each story. Drag to spin. The place buttons below it open the same stories.");

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 100);
  const globe = new THREE.Group(); // everything that spins
  scene.add(globe);

  // ----- Sea -----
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

  // ----- Land dots -----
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
  globe.add(new THREE.Points(landGeometry, landMaterial));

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
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(1.14, 64, 48), glowMaterial));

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

  function makePins(list) {
    return list.map((group) => {
      const normal = toVector(group.lat, group.lon).normalize();
      const height = 0.06 + 0.03 * Math.min(group.stories.length, 6);
      const material = group.quiet ? quietMaterial : group.kind === "conflict" ? conflictMaterial : pinMaterial;
      const holder = new THREE.Group();
      holder.position.copy(normal);
      holder.quaternion.setFromUnitVectors(UP, normal); // the pin's "up" points out of the globe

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
      return { group, holder, head, ring, phase: Math.random() };
    });
  }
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
    }
    hovered = null;
    pins = makePins(next);
    ringColors();
    requestDraw();
  }

  // ----- Colors from the page's CSS -----
  function applyTheme() {
    seaMaterial.uniforms.sea.value = cssColor(container, "--globe-sea", "#fff4ea");
    seaMaterial.uniforms.rim.value = cssColor(container, "--globe-rim", "#f58220");
    landMaterial.uniforms.color.value = cssColor(container, "--globe-land", "#3a3a3a");
    glowMaterial.uniforms.glow.value = cssColor(container, "--globe-glow", "#f58220");
    glowMaterial.uniforms.strength.value = document.documentElement.dataset.theme === "dark" ? 1 : 0.7;
    const accent = cssColor(container, "--accent", "#f58220");
    const conflictColor = cssColor(container, "--conflict", "#d32f2f");
    pinMaterial.color = accent;
    conflictMaterial.color = conflictColor;
    quietMaterial.color = conflictColor;
    ringColors();
    requestDraw();
  }
  const themeWatcher = new MutationObserver(applyTheme);
  themeWatcher.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  // ----- Size -----
  function resize() {
    const width = container.clientWidth;
    const height = container.clientHeight;
    if (!width || !height) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2); // sharper on phones, capped to save battery
    renderer.setPixelRatio(ratio);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    // Back the camera off until the globe fits both ways.
    const halfHeight = Math.tan((FOV * RAD) / 2);
    const fitHeight = FIT / halfHeight;
    const fitWidth = FIT / (halfHeight * camera.aspect);
    camera.position.set(0, 0, Math.max(fitHeight, fitWidth));
    camera.updateProjectionMatrix();
    // Turns the dots' size (in globe units) into screen pixels.
    landMaterial.uniforms.scale.value = (height * ratio) / (2 * halfHeight);
    requestDraw();
  }
  const sizeWatcher = new ResizeObserver(resize);
  sizeWatcher.observe(container);

  // ----- Turning -----
  // rotation.y turns the globe east-west, rotation.x tilts it north-south.
  let turn = -center.lon * RAD;
  let tilt = Math.max(-MAX_TILT, Math.min(MAX_TILT, center.lat * RAD));
  let spinVelocity = 0;      // radians per millisecond, from a flick
  let tiltVelocity = 0;
  let anim = null;           // an animated turn to a place
  let idleUntil = 0;         // the gentle spin waits until this time

  function focus(lat, lon) {
    const targetTurn = -lon * RAD;
    // Take the short way round.
    const delta = ((((targetTurn - turn) % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI)) - Math.PI;
    const toTilt = Math.max(-MAX_TILT, Math.min(MAX_TILT, lat * RAD));
    spinVelocity = tiltVelocity = 0;
    idleUntil = performance.now() + 6000;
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

  // ----- Finding the pin under a finger -----
  const worldPosition = new THREE.Vector3();
  const worldNormal = new THREE.Vector3();
  const toCamera = new THREE.Vector3();

  function pinAt(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    let best = null;
    let bestDistance = TAP_RADIUS;
    for (const pin of pins) {
      pin.head.getWorldPosition(worldPosition);
      // Skip pins on the far side of the globe.
      worldNormal.copy(worldPosition).normalize();
      toCamera.copy(camera.position).sub(worldPosition).normalize();
      if (worldNormal.dot(toCamera) < 0.12) continue;
      const screen = worldPosition.clone().project(camera);
      const x = rect.left + ((screen.x + 1) / 2) * rect.width;
      const y = rect.top + ((1 - screen.y) / 2) * rect.height;
      const distance = Math.hypot(x - clientX, y - clientY);
      if (distance < bestDistance) {
        best = pin;
        bestDistance = distance;
      }
    }
    return best;
  }

  // ----- Dragging, flicking and tapping -----
  let drag = null;
  let hovered = null;
  const tip = document.createElement("div");
  tip.className = "globe-tip";
  tip.hidden = true;

  function onDown(event) {
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY, time: performance.now(), moved: false };
    anim = null;
    spinVelocity = tiltVelocity = 0;
    canvas.setPointerCapture(event.pointerId);
  }

  function onMove(event) {
    if (!drag) {
      // Mouse hover: show which place a pin is.
      if (event.pointerType !== "mouse") return;
      const pin = pinAt(event.clientX, event.clientY);
      if (pin !== hovered) {
        hovered = pin;
        canvas.style.cursor = pin ? "pointer" : "";
        tip.hidden = !pin;
        if (pin) tip.textContent = pin.group.kind === "conflict" ? `${pin.group.place} · ${pin.group.stories[0].label}` : `${pin.group.place} · ${pin.group.stories.length}`;
        requestDraw();
      }
      if (pin) {
        const rect = container.getBoundingClientRect();
        tip.style.transform = `translate(${event.clientX - rect.left + 12}px, ${event.clientY - rect.top - 28}px)`;
      }
      return;
    }
    if (event.pointerId !== drag.id) return;
    const now = performance.now();
    const perPixel = 2.4 / canvas.clientWidth; // a full-width drag turns about 140 degrees
    const dx = (event.clientX - drag.x) * perPixel;
    const dy = (event.clientY - drag.y) * perPixel;
    const dt = Math.max(now - drag.time, 1);
    if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > 6) drag.moved = true;
    turn += dx;
    tilt = Math.max(-MAX_TILT, Math.min(MAX_TILT, tilt + dy));
    // Remember how fast the finger was moving, for the flick.
    spinVelocity = spinVelocity * 0.5 + (dx / dt) * 0.5;
    tiltVelocity = tiltVelocity * 0.5 + (dy / dt) * 0.5;
    drag.x = event.clientX;
    drag.y = event.clientY;
    drag.time = now;
    requestDraw();
  }

  function onUp(event) {
    if (!drag || event.pointerId !== drag.id) return;
    const wasTap = !drag.moved && performance.now() - drag.time < 600;
    // A finger that stopped before lifting shouldn't flick.
    if (performance.now() - drag.time > 80) spinVelocity = tiltVelocity = 0;
    drag = null;
    idleUntil = performance.now() + 4000;
    if (wasTap) {
      const pin = pinAt(event.clientX, event.clientY);
      if (pin) onPin(pin.group);
    }
    requestDraw();
  }

  function onCancel() {
    // The browser took over, usually to scroll the page up or down.
    drag = null;
    spinVelocity = tiltVelocity = 0;
    idleUntil = performance.now() + 4000;
  }

  function onLeave() {
    hovered = null;
    tip.hidden = true;
    canvas.style.cursor = "";
  }

  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointercancel", onCancel);
  canvas.addEventListener("pointerleave", onLeave);

  // ----- Drawing loop -----
  let frame = null;
  let onScreen = false;
  let lastTime = performance.now();

  function draw(now) {
    frame = null;
    const dt = Math.min(now - lastTime, 50); // cap, so a hidden tab doesn't jump
    lastTime = now;
    let moving = false;

    if (anim) {
      const t = Math.min(1, (now - anim.start) / anim.duration);
      const ease = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      turn = anim.fromTurn + (anim.toTurn - anim.fromTurn) * ease;
      tilt = anim.fromTilt + (anim.toTilt - anim.fromTilt) * ease;
      if (t === 1) anim = null;
      moving = true;
    } else if (!drag && (Math.abs(spinVelocity) > 1e-6 || Math.abs(tiltVelocity) > 1e-6)) {
      turn += spinVelocity * dt;
      tilt = Math.max(-MAX_TILT, Math.min(MAX_TILT, tilt + tiltVelocity * dt));
      const slow = Math.exp(-dt / 420);
      spinVelocity *= slow;
      tiltVelocity *= slow;
      moving = true;
    } else if (!drag && now > idleUntil && !isPaused() && !reducedMotion.matches) {
      turn += SPIN_SPEED * dt;
      moving = true;
    }

    globe.rotation.set(tilt, turn, 0);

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
    // Keep drawing while something moves or pulses, and only on screen.
    if (onScreen && !document.hidden && (moving || pulse || drag)) frame = requestAnimationFrame(draw);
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
  container.replaceChildren(canvas, tip);
  applyTheme();
  resize();

  return {
    mode: "3d",
    center: () => ({ lat: tilt / RAD, lon: -turn / RAD }),
    focus,
    setGroups,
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
      renderer.dispose();
    },
  };
}
