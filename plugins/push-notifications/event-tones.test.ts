import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  desktopNotificationSchema,
  macEventSoundSchema,
} from "@pult/desktop-contract";
import { SAMPLE_RATE, toneSamples } from "./event-tones.js";

describe("Звуки событий на Mac", () => {
  it.each(macEventSoundSchema.options.filter((name) => name !== "Silent"))(
    "передаёт %s в приложение и воспроизводит тот же сигнал при прослушивании",
    (sound) => {
      desktopNotificationSchema.parse({
        title: "Test",
        tag: "event",
        body: "",
        sound,
      });
      const wav = readFileSync(
        new URL(
          `../../apps/desktop/assets/notification-sounds/Pult-${sound}.wav`,
          import.meta.url,
        ),
      );
      expect(wav.toString("ascii", 8, 12)).toBe("WAVE");
      expect(wav.readUInt32LE(24)).toBe(SAMPLE_RATE);
      const samples = toneSamples(sound);
      expect(samples.length / SAMPLE_RATE).toBeLessThan(0.5);
      const pcm = Buffer.alloc(samples.length * 2);
      samples.forEach((value, i) =>
        pcm.writeInt16LE(Math.round(value * 32767), i * 2),
      );
      expect(pcm.equals(wav.subarray(44))).toBe(true);
    },
  );
});
