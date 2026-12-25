import { observeSharedResize } from "@pult/shared-ui/lib/shared-resize-observer";
import {
  assignLeaves,
  buildScene,
  LEAF_FLOATS,
  LIGHT_FLOATS,
  QUIET_MODULES,
  type QrMatrix,
  REFERENCE_MODULES,
  rgb,
  SOLID_FLOATS,
  TARGET_FLOATS,
  type TreeScene,
} from "./scene.js";
import { SEASON_LOOKS, type Season } from "./seasons.js";
import {
  FALLING_FRAGMENT,
  FALLING_VERTEX,
  LEAF_FRAGMENT,
  LEAF_VERTEX,
  LIGHT_FRAGMENT,
  LIGHT_VERTEX,
  SOLID_FRAGMENT,
  SOLID_VERTEX,
} from "./shaders.js";

const TREE_YAW = Math.PI / 4;
const TREE_PITCH = 0.49;
const FLAT_MS = 1500;
const GROW_MS = 1700;
const SWAP_MS = 1100;
const LEAF_SHAPE = new Float32Array([
  0, 0, 0.45, -1, 1, 0, 0, 0, 1, 0, 0.45, 1,
]);
const QUAD_SHAPE = new Float32Array([
  0, -0.5, 1, -0.5, 1, 0.5, 0, -0.5, 1, 0.5, 0, 0.5,
]);

export interface QrTreeOptions {
  matrix: QrMatrix;
  season: Season;
  still: boolean;
  onUnavailable: () => void;
}

export interface QrTree {
  setMatrix(matrix: QrMatrix): void;
  setSeason(season: Season): void;
  setFlat(flat: boolean): void;
  setStill(still: boolean): void;
  turn(radians: number): void;
  destroy(): void;
}

function compile(
  gl: WebGL2RenderingContext,
  vertex: string,
  fragment: string,
): WebGLProgram {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) throw new Error("WebGL could not create a shader");
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS))
    throw new Error(gl.getProgramInfoLog(program) ?? "WebGL could not link");
  return program;
}

function attribute(
  gl: WebGL2RenderingContext,
  buffer: WebGLBuffer,
  location: number,
  size: number,
  stride: number,
  offset: number,
  divisor: number,
): void {
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.enableVertexAttribArray(location);
  gl.vertexAttribPointer(
    location,
    size,
    gl.FLOAT,
    false,
    stride * 4,
    offset * 4,
  );
  gl.vertexAttribDivisor(location, divisor);
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const easeInOut = (t: number) => t * t * (3 - 2 * t);

export function createQrTree(
  canvas: HTMLCanvasElement,
  options: QrTreeOptions,
): QrTree | null {
  const context = canvas.getContext("webgl2", {
    alpha: true,
    antialias: true,
    premultipliedAlpha: true,
  });
  if (!context) {
    options.onUnavailable();
    return null;
  }
  const gl = context;

  let leafProgram: WebGLProgram;
  let solidProgram: WebGLProgram;
  let lightProgram: WebGLProgram;
  let fallingProgram: WebGLProgram;
  try {
    leafProgram = compile(gl, LEAF_VERTEX, LEAF_FRAGMENT);
    solidProgram = compile(gl, SOLID_VERTEX, SOLID_FRAGMENT);
    lightProgram = compile(gl, LIGHT_VERTEX, LIGHT_FRAGMENT);
    fallingProgram = compile(gl, FALLING_VERTEX, FALLING_FRAGMENT);
  } catch {
    options.onUnavailable();
    return null;
  }

  const leafShape = gl.createBuffer();
  const quadShape = gl.createBuffer();
  const leafData = gl.createBuffer();
  const fromData = gl.createBuffer();
  const toData = gl.createBuffer();
  const solidData = gl.createBuffer();
  const lightData = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, leafShape);
  gl.bufferData(gl.ARRAY_BUFFER, LEAF_SHAPE, gl.STATIC_DRAW);
  gl.bindBuffer(gl.ARRAY_BUFFER, quadShape);
  gl.bufferData(gl.ARRAY_BUFFER, QUAD_SHAPE, gl.STATIC_DRAW);

  const leafArray = gl.createVertexArray();
  gl.bindVertexArray(leafArray);
  attribute(gl, leafShape, 0, 2, 2, 0, 0);
  for (let slot = 0; slot < 5; slot += 1)
    attribute(gl, leafData, slot + 1, 4, LEAF_FLOATS, slot * 4, 1);
  attribute(gl, fromData, 6, 3, TARGET_FLOATS, 0, 1);
  attribute(gl, toData, 7, 3, TARGET_FLOATS, 0, 1);

  const solidArray = gl.createVertexArray();
  gl.bindVertexArray(solidArray);
  for (let slot = 0; slot < 5; slot += 1)
    attribute(gl, solidData, slot, 3, SOLID_FLOATS, slot * 3, 0);
  attribute(gl, solidData, 5, 1, SOLID_FLOATS, 15, 0);

  const lightArray = gl.createVertexArray();
  gl.bindVertexArray(lightArray);
  attribute(gl, lightData, 0, 4, LIGHT_FLOATS, 0, 0);

  const fallingArray = gl.createVertexArray();
  gl.bindVertexArray(fallingArray);
  attribute(gl, quadShape, 0, 2, 2, 0, 0);
  gl.bindVertexArray(null);

  const locations = new Map<
    WebGLProgram,
    Map<string, WebGLUniformLocation | null>
  >(
    [leafProgram, solidProgram, lightProgram, fallingProgram].map((program) => [
      program,
      new Map(),
    ]),
  );
  const uniform = (program: WebGLProgram, name: string) => {
    const known = locations.get(program);
    const cached = known?.get(name);
    if (cached !== undefined) return cached;
    const location = gl.getUniformLocation(program, name);
    known?.set(name, location);
    return location;
  };

  let { matrix, season, still } = options;
  let scene: TreeScene;
  let targets: Float32Array;
  let flatGoal = 0;
  let flat = 0;
  let grow = still ? 1 : 0;
  let swap = 1;
  let yawOffset = 0;
  let clock = 0;
  let last: number | null = null;
  let frame: number | null = null;
  let visible = true;
  let destroyed = false;

  const upload = (buffer: WebGLBuffer, data: Float32Array) => {
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  };

  const plant = () => {
    scene = buildScene(season, matrix.length);
    targets = assignLeaves(scene, matrix);
    upload(leafData, scene.leaves);
    upload(fromData, targets);
    upload(toData, targets);
    upload(solidData, scene.solids);
    upload(lightData, scene.lights);
    swap = 1;
  };

  const measure = () => ({
    width: canvas.clientWidth,
    height: canvas.clientHeight,
  });
  const resize = (size: { width: number; height: number }) => {
    const ratio = Math.min(globalThis.devicePixelRatio || 1, 2);
    const width = Math.max(1, Math.round(size.width * ratio));
    const height = Math.max(1, Math.round(size.height * ratio));
    if (canvas.width === width && canvas.height === height) return;
    canvas.width = width;
    canvas.height = height;
    draw();
  };

  const draw = () => {
    const { modules } = scene;
    const look = SEASON_LOOKS[season];
    const scale = modules / REFERENCE_MODULES;
    const turned = easeInOut(flat);
    const sway = still ? 0 : Math.sin(clock * 0.35) * 0.1;
    const yaw = (TREE_YAW + yawOffset + sway) * (1 - turned);
    const pitch = mix(TREE_PITCH, Math.PI / 2, turned);
    const reach =
      mix(28.8 * scale, modules / 2 + QUIET_MODULES, turned) +
      Math.sin(turned * Math.PI) * 6.5 * scale;
    const aspect = canvas.width / canvas.height;
    const pixels = canvas.height / (2 * reach * Math.max(1, 1 / aspect));
    const half = canvas.height / (2 * pixels);
    const margin = mix(1, QUIET_MODULES + 0.5, turned);
    const wind = still ? 0 : 1 - turned;

    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);

    const activate = (program: WebGLProgram) => {
      gl.useProgram(program);
      gl.uniform2f(uniform(program, "u_yaw"), Math.cos(yaw), Math.sin(yaw));
      gl.uniform2f(
        uniform(program, "u_pitch"),
        Math.cos(pitch),
        Math.sin(pitch),
      );
      gl.uniform4f(
        uniform(program, "u_view"),
        1 / (half * aspect),
        1 / half,
        mix(10.6 * scale, 0, turned),
        0,
      );
      gl.uniform1f(uniform(program, "u_flat"), flat);
      gl.uniform1f(uniform(program, "u_grow"), grow);
      gl.uniform1f(uniform(program, "u_time"), clock);
      gl.uniform1f(uniform(program, "u_wind"), wind);
      gl.uniform1f(uniform(program, "u_modules"), modules);
    };

    activate(solidProgram);
    gl.uniform1f(uniform(solidProgram, "u_margin"), margin);
    gl.uniform3f(uniform(solidProgram, "u_side"), ...rgb(look.slabSide));
    gl.bindVertexArray(solidArray);
    gl.drawArrays(gl.TRIANGLES, 0, scene.solidVertexCount);

    activate(leafProgram);
    gl.uniform1f(uniform(leafProgram, "u_swap"), swap);
    gl.bindVertexArray(leafArray);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, scene.leafCount);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    if (scene.lightCount > 0 && flat < 1) {
      activate(lightProgram);
      gl.uniform1f(uniform(lightProgram, "u_pixels"), pixels);
      gl.bindVertexArray(lightArray);
      gl.drawArrays(gl.POINTS, 0, scene.lightCount);
    }
    if (!still && flat < 1) {
      activate(fallingProgram);
      gl.uniform4f(
        uniform(fallingProgram, "u_falling"),
        look.falling.speed,
        look.falling.size,
        season === "spring" || season === "autumn" ? 1 : 0,
        0,
      );
      gl.uniform3f(
        uniform(fallingProgram, "u_color"),
        ...rgb(look.falling.color),
      );
      gl.bindVertexArray(fallingArray);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, look.falling.count);
    }
    gl.depthMask(true);
    gl.bindVertexArray(null);
  };

  const settled = () =>
    flat === flatGoal && grow === 1 && swap === 1 && (still || flat === 1);

  const tick = (now: number) => {
    frame = null;
    if (destroyed || gl.isContextLost()) return;
    const elapsed = last === null ? 0 : Math.min(64, now - last);
    last = now;
    if (still) {
      flat = flatGoal;
      grow = 1;
      swap = 1;
    } else {
      clock += elapsed / 1000;
      const step = elapsed / FLAT_MS;
      flat =
        flatGoal > flat
          ? Math.min(flatGoal, flat + step)
          : Math.max(flatGoal, flat - step);
      grow = Math.min(1, grow + elapsed / GROW_MS);
      swap = Math.min(1, swap + elapsed / SWAP_MS);
    }
    draw();
    if (settled()) last = null;
    else schedule();
  };

  const schedule = () => {
    if (destroyed || !visible || frame !== null) return;
    frame = requestAnimationFrame(tick);
  };

  const lost = (event: Event) => {
    event.preventDefault();
    if (!destroyed) options.onUnavailable();
  };
  canvas.addEventListener("webglcontextlost", lost);

  const sight = new IntersectionObserver((entries) => {
    visible = entries.at(-1)?.isIntersecting ?? true;
    if (visible) {
      last = null;
      schedule();
    } else if (frame !== null) {
      cancelAnimationFrame(frame);
      frame = null;
    }
  });
  sight.observe(canvas);

  plant();
  resize(measure());
  const stopMeasuring = observeSharedResize(canvas, {
    read: measure,
    write: resize,
  });
  schedule();

  return {
    setMatrix(next) {
      if (next === matrix) return;
      const sameSize = next.length === matrix.length;
      matrix = next;
      if (!sameSize) plant();
      else {
        const previous = targets;
        targets = assignLeaves(scene, matrix);
        upload(fromData, previous);
        upload(toData, targets);
        swap = still ? 1 : 0;
      }
      schedule();
    },
    setSeason(next) {
      if (next === season) return;
      season = next;
      plant();
      grow = still || flat > 0.5 ? 1 : 0;
      schedule();
    },
    setFlat(next) {
      flatGoal = next ? 1 : 0;
      if (next) {
        const full = Math.PI * 2;
        yawOffset -= Math.round((yawOffset + TREE_YAW) / full) * full;
      }
      schedule();
    },
    setStill(next) {
      still = next;
      schedule();
    },
    turn(radians) {
      if (flatGoal === 1) return;
      yawOffset += radians;
      schedule();
    },
    destroy() {
      destroyed = true;
      if (frame !== null) cancelAnimationFrame(frame);
      stopMeasuring();
      sight.disconnect();
      canvas.removeEventListener("webglcontextlost", lost);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
