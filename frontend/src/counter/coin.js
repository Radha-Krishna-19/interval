// The brass token of one order: number in front, code on the back, masala dust at the end.
import * as THREE from 'three';
import { MeshSurfaceSampler } from 'three/addons/math/MeshSurfaceSampler.js';
import { mesh } from './food.js';
import { brass, painted } from './materials.js';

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
    for (let i = 0; i < 140; i++) {
      // pockets and coins
      g.strokeStyle = Math.random() > 0.5 ? '#000' : '#fff';
      g.lineWidth = 1;
      g.beginPath();
      const x = Math.random() * 512,
        y = Math.random() * 512;
      g.moveTo(x, y);
      g.lineTo(x + (Math.random() - 0.5) * 90, y + (Math.random() - 0.5) * 90);
      g.stroke();
    }
  });
  bump.colorSpace = THREE.NoColorSpace;
  const tint = painted(512, 512, (g) => g.drawImage(bump.image, 0, 0));
  return new THREE.MeshPhysicalMaterial({
    color: '#f3c264',
    metalness: 1,
    roughness: 0.34,
    bumpMap: bump,
    bumpScale: 5,
    map: tint,
    clearcoat: 0.25,
  });
}

function masala() {
  const N = 26000;
  const pos = new Float32Array(N * 3),
    col = new Float32Array(N * 3),
    rand = new Float32Array(N);
  const spices = ['#c8551b', '#e0a021', '#a4301a', '#7d4a1d', '#f0c24a', '#d9822b'].map(
    (c) => new THREE.Color(c),
  );
  const from = new MeshSurfaceSampler(
    new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.14, 64).rotateX(Math.PI / 2)),
  ).build();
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
  const points = new THREE.Points(
    geo,
    new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      vertexColors: true,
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
    }),
  );
  points.frustumCulled = false;
  points.visible = false;
  return { points, uniforms };
}

const fit = (g, text, size, width) => {
  do g.font = `${size}px Yatra, serif`;
  while (g.measureText(text).width > width && (size -= 2) > 14);
};

export function buildCoin() {
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(34, 1, 0.1, 30);
  const coin = new THREE.Group();
  const disc = new THREE.CircleGeometry(0.94, 72);
  const plain = face(() => {});
  const A = new THREE.Mesh(disc, plain),
    B = new THREE.Mesh(disc, plain);
  A.position.z = 0.07;
  B.position.z = -0.07;
  B.rotation.y = Math.PI;
  const rim = mesh(
    new THREE.LatheGeometry(
      [
        [0.93, -0.07],
        [0.985, -0.055],
        [1, -0.03],
        [1, 0.03],
        [0.985, 0.055],
        [0.93, 0.07],
      ].map(([x, y]) => new THREE.Vector2(x, y)),
      96,
    ).rotateX(Math.PI / 2),
    brass,
  );
  const dust = masala();
  coin.add(rim, A, B, dust.points);
  scene.add(coin);
  const lamp = new THREE.DirectionalLight('#fff1d8', 2.4);
  lamp.position.set(-2, 3, 5);
  scene.add(lamp);

  let vel = 0,
    angle = 0,
    tip = 0,
    drop = 1,
    crumble = -1;
  const swap = (m, draw) => {
    const old = m.material;
    m.material = face(draw);
    if (old === plain) return;
    old.map.dispose();
    old.bumpMap.dispose();
    old.dispose();
  };
  return {
    scene,
    cam,
    /** Stamp both sides again. The code is drawn only when the server has given it to us. */
    stamp({ number, place, status, code }) {
      swap(A, (g) => {
        g.font = '190px Yatra, serif';
        g.fillText(number, 256, 262);
        fit(g, place, 36, 300);
        g.fillText(place, 256, 140);
        fit(g, status, 40, 280);
        g.fillText(status, 256, 386);
      });
      swap(B, (g) => {
        if (!code) return;
        g.font = '112px Yatra, serif';
        g.fillText(code.slice(0, 3), 256, 218);
        g.fillText(code.slice(3), 256, 324);
        g.font = '32px Yatra, serif';
        g.fillText('say this', 256, 126);
      });
    },
    /** Come flying out of the slot. */
    arrive() {
      drop = 0;
      vel = 15;
    },
    spin(v = 14) {
      vel += v;
    },
    crumble() {
      if (crumble < 0) crumble = 0;
    },
    get gone() {
      return crumble >= 1.25;
    },
    update(dt, aspect, dpr, h, side, room = 1) {
      cam.aspect = aspect;
      cam.position.z = (aspect < 0.8 ? 8 : aspect < 1.3 ? 4.6 : 5) * room;
      cam.updateProjectionMatrix();
      dust.uniforms.uPx.value = dpr * (h / 820);
      drop = Math.min(1, drop + dt * 1.15);
      const k = 1 - Math.pow(1 - drop, 4);
      coin.position.set(0, THREE.MathUtils.lerp(2.6, 0, k), THREE.MathUtils.lerp(-7, 0, k));
      // spin with friction; when slow, a spring turns it to the side that should show
      angle += vel * dt;
      vel *= Math.exp(-dt * 1.5);
      if (Math.abs(vel) < 4.5) {
        const want = side === 'back' ? Math.PI : 0;
        const goal = Math.round((angle + vel * 0.25 - want) / (Math.PI * 2)) * Math.PI * 2 + want;
        vel += (goal - angle) * 26 * dt - vel * 4.6 * dt;
      }
      tip *= Math.exp(-dt * 2);
      const now = performance.now();
      coin.rotation.set(tip + Math.sin(now / 1400) * 0.05, angle + Math.sin(now / 1700) * 0.06, 0);
      if (crumble >= 0) {
        crumble += dt * 0.62;
        dust.points.visible = true;
        dust.uniforms.uT.value = crumble;
        A.visible = B.visible = rim.visible = crumble < 0.03;
        vel *= 0.9;
      }
    },
    push(dx, dy) {
      vel += dx * 0.075;
      tip = THREE.MathUtils.clamp(tip + dy * 0.003, -0.5, 0.5);
    },
  };
}
