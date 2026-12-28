"use client";

// A short "ding-dong" made in code (no sound file to load or cache).
// Phones only allow sound after the person has touched the page once,
// so we quietly unlock the audio on the first tap.

let context: AudioContext | null = null;
let unlockBound = false;

function getContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  try {
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    if (!context) context = new Ctor();
    return context;
  } catch {
    return null;
  }
}

export function bindChimeUnlock() {
  if (unlockBound || typeof window === "undefined") return;
  unlockBound = true;
  const unlock = () => {
    const ctx = getContext();
    if (ctx && ctx.state === "suspended") ctx.resume().catch(() => undefined);
  };
  window.addEventListener("pointerdown", unlock, { passive: true });
  window.addEventListener("keydown", unlock);
}

export function playChime() {
  try {
    const ctx = getContext();
    if (!ctx) return;
    if (ctx.state === "suspended") ctx.resume().catch(() => undefined);
    const start = ctx.currentTime + 0.02;
    const notes: Array<[number, number]> = [[880, 0], [1320, 0.18]];
    notes.forEach(([frequency, offset]) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, start + offset);
      gain.gain.exponentialRampToValueAtTime(0.35, start + offset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + offset + 0.5);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start + offset);
      osc.stop(start + offset + 0.55);
    });
    if (typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate?.([250, 100, 250]);
  } catch {
    // Sound is a nice-to-have; never break the page for it.
  }
}
