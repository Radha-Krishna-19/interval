// The brass token (spin it, the code is on the back), masala dust, and the pickup drum.
import * as THREE from 'three';
import { MeshSurfaceSampler } from 'three/addons/math/MeshSurfaceSampler.js';
import { mesh } from './food.js';
import { brass, painted, steel } from './materials.js';

function face(draw) {
  const bump = painted(512, 512, (g) => {
    g.fillStyle = '#777';
    g.fillRect(0, 0, 512, 512);
    g.strokeStyle = g.fillStyle = '#fff';
    g.lineWidth = 16;
    g.beginPath();
    g.arc(256, 256, 228, 0, 7);
    g.stroke();
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      g.beginPath();
      g.arc(256 + Math.cos(a) * 203, 256 + Math.sin(a) * 203, 5, 0, 7);
      g.fill();
    }
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    draw(g);
    g.globalAlpha = 0.12;
    for (let i = 0; i < 140; i++) { // pockets and coins
      g.strokeStyle = Math.random() > 0.5 ? '#000' : '#fff';
      g.lineWidth = 1;
      g.beginPath();
      const x = Math.random() * 512, y = Math.random() * 512;
      g.moveTo(x, y);
      g.lineTo(x + (Math.random() - 0.5) * 90, y + (Math.random() - 0.5) * 90);
      g.stroke();
    }
  });
  bump.colorSpace = THREE.NoColorSpace;
  const tint = painted(512, 512, (g) => g.drawImage(bump.image, 0, 0));
  return new THREE.MeshPhysicalMaterial({
    color: '#f3c264', metalness: 1, roughness: 0.34, bumpMap: bump, bumpScale: 5, map: tint, clearcoat: 0.25,
  });
}

function masala() {
  const N = 26000;
  const pos = new Float32Array(N * 3), col = new Float32Array(N * 3), rand = new Float32Array(N);
  const spices = ['#c8551b', '#e0a021', '#a4301a', '#7d4a1d', '#f0c24a', '#d9822b'].map((c) => new THREE.Color(c));
  const from = new MeshSurfaceSampler(new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.14, 64).rotateX(Math.PI / 2))).build();
  const v = new THREE.Vector3();
  for (let i = 0; i < N; i++) {
    from.sample(v);
    v.toArray(pos, i * 3);
    spices[Math.floor(Math.random() ** 1.3 * spices.length)].toArray(col, i * 3);
    rand[i] = Math.random();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aR', new THREE.BufferAttribute(rand, 1));
  const uniforms = { uT: { value: 0 }, uPx: { value: 1 } };
  const points = new THREE.Points(geo, new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, vertexColors: true,
    vertexShader: `uniform float uT, uPx; attribute float aR; varying vec3 vC; varying float vA;
      vec3 curl(vec3 p){ return vec3(sin(p.y*2.3+p.z*1.1)-cos(p.z*1.9), sin(p.z*2.1+p.x*1.3)-cos(p.x*1.7), sin(p.x*2.7+p.y*1.2)-cos(p.y*2.2)); }
      void main(){ vC = color; vec3 p = position;
        float start = (p.x * .5 + .5) * .38 + aR * .12;   // it crumbles from one side
        float t = clamp((uT - start) / .5, 0., 1.);
        p += curl(p * 1.3 + uT * 2.) * t * .62 * (.4 + aR) + vec3(t * 1.5, t * t * -.5 + t * .75, t * .6) * (.35 + aR);
        vA = 1. - smoothstep(.55, 1., t);
        vec4 mv = modelViewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * mv;
        gl_PointSize = uPx * (9. + aR * 15.) / -mv.z; }`,
    fragmentShader: `varying vec3 vC; varying float vA;
      void main(){ vec2 q = gl_PointCoord - .5; float d = length(q); if (d > .5) discard;
        gl_FragColor = vec4(vC * (1.05 - q.y * .5 - d * .5), vA);
        #include <colorspace_fragment>
      }`,
  }));
  points.frustumCulled = false;
  points.visible = false;
  return { points, uniforms };
}

export function buildToken(number, code) {
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(34, 1, 0.1, 30);
  const front = face((g) => {
    g.font = '190px Yatra';
    g.fillText(number, 256, 262);
    g.font = '34px Yatra';
    g.fillText('Sopanam Mess', 256, 138);
    g.fillText('one tray', 256, 386);
  });
  const back = face((g) => {
    g.font = '112px Yatra';
    g.fillText(code.slice(0, 3), 256, 218);
    g.fillText(code.slice(3), 256, 324);
    g.font = '32px Yatra';
    g.fillText('say this', 256, 126);
  });
  const rim = mesh(
    new THREE.LatheGeometry([[0.93, -0.07], [0.985, -0.055], [1, -0.03], [1, 0.03], [0.985, 0.055], [0.93, 0.07]].map(([x, y]) => new THREE.Vector2(x, y)), 96).rotateX(Math.PI / 2),
    brass,
  );
  const disc = new THREE.CircleGeometry(0.94, 72);
  const A = new THREE.Mesh(disc, front), B = new THREE.Mesh(disc, back);
  A.position.z = 0.07;
  B.position.z = -0.07;
  B.rotation.y = Math.PI;
  const coin = new THREE.Group();
  const dust = masala();
  coin.add(rim, A, B, dust.points);
  scene.add(coin);
  const lamp = new THREE.DirectionalLight('#fff1d8', 2.4);
  lamp.position.set(-2, 3, 5);
  scene.add(lamp);

  let vel = 0, angle = 0, tip = 0, drop = -1, crumble = -1, touched = false;
  const solid = (on) => (A.visible = B.visible = rim.visible = on);
  return {
    scene,
    cam,
    start() {
      drop = 0;
      crumble = -1;
      vel = 15;
      angle = 0;
      touched = false;
      dust.points.visible = false;
      solid(true);
    },
    push(dx, dy) {
      touched = true;
      vel += dx * 0.075;
      tip = THREE.MathUtils.clamp(tip + dy * 0.003, -0.5, 0.5);
    },
    flip() {
      touched = true;
      vel = 7.4;
    },
    crumble() {
      crumble = 0;
    },
    get gone() {
      return crumble >= 1.25;
    },
    update(dt, aspect, dpr, h) {
      cam.aspect = aspect;
      cam.position.z = aspect < 0.8 ? 8 : 5;
      cam.updateProjectionMatrix();
      dust.uniforms.uPx.value = dpr * (h / 820);
      if (drop >= 0) drop = Math.min(1, drop + dt * 1.15);
      const k = 1 - Math.pow(1 - drop, 4);
      coin.position.set(0, THREE.MathUtils.lerp(2.6, 0.3, k), THREE.MathUtils.lerp(-7, 0, k));
      // spin with friction; when slow, settle on the nearest side
      angle += vel * dt;
      vel *= Math.exp(-dt * 1.5);
      if (Math.abs(vel) < 2.4) {
        // until you touch it, it only ever rests number side up: the code stays private
        const turn = touched ? Math.PI : Math.PI * 2;
        const side = Math.round(angle / turn) * turn;
        vel += (side - angle) * 22 * dt - vel * 3.2 * dt;
      }
      tip *= Math.exp(-dt * 2);
      const now = performance.now();
      coin.rotation.set(tip + Math.sin(now / 1400) * 0.05, angle + Math.sin(now / 1700) * 0.06, 0);
      if (crumble >= 0) {
        crumble += dt * 0.62;
        dust.points.visible = true;
        dust.uniforms.uT.value = crumble;
        solid(crumble < 0.03);
        vel *= 0.9;
      }
    },
  };
}

/** A drum of pickup times: every ten minutes from now. */
export function buildDrum(x) {
  const N = 14, SHOWN = 10, times = []; // four rows stay bare brass, so the last time never touches the first
  const now = new Date(Date.now() + 10 * 60000);
  now.setMinutes(Math.ceil(now.getMinutes() / 10) * 10, 0, 0);
  for (let i = 0; i < SHOWN; i++) times.push(new Date(now.getTime() + i * 600000).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }));
  const tex = painted(1024, 2048, (g, w, h) => {
    const row = h / N;
    for (let i = 0; i < N; i++) {
      g.fillStyle = i >= SHOWN ? '#b98a35' : i % 2 ? '#14484d' : '#1a575c';
      g.fillRect(0, i * row, w, row);
      g.fillStyle = '#e2b04a';
      g.fillRect(0, i * row, w, 3);
      g.fillStyle = '#fdf6e6';
      g.font = `${row * 0.66}px Yatra`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      if (i < SHOWN) g.fillText(times[i], w / 2, (i + 0.55) * row);
    }
  });
  const R = 0.46, W = 1.12;
  // built by hand so the rows run around the drum and row 0 faces you at angle 0
  const S = 98, pos = [], uv = [], nor = [], idx = [];
  for (let i = 0; i <= S; i++) {
    const v = i / S, a = (v - 0.5 / N) * Math.PI * 2; // going down the sheet goes down the front
    const y = -Math.sin(a), z = Math.cos(a);
    for (const s of [-1, 1]) {
      pos.push((s * W) / 2, y * R, z * R);
      nor.push(0, y, z);
      uv.push((s + 1) / 2, 1 - v);
    }
    if (i < S) idx.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  const body = new THREE.Mesh(geo, new THREE.MeshPhysicalMaterial({ map: tex, roughness: 0.3, clearcoat: 0.5, envMapIntensity: 0.7 }));
  body.castShadow = true;
  const group = new THREE.Group(), turn = new THREE.Group();
  turn.add(body);
  for (const s of [-1, 1]) {
    turn.add(mesh(new THREE.CylinderGeometry(R + 0.05, R + 0.05, 0.05, 72).rotateZ(Math.PI / 2), brass, (s * W) / 2, 0, 0));
    turn.add(mesh(new THREE.CylinderGeometry(0.1, 0.13, 0.1, 40).rotateZ(Math.PI / 2), brass, s * (W / 2 + 0.07), 0, 0));
    group.add(mesh(new THREE.BoxGeometry(0.05, 0.62, 0.16), steel, s * (W / 2 + 0.11), -0.3, 0));
    group.add(mesh(new THREE.ConeGeometry(0.05, 0.16, 4).rotateZ((s * Math.PI) / 2), brass, s * (W / 2 - 0.05), 0, R + 0.04));
  }
  group.add(turn);
  group.position.set(x, 0.62, 0.0);

  let angle = 0, vel = 0, held = false, last = 0;
  const per = (Math.PI * 2) / N;
  return {
    group,
    times,
    hold(v) {
      held = v;
    },
    push(dy) {
      const over = angle > 0 || angle < -(SHOWN - 1) * per;
      angle += dy * (over ? 0.002 : 0.0062);
      vel = dy * 0.0062 * 60;
    },
    nudge(n) {
      vel = 0;
      angle = THREE.MathUtils.clamp(angle - n * per, -(SHOWN - 1) * per, 0);
    },
    get index() {
      return THREE.MathUtils.clamp(Math.round(-angle / per), 0, SHOWN - 1);
    },
    /** True when a new time clicks past the pointer. */
    update(dt) {
      if (!held) {
        angle += vel * dt;
        vel *= Math.exp(-dt * 2.6);
        const low = -(SHOWN - 1) * per;
        if (angle > 0 || angle < low) vel += ((angle > 0 ? 0 : low) - angle) * 90 * dt - vel * 10 * dt; // no wrapping past the last time
        else if (Math.abs(vel) < 1.6) {
          const to = Math.round(angle / per) * per;
          vel += (to - angle) * 60 * dt - vel * 9 * dt;
        }
      }
      turn.rotation.x = angle;
      const moved = this.index !== last;
      last = this.index;
      return moved;
    },
  };
}
