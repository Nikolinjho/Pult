import type { EventSound } from "./contract.js";

export const SAMPLE_RATE = 24_000;
const FREQUENCIES = {
  TwoNotes: [660, 880],
  Chime: [740],
  Descending: [440, 330],
};
const NOTE_LENGTH = 0.25;
const NOTE_DELAY = 0.155;
const ATTACK = 0.016;

export function toneSamples(sound: Exclude<EventSound, "Silent">) {
  const notes = FREQUENCIES[sound];
  const duration = NOTE_LENGTH + NOTE_DELAY * (notes.length - 1);
  const samples = new Float32Array(Math.round(duration * SAMPLE_RATE));
  notes.forEach((frequency, index) => {
    const start = index * NOTE_DELAY * SAMPLE_RATE;
    for (let i = 0; i < NOTE_LENGTH * SAMPLE_RATE; i++) {
      const t = i / SAMPLE_RATE;
      const gain =
        t < ATTACK
          ? (0.055 * t) / ATTACK
          : 0.055 * Math.pow(0.0001 / 0.055, (t - ATTACK) / (0.24 - ATTACK));
      samples[start + i] += gain * Math.sin(2 * Math.PI * frequency * t);
    }
  });
  return samples;
}
