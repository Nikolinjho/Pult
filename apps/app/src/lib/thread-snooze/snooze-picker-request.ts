import { atom } from "jotai";

export interface SnoozePickerRequest {
  threadCount: number;
  snooze(until: number): Promise<void>;
}

export const snoozePickerRequestAtom = atom<SnoozePickerRequest | null>(null);
