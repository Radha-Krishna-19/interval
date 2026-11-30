// Every surface in the mess: steel, brass, enamel, oil paint, red oxide, and food.
import * as THREE from 'three';

/** Shared by everything that can be sucked into the token window. */
export const genie = {
  uGenie: { value: 0 },
  uSlot: { value: new THREE.Vector3() },
  uFrom: { value: new THREE.Vector3() },
};

const WARP_HEAD = `
uniform float uGenie; uniform vec3 uSlot, uFrom;
vec3 genieWarp(vec3 p) {
  // the part nearest the slot leaves first; the tail follows and gets thin
  float far = clamp(distance(p, uSlot) / 3.2, 0.0, 1.0);
  float t = clamp(uGenie * 2.1 - far * 1.1, 0.0, 1.0);
  t = t * t * (3.0 - 2.0 * t);
  vec3 axis = mix(uFrom, uSlot, t);
  vec3 side = p - uFrom;
  float thin = mix(1.0, 0.04, smoothstep(0.0, 0.85, t));
  vec3 q = axis + side * thin;
  q.y += sin(t * 3.14159) * 0.35;
  return mix(p, q, step(0.0001, uGenie) * step(0.525, p.z) * step(abs(p.x - uFrom.x), 1.1)); // only what is on the tray rail
}`;
const WARP_BODY = `
vec4 mvPosition = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  mvPosition = instanceMatrix * mvPosition;
#endif
mvPosition = modelMatrix * mvPosition;
mvPosition.xyz = genieWarp(mvPosition.xyz);
mvPosition = viewMatrix * mvPosition;
gl_Position = projectionMatrix * mvPosition;`;

const NOISE = `
float h31(vec3 p){ p = fract(p * vec3(127.1, 311.7, 74.7)); p += dot(p, p.yzx + 19.19); return fract((p.x + p.y) * p.z); }
float n3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z); }
float fbm(vec3 p){ return n3(p)*.5 + n3(p*2.1)*.25 + n3(p*4.3)*.15 + n3(p*9.1)*.1; }`;

/**
 * Adds the genie bend and, for food, a noise "skin": two colours mixed by 3D noise plus
 * matching bumps. No image files, so no downloads and no stock photos.
 */
export function finish(mat, skin) {
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, genie);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${WARP_HEAD}\nvarying vec3 vFood;`)
      .replace(
        '#include <project_vertex>',
        `${WARP_BODY}
        vFood = position;
        #ifdef USE_INSTANCING
          vFood += instanceMatrix[3].xyz * 5.0;
        #endif`,
      );
    if (!skin) return;
    s.uniforms.uA = { value: new THREE.Color(skin.a) };
    s.uniforms.uB = { value: new THREE.Color(skin.b) };
    s.uniforms.uC = { value: new THREE.Color(skin.c ?? skin.b) };
    s.uniforms.uK = {
      value: new THREE.Vector4(skin.scale, skin.bump ?? 0.02, skin.cut ?? 0.5, skin.soft ?? 0.2),
    };
    s.uniforms.uStretch = { value: new THREE.Vector3(...(skin.stretch ?? [1, 1, 1])) };
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\nvarying vec3 vFood; uniform vec3 uA,uB,uC,uStretch; uniform vec4 uK;\n${NOISE}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 fp = vFood * uStretch * uK.x;
        float fn = fbm(fp);
        float fs = smoothstep(uK.z - uK.w, uK.z + uK.w, fn);
        diffuseColor.rgb *= mix(uA, uB, fs);
        diffuseColor.rgb = mix(diffuseColor.rgb, uC * diffuseColor.rgb / max(mix(uA, uB, fs), vec3(.01)), smoothstep(.66, .74, n3(fp * 1.7 + 9.0)));`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        {
          vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition);
          float hx = dFdx(fn), hy = dFdy(fn);
          vec3 r1 = cross(dpy, normal), r2 = cross(normal, dpx);
          float det = dot(dpx, r1);
          vec3 g = sign(det) * (hx * r1 + hy * r2);
          normal = normalize(abs(det) * normal - uK.y * g);
        }`,
      );
  };
  mat.customProgramCacheKey = () => (skin ? 'food' : 'plain');
  return mat;
}

export const food = (a, b, o = {}) =>
  finish(
    new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: o.rough ?? 0.62,
      sheen: o.sheen ?? 0.35,
      sheenRoughness: 0.5,
      sheenColor: new THREE.Color(o.b2 ?? b),
      clearcoat: o.oil ?? 0,
      clearcoatRoughness: 0.25,
      envMapIntensity: o.env ?? 0.75,
    }),
    { a, b, ...o },
  );

/** Fine brushed lines for steel and brass. */
function brushed(w = 512, h = 512, strength = 46) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = '#808080';
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 2600; i++) {
    const v = 128 + (Math.random() - 0.5) * strength * 2;
    g.fillStyle = `rgba(${v},${v},${v},.35)`;
    g.fillRect(Math.random() * w - 80, Math.random() * h, 60 + Math.random() * 320, 1);
  }
  for (let i = 0; i < 46; i++) {
    // years of ladles
    g.strokeStyle = `rgba(${Math.random() > 0.5 ? 255 : 30},${Math.random() > 0.5 ? 255 : 30},255,.10)`;
    g.lineWidth = 0.8;
    g.beginPath();
    const x = Math.random() * w,
      y = Math.random() * h,
      a = Math.random() * 6.3,
      l = 10 + Math.random() * 60;
    g.moveTo(x, y);
    g.quadraticCurveTo(
      x + Math.cos(a) * l * 0.5 + 6,
      y + Math.sin(a) * l * 0.5,
      x + Math.cos(a) * l,
      y + Math.sin(a) * l,
    );
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}
const lines = brushed();
const big = lines.clone();
big.repeat.set(9, 1.2);

const metal = (color, roughness, map, extra) =>
  finish(
    new THREE.MeshPhysicalMaterial({
      color,
      metalness: 1,
      roughness,
      roughnessMap: map,
      bumpMap: map,
      bumpScale: 0.12,
      ...extra,
    }),
  );
export const steel = metal('#e2e6e8', 0.5, lines);
export const counterSteel = new THREE.MeshPhysicalMaterial({
  color: '#cfd5d7',
  metalness: 1,
  roughness: 0.6,
  roughnessMap: big,
  bumpMap: big,
  bumpScale: 0.2,
});
export const polished = metal('#f2f5f6', 0.32, lines, { bumpScale: 0.04 });
export const brass = metal('#d9a441', 0.36, lines);
export const iron = finish(
  new THREE.MeshStandardMaterial({ color: '#191b1c', metalness: 0.6, roughness: 0.55 }),
);

/** A painted sign: draw on a canvas, get a texture. */
export function painted(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
