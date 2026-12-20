// @vitest-environment jsdom

import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WaveformVisualizer } from "./WaveformVisualizer";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setupAudio(reducedMotion: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: reducedMotion && query === "(prefers-reduced-motion: reduce)",
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  vi.stubGlobal("IntersectionObserver", undefined);
  let sample = 128;
  const readAudio = vi.fn((data: Uint8Array) => data.fill(sample));
  const analysisTrack = { stop: vi.fn() };
  const recordingTrack = { clone: vi.fn(() => analysisTrack), stop: vi.fn() };
  class TestMediaStream {
    getAudioTracks() {
      return [recordingTrack];
    }
  }
  vi.stubGlobal("MediaStream", TestMediaStream);
  vi.stubGlobal(
    "AudioContext",
    class {
      state = "running";
      resume = vi.fn().mockResolvedValue(undefined);
      close = vi.fn().mockResolvedValue(undefined);
      createMediaStreamSource() {
        return { connect: vi.fn(), disconnect: vi.fn() };
      }
      createAnalyser() {
        return {
          fftSize: 1024,
          getByteTimeDomainData: readAudio,
          disconnect: vi.fn(),
        };
      }
    },
  );
  const frames = new Map<number, FrameRequestCallback>();
  let nextFrame = 0;
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    frames.set(++nextFrame, callback);
    return nextFrame;
  });
  vi.stubGlobal("cancelAnimationFrame", (frame: number) =>
    frames.delete(frame),
  );
  const moveTo = vi.fn();
  const lineTo = vi.fn();
  const context = {
    setTransform: vi.fn(),
    clearRect: vi.fn(),
    beginPath: vi.fn(),
    moveTo,
    lineTo,
    stroke: vi.fn(),
  };
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    context as unknown as CanvasRenderingContext2D,
  );
  vi.spyOn(
    HTMLCanvasElement.prototype,
    "getBoundingClientRect",
  ).mockReturnValue(new DOMRect(0, 0, 100, 40));
  function tick(timestamp: number) {
    const pending = [...frames.values()];
    frames.clear();
    for (const callback of pending) callback(timestamp);
  }

  let now = 0;
  return {
    tick,
    readAudio,
    draw: context.clearRect,
    stream: new MediaStream(),
    recordingTrack,
    analysisTrack,
    frames,
    drawSample(value: number) {
      sample = value;
      moveTo.mockClear();
      lineTo.mockClear();
      tick(now);
      now += 1000 / 30;
      return lineTo.mock.calls.map(
        ([, bottom], index) => bottom - moveTo.mock.calls[index][1],
      );
    },
  };
}

function observeVisibility() {
  let intersect: (entries: { isIntersecting: boolean }[]) => void;
  let resize: (entries: ResizeObserverEntry[]) => void;
  const disconnect = vi.fn();
  const visibility = vi.spyOn(document, "visibilityState", "get");
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(callback: typeof intersect) {
        intersect = callback;
      }
      observe = vi.fn();
      disconnect = disconnect;
    },
  );
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: typeof resize) {
        resize = callback;
      }
      observe = vi.fn();
      disconnect = vi.fn();
    },
  );
  return {
    disconnect,
    resize: () => act(() => resize([])),
    inView: (isIntersecting: boolean) => intersect([{ isIntersecting }]),
    documentVisible(visible: boolean) {
      visibility.mockReturnValue(visible ? "visible" : "hidden");
      document.dispatchEvent(new Event("visibilitychange"));
    },
  };
}

describe("WaveformVisualizer", () => {
  it.each([60, 120])(
    "за 10 секунд делает 300 замеров и отрисовок на экране %i Гц",
    (hz) => {
      const audio = setupAudio(false);
      render(<WaveformVisualizer active stream={audio.stream} />);
      for (let frame = 0; frame < hz * 10; frame++) {
        audio.tick((frame * 1000) / hz);
      }
      expect(audio.readAudio).toHaveBeenCalledTimes(300);
      expect(audio.draw).toHaveBeenCalledTimes(300);
    },
  );

  it("не рисует при скрытии холста или вкладки и не прерывает запись", () => {
    const audio = setupAudio(false);
    const visibility = observeVisibility();
    const view = render(<WaveformVisualizer active stream={audio.stream} />);
    visibility.inView(false);
    expect(audio.frames.size).toBe(0);
    expect(audio.recordingTrack.clone).not.toHaveBeenCalled();
    visibility.inView(true);
    audio.tick(0);
    expect(audio.draw).toHaveBeenCalledOnce();
    visibility.resize();
    audio.tick(12);
    expect(audio.draw).toHaveBeenCalledOnce();

    visibility.inView(false);
    visibility.resize();
    audio.tick(200);
    expect(audio.frames.size).toBe(0);
    expect(audio.readAudio).toHaveBeenCalledOnce();
    expect(audio.draw).toHaveBeenCalledOnce();
    visibility.documentVisible(false);
    visibility.inView(true);
    expect(audio.frames.size).toBe(0);
    visibility.documentVisible(true);
    visibility.inView(true);
    expect(audio.frames.size).toBe(1);
    audio.tick(10000);
    audio.tick(10001);
    expect(audio.draw).toHaveBeenCalledTimes(2);
    expect(audio.readAudio).toHaveBeenCalledTimes(2);

    visibility.documentVisible(false);
    expect(audio.frames.size).toBe(0);
    expect(audio.recordingTrack.stop).not.toHaveBeenCalled();
    view.unmount();
    expect(visibility.disconnect).toHaveBeenCalledOnce();
    visibility.documentVisible(true);
    visibility.inView(true);
    expect(audio.frames.size).toBe(0);
    expect(audio.analysisTrack.stop).toHaveBeenCalledOnce();
    expect(audio.recordingTrack.stop).not.toHaveBeenCalled();
  });

  it("ждёт изменения размера, пока у холста нет ширины", () => {
    const audio = setupAudio(false);
    const visibility = observeVisibility();
    vi.mocked(HTMLCanvasElement.prototype.getBoundingClientRect)
      .mockReturnValueOnce(new DOMRect(0, 0, 0, 40));
    render(<WaveformVisualizer active stream={audio.stream} />);
    visibility.inView(true);
    audio.tick(0);
    expect(audio.readAudio).not.toHaveBeenCalled();
    expect(audio.draw).not.toHaveBeenCalled();
    expect(audio.frames.size).toBe(0);
    visibility.resize();
    audio.tick(100);
    expect(audio.draw).toHaveBeenCalledOnce();
  });

  it("при сбое анализатора освобождает копию дорожки и оставляет статичную волну", () => {
    const audio = setupAudio(false);
    const close = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal(
      "AudioContext",
      class {
        close = close;
        createMediaStreamSource() {
          throw new DOMException("Unavailable", "InvalidStateError");
        }
      },
    );
    render(<WaveformVisualizer active stream={audio.stream} />);
    expect(audio.draw).toHaveBeenCalledOnce();
    expect(audio.frames.size).toBe(0);
    expect(audio.analysisTrack.stop).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
    expect(audio.recordingTrack.stop).not.toHaveBeenCalled();
  });

  it("оставляет последний замер при расшифровке и игнорирует скрытые изменения размера", () => {
    const audio = setupAudio(false);
    const visibility = observeVisibility();
    const view = render(<WaveformVisualizer active stream={audio.stream} />);
    visibility.inView(true);
    audio.drawSample(160);
    view.rerender(<WaveformVisualizer active={false} stream={null} />);
    visibility.inView(false);
    visibility.resize();
    expect(audio.draw).toHaveBeenCalledOnce();
    visibility.inView(true);
    expect(audio.draw).toHaveBeenCalledTimes(2);
    expect(audio.readAudio).toHaveBeenCalledOnce();
    expect(audio.frames.size).toBe(0);
    expect(audio.recordingTrack.stop).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    "показывает уровень звука при настройке уменьшения движения %s и сохраняет запись",
    (reducedMotion) => {
      const audio = setupAudio(reducedMotion);
      const view = render(<WaveformVisualizer active stream={audio.stream} />);

      const quiet = audio.drawSample(128);
      const loud = audio.drawSample(160);
      expect(loud.length).toBeGreaterThan(0);
      expect(loud[0]).toBeGreaterThan(quiet[0]);

      const silent = audio.drawSample(128);
      expect(silent[0]).toBeLessThan(loud[0]);
      expect(silent[1]).toBe(loud[0]);

      view.unmount();
      expect(audio.frames.size).toBe(0);
      expect(audio.analysisTrack.stop).toHaveBeenCalledOnce();
      expect(audio.recordingTrack.stop).not.toHaveBeenCalled();
    },
  );

  it("оставляет неактивную волну неподвижной", () => {
    const audio = setupAudio(false);
    render(<WaveformVisualizer active={false} stream={audio.stream} />);
    expect(audio.frames.size).toBe(0);
  });
});
