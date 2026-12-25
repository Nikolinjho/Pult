const CAMERA = `#version 300 es
precision highp float;
uniform vec2 u_yaw;
uniform vec2 u_pitch;
uniform vec4 u_view;
uniform float u_flat;
uniform float u_grow;
uniform float u_time;
uniform float u_wind;
uniform float u_modules;
vec4 project(vec3 p) {
  float x = p.x * u_yaw.x + p.z * u_yaw.y;
  float z = p.z * u_yaw.x - p.x * u_yaw.y;
  float up = p.y * u_pitch.x - z * u_pitch.y;
  float near = z * u_pitch.x + p.y * u_pitch.y;
  return vec4(x * u_view.x, (up - u_view.z) * u_view.y, -near * 0.005, 1.0);
}
float ease(float t) {
  t = clamp(t, 0.0, 1.0);
  return t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
}
`;

const FRAGMENT = `#version 300 es
precision highp float;
uniform float u_flat;
uniform float u_modules;
const vec3 LIGHT = vec3(-0.55, 0.81, 0.2);
out vec4 outColor;
`;

export const LEAF_VERTEX = `${CAMERA}
layout(location=0) in vec2 a_shape;
layout(location=1) in vec4 a_place;
layout(location=2) in vec4 a_normal;
layout(location=3) in vec4 a_direction;
layout(location=4) in vec4 a_color;
layout(location=5) in vec4 a_code;
layout(location=6) in vec3 a_from;
layout(location=7) in vec3 a_to;
uniform float u_swap;
out vec3 v_world;
out vec3 v_normal;
out vec3 v_color;
out vec3 v_code;
out float v_flat;
void main() {
  float seed = a_direction.w;
  float order = a_code.w;
  float fold = ease(u_flat * 1.75 - 0.45 * seed - 0.3 * (1.0 - order));
  float grown = ease((u_grow * 1.7 - order) / 0.7 - 0.25 * seed * (1.0 - u_grow));
  vec3 normal = a_normal.xyz;
  vec3 along = a_direction.xyz;
  vec3 across = normalize(cross(normal, along));
  float size = a_place.w * grown;
  vec3 leaf = along * a_shape.x * size + across * a_shape.y * size * a_normal.w;
  leaf += normal * abs(a_shape.y) * size * 0.16;
  vec3 sway = vec3(sin(u_time * 1.3 + a_place.y * 0.16 + a_place.x * 0.12), 0.0,
                   cos(u_time * 1.05 + a_place.y * 0.14 + a_place.z * 0.12));
  float flutter = sin(u_time * 2.6 + seed * 40.0) * 0.07;
  leaf += normal * a_shape.x * flutter * u_wind * size;
  vec3 tree = a_place.xyz * mix(vec3(0.55, 0.75, 0.55), vec3(1.0), grown) + leaf;
  tree += sway * u_wind * 0.35 * order;
  float swap = ease(u_swap * 1.5 - 0.5 * seed);
  vec3 cell = mix(a_from, a_to, swap);
  float hop = sin(swap * 3.14159) * step(0.001, distance(a_from, a_to));
  float reach = abs(a_shape.y) > 0.5 ? 0.5 : a_shape.x;
  vec2 corner = vec2(reach - 0.5 + a_shape.y * 0.5, reach - 0.5 - a_shape.y * 0.5);
  vec3 tile = vec3(cell.x, 0.3 + hop * 0.5, cell.y);
  tile.xz += corner * 1.015 * cell.z;
  tile.y -= 0.2 * (1.0 - cell.z);
  vec3 world = mix(tree, tile, fold);
  world.y += sin(fold * 3.14159) * (1.0 + 2.5 * seed);
  v_world = world;
  v_normal = normal;
  v_color = a_color.rgb * a_color.a * (0.94 + 0.12 * seed);
  v_code = a_code.rgb * (0.93 + 0.13 * fract(seed * 17.0));
  v_flat = fold;
  gl_Position = project(world);
}
`;

export const LEAF_FRAGMENT = `${FRAGMENT}
in vec3 v_world;
in vec3 v_normal;
in vec3 v_color;
in vec3 v_code;
in float v_flat;
void main() {
  vec3 facet = normalize(cross(dFdx(v_world), dFdy(v_world)) + vec3(0.0, 1e-9, 0.0));
  if (dot(facet, v_normal) < 0.0) facet = -facet;
  vec3 normal = normalize(mix(facet, normalize(v_normal), 0.68));
  float light = dot(normal, LIGHT);
  float lit = smoothstep(-0.5, 0.95, light);
  vec3 tree = v_color * mix(vec3(0.56, 0.58, 0.76), vec3(1.19, 1.15, 1.03), lit);
  outColor = vec4(mix(tree, v_code, smoothstep(0.35, 1.0, v_flat)), 1.0);
}
`;

export const SOLID_VERTEX = `${CAMERA}
layout(location=0) in vec3 a_position;
layout(location=1) in vec3 a_normal;
layout(location=2) in vec3 a_color;
layout(location=3) in vec3 a_code;
layout(location=4) in vec3 a_anchor;
layout(location=5) in float a_kind;
uniform float u_margin;
out vec3 v_world;
out vec3 v_normal;
out vec3 v_color;
out vec3 v_code;
flat out float v_kind;
void main() {
  vec3 world = a_position;
  vec3 normal = a_normal;
  if (a_kind < 0.5) {
    world.xz += sign(world.xz) * u_margin;
  } else {
    float order = clamp(a_anchor.y / (u_modules * 0.97), 0.0, 1.0) * 0.8;
    float shown = ease((u_grow - order * 1.05) / 0.16);
    vec3 offset = world - a_anchor;
    if (a_kind > 1.5 && a_kind < 2.5) {
      float fold = ease(u_flat * 1.4 - 0.2);
      offset *= shown;
      offset.y *= mix(1.0, 0.25, fold);
      world = a_anchor + offset + vec3(0.0, 0.35 * fold, 0.0);
    } else {
      if (a_kind > 2.5) {
        float x = offset.x;
        offset.x = x * u_yaw.x - offset.z * u_yaw.y;
        offset.z = x * u_yaw.y + offset.z * u_yaw.x;
        float nx = normal.x;
        normal.x = nx * u_yaw.x - normal.z * u_yaw.y;
        normal.z = nx * u_yaw.y + normal.z * u_yaw.x;
      }
      offset *= shown * (1.0 - ease(u_flat * 2.2));
      world = a_anchor + offset;
      world.xz += vec2(sin(u_time * 1.3 + a_anchor.y * 0.16 + a_anchor.x * 0.12),
                       cos(u_time * 1.05 + a_anchor.y * 0.14 + a_anchor.z * 0.12))
                  * u_wind * 0.35 * order;
    }
  }
  v_world = world;
  v_normal = normal;
  v_color = a_color;
  v_code = a_code;
  v_kind = a_kind;
  gl_Position = project(world);
}
`;

export const SOLID_FRAGMENT = `${FRAGMENT}
uniform vec3 u_side;
uniform float u_grow;
in vec3 v_world;
in vec3 v_normal;
in vec3 v_color;
in vec3 v_code;
flat in float v_kind;
float ring(vec2 p, vec2 center) {
  vec2 d = abs(p - center);
  return max(d.x, d.y) - 3.5;
}
void main() {
  float light = dot(normalize(v_normal), LIGHT);
  float lit = smoothstep(-0.5, 0.95, light);
  if (v_kind < 0.5) {
    if (v_normal.y < 0.5) {
      vec3 side = u_side * mix(0.82, 1.06, lit);
      outColor = vec4(mix(side, v_code, u_flat), 1.0);
      return;
    }
    vec2 p = v_world.xz;
    float scale = u_modules / 37.0;
    float shadow = 1.0 - smoothstep(5.0, 18.0, length((p - vec2(4.0, -1.0) * scale) / scale));
    float c = u_modules * 0.5 - 3.5;
    float near = min(ring(p, vec2(-c)), min(ring(p, vec2(c, -c)), ring(p, vec2(-c, c))));
    float contact = 1.0 - smoothstep(0.0, 1.3, near);
    float shade = (0.36 * shadow * u_grow + 0.16 * contact) * (1.0 - u_flat);
    vec3 top = mix(v_color, v_code, u_flat);
    outColor = vec4(top * mix(vec3(1.0), vec3(0.50, 0.55, 0.70), shade), 1.0);
    return;
  }
  vec3 tree = v_color * mix(vec3(0.62, 0.64, 0.80), vec3(1.16, 1.12, 1.04), lit);
  float code = v_kind > 1.5 && v_kind < 2.5 ? smoothstep(0.4, 1.0, u_flat) : 0.0;
  outColor = vec4(mix(tree, v_code, code), 1.0);
}
`;

export const LIGHT_VERTEX = `${CAMERA}
layout(location=0) in vec4 a_light;
uniform float u_pixels;
out float v_power;
void main() {
  float order = clamp(a_light.y / (u_modules * 0.97), 0.0, 1.0) * 0.8;
  float shown = ease((u_grow - order * 1.05) / 0.16) * (1.0 - ease(u_flat * 2.2));
  float twinkle = 0.72 + 0.28 * sin(u_time * (1.2 + a_light.w) + a_light.w * 60.0);
  v_power = shown * mix(1.0, twinkle, step(0.0001, u_wind));
  gl_Position = project(a_light.xyz);
  gl_PointSize = 4.4 * u_pixels * u_modules / 37.0;
}
`;

export const LIGHT_FRAGMENT = `#version 300 es
precision highp float;
in float v_power;
out vec4 outColor;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float core = 1.0 - smoothstep(0.17, 0.30, r);
  float halo = pow(max(0.0, 1.0 - r), 1.9) * 0.62;
  float alpha = max(core, halo) * v_power;
  vec3 color = mix(vec3(1.0, 0.76, 0.22), vec3(1.0, 0.97, 0.80), core);
  outColor = vec4(color * alpha, alpha);
}
`;

export const FALLING_VERTEX = `${CAMERA}
layout(location=0) in vec2 a_shape;
uniform vec4 u_falling;
out vec2 v_shape;
out float v_alpha;
float hash(float n) { return fract(sin(n * 127.1) * 43758.5453); }
void main() {
  float id = float(gl_InstanceID);
  float a = hash(id + 1.0);
  float b = hash(id + 31.0);
  float c = hash(id + 67.0);
  float life = fract(b + u_time * u_falling.x * (0.7 + 0.6 * c));
  float scale = u_modules / 37.0;
  float angle = a * 6.28318;
  float radius = (4.0 + 17.0 * sqrt(c)) * scale;
  vec3 p = vec3(cos(angle) * radius, mix(33.0, 0.4, life) * scale, sin(angle) * radius);
  p.x += sin(u_time * 0.9 + a * 20.0) * 1.3 * scale;
  p.z += cos(u_time * 0.7 + b * 20.0) * 1.3 * scale;
  float spin = u_time * (0.6 + a) + b * 6.28318;
  vec2 q = vec2(a_shape.x - 0.5, a_shape.y);
  q = mat2(cos(spin), sin(spin), -sin(spin), cos(spin)) * q;
  q.y *= mix(1.0, 0.45 + 0.55 * abs(sin(spin * 0.8)), u_falling.z);
  float size = u_falling.y * (0.7 + 0.7 * c) * scale;
  vec4 clip = project(p);
  clip.xy += q * size * 2.0 * u_view.xy;
  v_shape = vec2(a_shape.x * 2.0 - 1.0, a_shape.y * 2.0);
  v_alpha = smoothstep(0.0, 0.08, life) * (1.0 - smoothstep(0.9, 1.0, life))
          * (1.0 - ease(u_flat * 3.0)) * u_grow;
  gl_Position = clip;
}
`;

export const FALLING_FRAGMENT = `#version 300 es
precision highp float;
uniform vec4 u_falling;
uniform vec3 u_color;
in vec2 v_shape;
in float v_alpha;
out vec4 outColor;
void main() {
  float r = length(v_shape);
  float leaf = 1.0 - smoothstep(0.82, 0.95, abs(v_shape.y) * 1.7 + v_shape.x * v_shape.x);
  float dotShape = 1.0 - smoothstep(0.45, 0.72, r);
  float alpha = mix(dotShape, leaf, u_falling.z) * v_alpha * 0.92;
  outColor = vec4(u_color * alpha, alpha);
}
`;
