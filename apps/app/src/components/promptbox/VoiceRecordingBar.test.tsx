// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NO_AUDIO_WARNING } from "@/hooks/useMicrophoneSignal";
import { LanguageContext } from "@/lib/i18n";
import { VoiceRecordingBar } from "./VoiceRecordingBar";

vi.mock("./WaveformVisualizer", () => ({
  WaveformVisualizer: () => <div data-testid="waveform" />,
}));
vi.mock("@pult/shared-ui/icon", () => ({
  Icon: ({ name }: { name: string }) => <span data-icon-name={name} />,
}));

afterEach(cleanup);

describe("VoiceRecordingBar", () => {
  it.each([
    {
      language: "ru",
      recording: "Идёт запись",
      silent: "Нет звука",
      detail: "Сигнал не поступает уже 5 секунд.",
      draft: "Расшифровка в черновик",
      send: "Расшифровка и отправка",
    },
    {
      language: "en",
      recording: "Recording",
      silent: "No sound",
      detail: "No audio detected for 5 seconds.",
      draft: "Transcribing to draft",
      send: "Transcribing and sending",
    },
  ] as const)(
    "показывает тишину до возврата звука и назначение расшифровки ($language)",
    ({ language, recording, silent, detail, draft, send }) => {
      const bar = (
        microphoneWarning: string | null,
        delivery?: "insert" | "send",
      ) => (
        <LanguageContext.Provider value={language}>
          <VoiceRecordingBar
            isCompact={language === "ru"}
            state={delivery ? "transcribing" : "recording"}
            delivery={delivery ?? "insert"}
            microphoneWarning={microphoneWarning}
            stream={null}
            submitIcon="ArrowUp"
            onConfirm={vi.fn()}
            onSend={vi.fn()}
            onCancel={vi.fn()}
          />
        </LanguageContext.Provider>
      );
      const { rerender } = render(bar(null));
      const status = screen.getByRole("status");
      expect(status.textContent).toBe(recording);
      rerender(bar(NO_AUDIO_WARNING));
      expect(status.textContent).toBe(silent);
      expect(status.closest(".sr-only")).toBeNull();
      expect(status.getAttribute("aria-description")).toBe(detail);
      expect(screen.getByTestId("waveform")).toBeTruthy();

      rerender(bar(null));
      expect(status.textContent).toBe(recording);
      expect(status.hasAttribute("aria-description")).toBe(false);
      rerender(bar(NO_AUDIO_WARNING, "insert"));
      expect(status.textContent).toBe(draft);
      expect(status.hasAttribute("aria-description")).toBe(false);
      rerender(bar(NO_AUDIO_WARNING, "send"));
      expect(status.textContent).toBe(send);
      expect(status.closest(".sr-only")).toBeNull();
    },
  );

  it("сохраняет причину отключения микрофона отдельно от тишины", () => {
    render(
      <LanguageContext.Provider value="ru">
        <VoiceRecordingBar
          isCompact={false}
          state="recording"
          delivery="insert"
          microphoneWarning="Microphone disconnected during recording. Choose another microphone."
          stream={null}
          submitIcon="ArrowUp"
          onConfirm={vi.fn()}
          onSend={vi.fn()}
          onCancel={vi.fn()}
        />
      </LanguageContext.Provider>,
    );
    const status = screen.getByRole("status");
    expect(status.textContent).toBe("Проверь микрофон");
    expect(status.title).toBe(
      "Микрофон отключился во время записи. Выбери другой микрофон.",
    );
  });

  it("различает добавление записи в черновик и отправку на русском", () => {
    const onConfirm = vi.fn();
    const onSend = vi.fn();
    render(
      <LanguageContext.Provider value="ru">
        <VoiceRecordingBar
          isCompact={false}
          state="recording"
          delivery="insert"
          microphoneWarning={null}
          stream={null}
          submitIcon="CornerDownLeft"
          onConfirm={onConfirm}
          onSend={onSend}
          onCancel={vi.fn()}
        />
      </LanguageContext.Provider>,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Остановить и добавить в черновик" }),
    );
    expect(onConfirm).toHaveBeenCalledOnce();
    expect(onSend).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole("button", { name: "Отправить голосовой ввод" }),
    );
    expect(onSend).toHaveBeenCalledOnce();
  });

  it("offers separate add-to-draft and send actions", () => {
    const onConfirm = vi.fn();
    const onSend = vi.fn();
    render(
      <VoiceRecordingBar
        isCompact={false}
        state="recording"
        delivery="insert"
        microphoneWarning={null}
        stream={null}
        submitIcon="CornerDownLeft"
        onConfirm={onConfirm}
        onSend={onSend}
        onCancel={vi.fn()}
      />,
    );
    const cancel = screen.getByRole("button", { name: "Cancel recording" });
    const stop = screen.getByRole("button", { name: "Stop and add to draft" });
    const send = screen.getByRole("button", { name: "Send voice input" });
    expect(screen.getByTestId("waveform")).toBeTruthy();
    expect(
      cancel.compareDocumentPosition(stop) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      stop.compareDocumentPosition(send) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(stop.querySelector('[data-icon-name="Square"]')).toBeTruthy();
    expect(stop.className).toContain("bg-secondary");
    expect(stop.className).toContain("rounded-md");
    expect(
      send.querySelector('[data-icon-name="CornerDownLeft"]'),
    ).toBeTruthy();
    expect(send.className).toContain("bg-foreground");
    expect(send.className).toContain("rounded-md");
    fireEvent.click(stop);
    fireEvent.click(send);
    expect(onConfirm).toHaveBeenCalledOnce();
    expect(onSend).toHaveBeenCalledOnce();
  });

  it("disables both completion actions while transcribing but still allows cancellation", () => {
    const onConfirm = vi.fn();
    const onSend = vi.fn();
    const onCancel = vi.fn();
    render(
      <VoiceRecordingBar
        isCompact={false}
        state="transcribing"
        delivery="insert"
        microphoneWarning={null}
        stream={null}
        submitIcon="CornerDownLeft"
        onConfirm={onConfirm}
        onSend={onSend}
        onCancel={onCancel}
      />,
    );

    const confirm = screen.getByRole("button", {
      name: "Transcribing voice input",
    });
    expect(confirm).toHaveProperty("disabled", true);
    fireEvent.click(confirm);
    expect(onConfirm).not.toHaveBeenCalled();

    const send = screen.getByRole("button", { name: "Send voice input" });
    expect(send).toHaveProperty("disabled", true);
    expect(confirm.querySelector('[data-icon-name="Spinner"]')).toBeTruthy();
    fireEvent.click(send);
    expect(onSend).not.toHaveBeenCalled();
    const cancel = screen.getByRole("button", { name: "Cancel transcription" });
    fireEvent.click(cancel);
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it("shows transcription progress on the action that was chosen", () => {
    const props = {
      isCompact: false,
      stream: null,
      microphoneWarning: null,
      submitIcon: "ArrowUp" as const,
      onConfirm: vi.fn(),
      onSend: vi.fn(),
      onCancel: vi.fn(),
    };
    const { rerender } = render(
      <VoiceRecordingBar state="recording" delivery="insert" {...props} />,
    );
    const send = screen.getByRole("button", { name: "Send voice input" });
    expect(send.querySelector('[data-icon-name="ArrowUp"]')).toBeTruthy();
    rerender(
      <VoiceRecordingBar state="transcribing" delivery="send" {...props} />,
    );

    const sending = screen.getByRole("button", {
      name: "Transcribing and sending",
    });
    expect(sending.querySelector('[data-icon-name="Spinner"]')).toBeTruthy();
    expect(sending.className).toContain("disabled:opacity-100");
    const stop = screen.getByRole("button", { name: "Stop and add to draft" });
    expect(stop.querySelector('[data-icon-name="Spinner"]')).toBeNull();
    expect(stop.className).not.toContain("disabled:opacity-100");
  });
});
