// The last step of every frame: steam you can wipe, the rush blur, tone and a little grain.
import * as THREE from 'three';

const FRAG = `
uniform sampler2D tScene, tMask; uniform float uFog, uRush, uFlash, uSoft, uTime; uniform vec2 uRes;
varying vec2 vUv;
float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
void main() {
  vec2 uv = vUv;
  float clear = 1.0, edge = 0.0; vec2 bend = vec2(0.0);
  if (uFog > 0.001) {
    vec2 e = vec2(2.5) / vec2(textureSize(tMask, 0));
    float m = texture2D(tMask, uv).r, mx = texture2D(tMask, uv + vec2(e.x,0.)).r, my = texture2D(tMask, uv + vec2(0.,e.y)).r;
    float w = (n(uv * uRes / 42.0) - .5) * .12;   // water never has a clean edge
    clear = smoothstep(.40, .52, m + w);
    edge = smoothstep(.30, .46, m + w) * (1.0 - smoothstep(.46, .66, m + w));
    bend = vec2(mx - m, my - m) * .22;
    // beads of water sitting on the steam
    vec2 g = uv * vec2(uRes.x / uRes.y, 1.0) * 46.0; vec2 id = floor(g); vec2 f = fract(g) - .5;
    vec2 off = vec2(h(id), h(id + 7.3)) - .5;
    float bead = smoothstep(.17 * h(id + 3.1), 0.0, length(f - off * .6)) * step(.72, h(id + 1.7));
    bend += (f - off * .6) * bead * .05; clear = max(clear, bead * .8);
  }
  vec3 c = vec3(0.0);
  if (uRush > 0.002) {
    vec2 d = (uv - .5) * uRush * .30;
    float j = h(uv * uRes + uTime);
    for (int i = 0; i < 12; i++) {
      float k = (float(i) + j) / 12.0;
      vec2 s = uv - d * k;
      c += vec3(texture2D(tScene, s + d * .05).r, texture2D(tScene, s).g, texture2D(tScene, s - d * .05).b);
    }
    c /= 12.0;
  } else c = texture2D(tScene, uv + bend * uFog).rgb;
  if (uSoft > 0.01) c = mix(c, textureLod(tScene, uv, 4.5).rgb * .8, uSoft);
  if (uFog > 0.001) {
    vec3 blur = textureLod(tScene, uv, 5.0).rgb * .5 + textureLod(tScene, uv, 6.0).rgb * .5;
    float curl = n(uv * vec2(3., 5.) + vec2(0., -uTime * .05)) * .6 + n(uv * 9.0 - uTime * .04) * .4;
    vec3 steam = mix(blur * .9, vec3(.74, .80, .80), .52 + curl * .22);
    c = mix(c, steam, (1.0 - clear) * uFog);
    c += edge * uFog * vec3(.10, .12, .12) * smoothstep(-.004, .010, bend.y);
    c -= edge * uFog * .10 * smoothstep(.004, -.010, bend.y);
  }
  c = mix(c, vec3(1.25, 1.16, 1.0), uFlash);
  vec2 q = vUv - .5; c *= 1.0 - dot(q, q) * .42 * (1.0 - uFog * .6);
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.rgb += (h(vUv * uRes + fract(uTime)) - .5) * .016;
}`;

export class Lens {
  constructor(renderer) {
    this.r = renderer;
    this.target = new THREE.WebGLRenderTarget(4, 4, {
      type: THREE.HalfFloatType, samples: 4, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter,
    });
    this.paint = document.createElement('canvas');
    this.ctx = this.paint.getContext('2d', { willReadFrequently: true });
    this.mask = new THREE.CanvasTexture(this.paint);
    this.u = {
      tScene: { value: this.target.texture }, tMask: { value: this.mask }, uFog: { value: 0 }, uRush: { value: 0 },
      uFlash: { value: 0 }, uSoft: { value: 0 }, uTime: { value: 0 }, uRes: { value: new THREE.Vector2() },
    };
    this.scene = new THREE.Scene();
    const sheet = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        uniforms: this.u, depthTest: false, depthWrite: false, fragmentShader: FRAG,
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
      }),
    );
    sheet.frustumCulled = false;
    this.scene.add(sheet);
    this.cam = new THREE.Camera();
    this.drips = [];
  }

  size(w, h, dpr) {
    this.target.setSize(w * dpr, h * dpr);
    this.u.uRes.value.set(w, h);
    this.k = 560 / Math.max(w, h);
    this.paint.width = Math.round(w * this.k);
    this.paint.height = Math.round(h * this.k);
    this.mask.dispose();
    this.fogUp();
  }
  fogUp() {
    this.drips = [];
    this.ctx.fillStyle = '#000';
    this.ctx.fillRect(0, 0, this.paint.width, this.paint.height);
    this.mask.needsUpdate = true;
  }

  /** One soft touch. Soft touches that meet join into one clear shape, like water. */
  touch(x, y, radius) {
    const g = this.ctx, X = x * this.k, Y = y * this.k, R = radius * this.k;
    const s = g.createRadialGradient(X, Y, 0, X, Y, R);
    s.addColorStop(0, 'rgba(255,255,255,.9)');
    s.addColorStop(0.5, 'rgba(255,255,255,.42)');
    s.addColorStop(1, 'rgba(255,255,255,0)');
    g.globalCompositeOperation = 'lighter';
    g.fillStyle = s;
    g.fillRect(X - R, Y - R, R * 2, R * 2);
    g.globalCompositeOperation = 'source-over';
    this.mask.needsUpdate = true;
  }
  stroke(x0, y0, x1, y1, radius) {
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / (radius * 0.28)));
    for (let i = 1; i <= n; i++) this.touch(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n, radius);
    if (Math.random() < 0.16) this.drip(x1 + (Math.random() - 0.5) * radius, y1 + radius * 0.5);
  }
  drip(x, y) {
    this.drips.push({ x, y, r: 5 + Math.random() * 6, left: 60 + Math.random() * 190, v: 20 });
  }

  /** A word written with a finger: reveal it from left to right. */
  write(word, t, w, h) {
    const g = this.ctx, W = this.paint.width, H = this.paint.height;
    const size = Math.min(W * (w < h ? 0.27 : 0.19), H * 0.34);
    g.save();
    g.fillStyle = '#000';
    g.fillRect(0, 0, W, H);
    g.beginPath();
    g.rect(0, 0, W * (0.04 + t * 0.94), H);
    g.clip();
    g.font = `700 ${size}px Kalam`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.shadowColor = '#fff';
    g.shadowBlur = size * 0.05;
    g.lineWidth = size * 0.04;
    g.lineJoin = 'round';
    g.strokeStyle = g.fillStyle = '#fff';
    g.strokeText(word, W / 2, H * 0.42);
    g.fillText(word, W / 2, H * 0.42);
    g.restore();
    this.mask.needsUpdate = true;
  }
  clearedPart() {
    const d = this.ctx.getImageData(0, 0, this.paint.width, this.paint.height).data;
    let n = 0, all = 0;
    for (let i = 0; i < d.length; i += 4 * 37) {
      all++;
      if (d[i] > 115) n++;
    }
    return n / all;
  }
  step(dt) {
    for (const d of this.drips) {
      d.v = Math.min(240, d.v + dt * 320 * Math.random());
      const y = d.y + d.v * dt;
      this.touch(d.x + (Math.random() - 0.5) * 1.4, y, d.r * 1.7);
      d.left -= y - d.y;
      d.y = y;
    }
    this.drips = this.drips.filter((d) => d.left > 0);
    this.u.uTime.value += dt;
  }
  draw(scene, cam) {
    this.r.setRenderTarget(this.target);
    this.r.render(scene, cam);
    this.r.setRenderTarget(null);
    this.r.render(this.scene, this.cam);
  }
}
