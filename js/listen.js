// Listen mode: reads the briefing aloud with the browser's own voice
// (the Web Speech API's speechSynthesis), so there's nothing to pay for
// and nothing is sent anywhere.
//
// "Listen" reads the headline and the top point in each region, about
// two minutes. "Every point" reads the whole briefing. The point being
// read is highlighted, and its region opens. With Plain words on, it
// reads the simpler versions.
//
// Each point is its own short utterance. Some browsers cut off long
// ones, and short ones make pausing reliable: Pause stops the current
// point, and Resume starts that point again from the top.

import { el, scrollBehavior } from "./dom.js";

const WORDS_PER_MINUTE = 160;

export function canListen() {
  return typeof window !== "undefined" && "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;
}

function minutes(items) {
  const words = items.reduce((sum, item) => sum + item.text.split(/\s+/).length, 0);
  return Math.max(1, Math.round(words / WORDS_PER_MINUTE));
}

// An English voice that sounds natural, if the device has one.
function pickVoice(synth) {
  const voices = synth.getVoices?.() || [];
  const english = voices.filter((voice) => /^en(-|_|$)/i.test(voice.lang));
  return english.find((voice) => voice.default)
    || english.find((voice) => /natural|google|samantha|aria|jenny/i.test(voice.name))
    || english.find((voice) => /en-US/i.test(voice.lang))
    || english[0]
    || null;
}

// getItems(full) returns [{ text, label, section, point }] in reading
// order. section and point are indexes into the briefing, or null for
// the headline. It's called again before each point, so a switch to
// Plain words takes effect from the next one.
export function createListen(container, getItems) {
  container._listenStop?.();
  if (!canListen()) return null;
  const synth = window.speechSynthesis;

  let state = "idle"; // idle | playing | paused
  let full = false;
  let index = 0;
  let current = null;

  const listenButton = el("button", { type: "button", class: "listen-button" });
  const everyButton = el("button", { type: "button", class: "listen-every" });
  const stopButton = el("button", { type: "button", class: "listen-stop", hidden: true }, "Stop");
  const status = el("p", { class: "listen-status", "aria-live": "polite", hidden: true });
  const controls = el("div", { class: "listen-controls", role: "group", "aria-label": "Listen to the briefing" },
    listenButton, everyButton, stopButton);

  function items() {
    return getItems(full);
  }

  function clearHighlight() {
    for (const node of container.querySelectorAll(".is-speaking")) node.classList.remove("is-speaking");
  }

  function highlight() {
    clearHighlight();
    const item = items()[index];
    if (!item) return;
    let target;
    if (item.section === null) {
      target = container.querySelector(".ai-headline");
    } else {
      const more = container.querySelector(".briefing-more");
      if (more) more.open = true;
      const section = container.querySelectorAll(".ai-section")[item.section];
      if (section) {
        section.open = true;
        target = section.querySelectorAll(".ai-points > li")[item.point];
      }
    }
    if (!target) return;
    target.classList.add("is-speaking");
    target.scrollIntoView?.({ block: "nearest", behavior: scrollBehavior() });
  }

  function draw() {
    const list = items();
    const playing = state === "playing";
    listenButton.textContent = state === "idle"
      ? `Listen · ${minutes(getItems(false))} min`
      : playing ? "Pause" : "Resume";
    listenButton.setAttribute("aria-pressed", String(playing));
    everyButton.hidden = state !== "idle";
    everyButton.textContent = `Every point · ${minutes(getItems(true))} min`;
    stopButton.hidden = state === "idle";
    status.hidden = state === "idle";
    const item = list[index];
    if (state !== "idle" && item) {
      status.textContent = `${playing ? "Reading" : "Paused on"} ${item.label}, ${index + 1} of ${list.length}`;
    }
  }

  function cancel() {
    current = null; // so the cancelled utterance's end event is ignored
    synth.cancel();
  }

  function speak() {
    const list = items();
    if (index >= list.length) {
      stop();
      return;
    }
    const utterance = new SpeechSynthesisUtterance(list[index].text);
    utterance.lang = "en-US";
    const voice = pickVoice(synth);
    if (voice) utterance.voice = voice;
    const next = () => {
      if (utterance !== current || state !== "playing") return;
      index += 1;
      speak();
    };
    utterance.onend = next;
    utterance.onerror = (event) => {
      if (event.error === "interrupted" || event.error === "canceled") return;
      next();
    };
    current = utterance;
    synth.speak(utterance);
    highlight();
    draw();
  }

  function play(everyPoint) {
    cancel();
    full = everyPoint;
    index = 0;
    state = "playing";
    speak();
  }

  function pause() {
    cancel();
    state = "paused";
    draw();
  }

  function resume() {
    state = "playing";
    speak();
  }

  function stop() {
    cancel();
    state = "idle";
    index = 0;
    clearHighlight();
    draw();
  }

  listenButton.addEventListener("click", () => {
    if (state === "idle") play(false);
    else if (state === "playing") pause();
    else resume();
  });
  everyButton.addEventListener("click", () => play(true));
  stopButton.addEventListener("click", stop);

  container._listenStop = () => {
    if (state !== "idle") cancel();
    state = "idle";
  };
  draw();

  return {
    controls,
    status,
    // After the card is drawn again (Plain words switched), put the
    // highlight and the labels back.
    refresh() {
      if (state !== "idle") highlight();
      draw();
    },
    stop,
  };
}
