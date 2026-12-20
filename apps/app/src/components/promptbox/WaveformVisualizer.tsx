import { useEffect, useRef, type RefObject } from "react";
import { observeSharedResize } from "@pult/shared-ui/lib/shared-resize-observer";
import { cn } from "@pult/shared-ui/lib/utils";
import {
  isDocumentVisible,
  subscribeToDocumentVisibility,
} from "@/lib/document-visibility";

interface WaveformVisualizerProps {
  stream: MediaStream | null;
  active: boolean;
  className?: string;
}

const BAR_WIDTH = 3;
const BAR_GAP = 2;
const BAR_PITCH = BAR_WIDTH + BAR_GAP;
const FRAME_INTERVAL_MS = 1000 / 30;
const TIMESTAMP_TOLERANCE_MS = 0.001;
const NOISE_FLOOR = 0.006;
const AMPLITUDE_GAIN = 8;
const AMPLITUDE_GAMMA = 0.6;
const IDLE_AMPLITUDE = 0.06;

function createWaveformSampler(audioTrack: MediaStreamTrack) {
  let audioCtx: AudioContext | undefined;
  let analysisTrack: MediaStreamTrack | undefined;
  let source: MediaStreamAudioSourceNode;
  let analyser: AnalyserNode;
  const release = () => {
    analysisTrack?.stop();
    void audioCtx?.close().catch(() => {});
  };
  try {
    audioCtx = new AudioContext();
    analysisTrack = audioTrack.clone();
    source = audioCtx.createMediaStreamSource(new MediaStream([analysisTrack]));
    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 1024;
    source.connect(analyser);
  } catch {
    release();
    return null;
  }
  const timeData = new Uint8Array(analyser.fftSize);

  return {
    sample() {
      if (audioCtx?.state === "suspended") {
        void audioCtx.resume().catch(() => {});
      }
      analyser.getByteTimeDomainData(timeData);
      let sumSquares = 0;
      for (let i = 0; i < timeData.length; i++) {
        const centered = (timeData[i] - 128) / 128;
        sumSquares += centered * centered;
      }
      const rms = Math.sqrt(sumSquares / timeData.length);
      const boosted = Math.max(0, rms - NOISE_FLOOR) * AMPLITUDE_GAIN;
      return Math.min(1, boosted ** AMPLITUDE_GAMMA);
    },
    dispose() {
      source.disconnect();
      analyser.disconnect();
      release();
    },
  };
}

function startWaveform(
  canvas: HTMLCanvasElement,
  barsRef: RefObject<number[]>,
  stream: MediaStream | null,
  active: boolean,
): (() => void) | undefined {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  let color = "currentColor";
  let cssWidth = 0;
  let cssHeight = 0;
  let barCount = 1;
  let midY = 0;
  let maxHalf = 0;
  let edgeFade = 0;

  const measure = () => {
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    cssWidth = rect.width;
    cssHeight = rect.height;
    if (cssWidth <= 0 || cssHeight <= 0) return;
    canvas.width = Math.max(1, Math.round(cssWidth * dpr));
    canvas.height = Math.max(1, Math.round(cssHeight * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    color = getComputedStyle(canvas).color || color;
    ctx.strokeStyle = color;
    ctx.lineCap = "round";
    ctx.lineWidth = BAR_WIDTH;
    midY = cssHeight / 2;
    maxHalf = Math.max(0, (cssHeight * 0.95 - BAR_WIDTH) / 2);
    edgeFade = cssWidth * 0.15;
    barCount = Math.max(1, Math.floor(cssWidth / BAR_PITCH));
    if (barsRef.current.length > barCount) {
      barsRef.current = barsRef.current.slice(
        barsRef.current.length - barCount,
      );
    }
  };

  const draw = () => {
    ctx.clearRect(0, 0, cssWidth, cssHeight);
    const bars = barsRef.current;
    for (let i = 0; i < bars.length; i++) {
      const amp = bars[bars.length - 1 - i];
      const cx = cssWidth - BAR_WIDTH / 2 - i * BAR_PITCH;
      if (cx + BAR_WIDTH < 0) break;
      const half = amp * maxHalf;
      ctx.globalAlpha = cx < edgeFade ? Math.max(0.15, cx / edgeFade) : 1;
      ctx.beginPath();
      ctx.moveTo(cx, midY - half);
      ctx.lineTo(cx, midY + half);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  };

  let sampler: ReturnType<typeof createWaveformSampler> | undefined;
  let inView = typeof IntersectionObserver === "undefined";
  let disposed = false;
  let needsMeasure = true;
  let lastDraw = -Infinity;
  let frame: number | null = null;

  const render = () => {
    if (needsMeasure) {
      measure();
      if (cssWidth <= 0 || cssHeight <= 0) return false;
      needsMeasure = false;
    }
    if (sampler) {
      const bars = barsRef.current;
      bars.push(sampler.sample());
      if (bars.length > barCount) bars.shift();
    } else if (barsRef.current.length === 0) {
      barsRef.current = Array.from({ length: barCount }, () => IDLE_AMPLITUDE);
    }
    draw();
    return true;
  };

  const tick = (now: number) => {
    if (disposed || frame === null) return;
    if (now - lastDraw >= FRAME_INTERVAL_MS - TIMESTAMP_TOLERANCE_MS) {
      if (!render()) {
        frame = null;
        return;
      }
      lastDraw = now;
    }
    frame = requestAnimationFrame(tick);
  };

  const update = () => {
    if (disposed) return;
    if (!inView || !isDocumentVisible()) {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
      needsMeasure = true;
      return;
    }
    if (sampler === undefined) {
      const track = active ? stream?.getAudioTracks()[0] : null;
      sampler =
        track && typeof window.AudioContext !== "undefined"
          ? createWaveformSampler(track)
          : null;
    }
    if (!sampler) {
      if (needsMeasure) render();
    } else if (frame === null) {
      frame = requestAnimationFrame(tick);
    }
  };

  const observer =
    typeof IntersectionObserver === "undefined"
      ? null
      : new IntersectionObserver((entries) => {
          const entry = entries.at(-1);
          if (!entry) return;
          inView = entry.isIntersecting;
          update();
        });
  observer?.observe(canvas);
  const unsubscribe = subscribeToDocumentVisibility(update);
  const unobserve = observeSharedResize(canvas, {
    read: () => undefined,
    write: () => {
      needsMeasure = true;
      update();
    },
  });
  update();

  return () => {
    disposed = true;
    if (frame !== null) cancelAnimationFrame(frame);
    observer?.disconnect();
    unsubscribe();
    unobserve();
    sampler?.dispose();
  };
}

export function WaveformVisualizer({
  stream,
  active,
  className,
}: WaveformVisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const barsRef = useRef<number[]>([]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    return startWaveform(canvas, barsRef, stream, active);
  }, [stream, active]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      className={cn("block h-full w-full text-foreground", className)}
    />
  );
}
