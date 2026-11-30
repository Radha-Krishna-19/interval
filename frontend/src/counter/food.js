// Food, built from shapes and noise. kinds.* says how a pan looks and what one helping is.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { brass, finish, food, polished, steel, iron } from './materials.js';

const lathe = (pts, n = 40) =>
  new THREE.LatheGeometry(
    pts.map(([x, y]) => new THREE.Vector2(x, y)),
    n,
  );
let seed = 7;
export const rnd = (a = 0, b = 1) =>
  a + (b - a) * ((seed = (seed * 16807) % 2147483647) / 2147483647);

function wobble(geo, amount, scale) {
  const p = geo.attributes.position,
    v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n =
      Math.sin(v.x * scale + 1.3) *
      Math.sin(v.y * scale * 1.2 + 4) *
      Math.sin(v.z * scale * 0.9 + 2);
    v.multiplyScalar(1 + n * amount);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

/* ---------- shapes of one piece ---------- */
const idliGeo = lathe([
  [0, 0],
  [0.06, 0.002],
  [0.11, 0.016],
  [0.136, 0.038],
  [0.142, 0.046],
  [0.136, 0.054],
  [0.112, 0.074],
  [0.06, 0.09],
  [0, 0.095],
]);
const vadaGeo = wobble(
  new THREE.TorusGeometry(0.082, 0.05, 18, 40)
    .rotateX(Math.PI / 2)
    .scale(1, 1.05, 1)
    .translate(0, 0.05, 0),
  0.05,
  34,
);
const pooriGeo = wobble(
  lathe(
    [
      [0, 0],
      [0.08, 0.004],
      [0.15, 0.028],
      [0.168, 0.05],
      [0.15, 0.085],
      [0.09, 0.12],
      [0, 0.132],
    ],
    36,
  ),
  0.04,
  18,
);

function dosaGeometry(len = 0.66) {
  // a cone-ish roll: a spiral sheet swept along x
  const geo = new THREE.BufferGeometry(),
    pos = [],
    idx = [],
    U = 64,
    V = 46;
  for (let v = 0; v <= V; v++) {
    const x = (v / V - 0.5) * len,
      open = 1 + Math.abs(v / V - 0.5) ** 3 * 1.6;
    for (let u = 0; u <= U; u++) {
      const a = (u / U) * Math.PI * 3.3 + 0.6,
        r = (0.052 + (u / U) * 0.03) * open + Math.sin(u * 0.7 + v * 0.35) * 0.0016;
      pos.push(
        x + Math.sin(u * 0.45) * 0.012 * (v === 0 || v === V ? 1 : 0),
        Math.sin(a) * r * 0.78 + 0.075,
        Math.cos(a) * r * 1.15,
      );
    }
  }
  for (let v = 0; v < V; v++)
    for (let u = 0; u < U; u++) {
      const i = v * (U + 1) + u;
      idx.push(i, i + 1, i + U + 1, i + 1, i + U + 2, i + U + 1);
    }
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute(
    'uv',
    new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2),
  );
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}
const dosaGeo = dosaGeometry();

function samosaGeometry() {
  // a tetrahedron with soft faces: distance to its four planes, blended
  const g = new THREE.SphereGeometry(1, 48, 36),
    p = g.attributes.position,
    v = new THREE.Vector3();
  const planes = [
    [1, 1, 1],
    [-1, -1, 1],
    [-1, 1, -1],
    [1, -1, -1],
  ].map((n) => new THREE.Vector3(...n).normalize());
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    const sum = planes.reduce((s, n) => s + Math.max(0, v.dot(n)) ** 5, 0);
    v.multiplyScalar(0.062 / sum ** (1 / 5));
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g.rotateX(0.95).rotateZ(-0.6).translate(0, 0.062, 0);
}
const samosaGeo = samosaGeometry();
const grainGeo = new THREE.CapsuleGeometry(0.0062, 0.026, 2, 6);
const leafGeo = (() => {
  const g = new THREE.CircleGeometry(0.03, 10).scale(0.5, 1, 1).rotateX(-Math.PI / 2),
    p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, Math.abs(p.getX(i)) * 0.35);
  g.computeVertexNormals();
  return g;
})();

/* ---------- skins ---------- */
const M = {
  idli: food('#d3c8b2', '#c2b69c', { env: 0.45, scale: 30, bump: 0.005, rough: 0.75, sheen: 0.7 }),
  vada: food('#c37a30', '#8a4717', {
    scale: 15,
    bump: 0.03,
    cut: 0.52,
    soft: 0.22,
    oil: 0.4,
    rough: 0.5,
  }),
  dosa: food('#e6ad52', '#b26a22', {
    scale: 9,
    bump: 0.014,
    cut: 0.56,
    soft: 0.2,
    oil: 0.35,
    rough: 0.5,
    stretch: [0.55, 1, 1],
    c: '#f0c878',
  }),
  poori: food('#e8b04a', '#c9822a', {
    scale: 10,
    bump: 0.008,
    cut: 0.6,
    soft: 0.25,
    oil: 0.5,
    rough: 0.42,
  }),
  samosa: food('#d9984a', '#b0702a', { scale: 13, bump: 0.014, cut: 0.55, soft: 0.2, oil: 0.25 }),
  masala: food('#e5b63c', '#c98c22', { scale: 22, bump: 0.02, rough: 0.6 }),
  coffee: food('#d0a677', '#b88250', { scale: 46, bump: 0.012, rough: 0.6, cut: 0.48 }),
  rice: finish(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.6 })),
  leaf: finish(
    new THREE.MeshStandardMaterial({ color: '#234d17', roughness: 0.5, side: THREE.DoubleSide }),
  ),
  cashew: food('#f0d9a8', '#d8b171', { scale: 20, bump: 0.2 }),
  seed: finish(new THREE.MeshStandardMaterial({ color: '#231a16', roughness: 0.5 })),
};
for (const k of ['dosa']) M[k].side = THREE.DoubleSide;

const made = new Map();
/** One material per colour set, shared by every dish that uses it. */
function skin(colours, o) {
  const key = colours.join() + JSON.stringify(o);
  if (!made.has(key)) made.set(key, food(colours[0], colours[1], { ...o, c: colours[2] }));
  return made.get(key);
}

/* ---------- helpers ---------- */
const o = new THREE.Object3D();
function many(geo, mat, n, place, colors) {
  const m = new THREE.InstancedMesh(geo, mat, n);
  const c = new THREE.Color();
  for (let i = 0; i < n; i++) {
    o.position.set(0, 0, 0);
    o.rotation.set(0, 0, 0);
    o.scale.setScalar(1);
    place(o, i);
    o.updateMatrix();
    m.setMatrixAt(i, o.matrix);
    if (colors)
      m.setColorAt(
        i,
        c.set(colors[Math.floor(rnd() * colors.length)]).multiplyScalar(rnd(0.88, 1.06)),
      );
  }
  m.castShadow = m.receiveShadow = true;
  return m;
}
const mesh = (geo, mat, x = 0, y = 0, z = 0) => {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = true;
  return m;
};
const group = (...kids) => {
  const g = new THREE.Group();
  g.add(...kids);
  return g;
};
const grid =
  (cols, rows, dx, dz, jitter = 0.02) =>
  (ob, i) => {
    const c = i % cols,
      r = Math.floor(i / cols) % rows,
      l = Math.floor(i / (cols * rows));
    ob.position.set(
      (c - (cols - 1) / 2) * dx + rnd(-jitter, jitter),
      l * 0.085 + (l ? 0.01 : 0),
      (r - (rows - 1) / 2) * dz + rnd(-jitter, jitter),
    );
    ob.rotation.set(rnd(-0.06, 0.06), rnd(0, 6), rnd(-0.06, 0.06));
  };

/** A heap of loose grains over a dome. */
function heap(n, w, d, h, colors) {
  const base = mesh(
    new THREE.SphereGeometry(1, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2).scale(
      w * 0.95,
      h * 0.93,
      d * 0.95,
    ),
    finish(new THREE.MeshStandardMaterial({ color: colors[0], roughness: 0.9 })),
  );
  const g = group(
    base,
    many(
      grainGeo,
      M.rice,
      n,
      (ob) => {
        const a = rnd(0, 6.283),
          r = Math.sqrt(rnd()) * 0.98;
        ob.position.set(
          Math.cos(a) * r * w,
          Math.sqrt(Math.max(0, 1 - r * r)) * h + rnd(-0.004, 0.012),
          Math.sin(a) * r * d,
        );
        ob.rotation.set(rnd(-0.6, 0.6) + Math.PI / 2, rnd(0, 6), rnd(0, 6));
        ob.scale.setScalar(rnd(0.85, 1.15));
      },
      colors,
    ),
  );
  return g;
}
const scatter = (geo, mat, n, r, y, s = 1) =>
  many(geo, mat, n, (ob) => {
    const a = rnd(0, 6.283),
      q = Math.sqrt(rnd()) * r;
    ob.position.set(Math.cos(a) * q, y, Math.sin(a) * q);
    ob.rotation.set(rnd(-0.3, 0.3), rnd(0, 6), rnd(-0.3, 0.3));
    ob.scale.setScalar(s * rnd(0.7, 1.2));
  });
const seedGeo = new THREE.SphereGeometry(0.006, 6, 5);
const cashewGeo = new THREE.TorusGeometry(0.024, 0.011, 8, 14, 3.4).rotateX(-1.4);

const potGeo = (r, h) =>
  lathe(
    [
      [0, 0],
      [r * 0.82, 0],
      [r * 0.97, h * 0.12],
      [r, h * 0.3],
      [r * 0.97, h * 0.9],
      [r * 1.07, h],
      [r * 1.08, h * 1.02],
      [r * 1.05, h * 1.03],
      [r * 0.95, h * 0.94],
      [r * 0.95, h * 0.1],
      [0, h * 0.06],
    ],
    56,
  );
export function roundRect(w, d, r) {
  const s = new THREE.Shape();
  s.moveTo(-w / 2 + r, -d / 2);
  s.lineTo(w / 2 - r, -d / 2);
  s.absarc(w / 2 - r, -d / 2 + r, r, -Math.PI / 2, 0);
  s.lineTo(w / 2, d / 2 - r);
  s.absarc(w / 2 - r, d / 2 - r, r, 0, Math.PI / 2);
  s.lineTo(-w / 2 + r, d / 2);
  s.absarc(-w / 2 + r, d / 2 - r, r, Math.PI / 2, Math.PI);
  s.lineTo(-w / 2, -d / 2 + r);
  s.absarc(-w / 2 + r, -d / 2 + r, r, Math.PI, Math.PI * 1.5);
  return s;
}
function pan(w = 1.16, d = 0.76, h = 0.13) {
  const wall = roundRect(w, d, 0.09);
  wall.holes.push(roundRect(w - 0.05, d - 0.05, 0.075));
  const rim = roundRect(w + 0.09, d + 0.09, 0.12);
  rim.holes.push(roundRect(w - 0.03, d - 0.03, 0.08));
  const bev = {
    bevelEnabled: true,
    bevelSize: 0.008,
    bevelThickness: 0.008,
    bevelSegments: 3,
    curveSegments: 14,
  };
  const flat = (s, depth) => new THREE.ExtrudeGeometry(s, { depth, ...bev }).rotateX(-Math.PI / 2);
  const g = mergeGeometries([
    flat(wall, h),
    flat(rim, 0.012).translate(0, h, 0),
    flat(roundRect(w - 0.03, d - 0.03, 0.08), 0.004),
  ]);
  return mesh(g, steel);
}
const tumblerGeo = lathe(
  [
    [0, 0.004],
    [0.052, 0.004],
    [0.056, 0.01],
    [0.066, 0.15],
    [0.078, 0.162],
    [0.079, 0.166],
    [0.074, 0.166],
    [0.062, 0.152],
    [0.052, 0.02],
    [0, 0.018],
  ],
  40,
);
const dabaraGeo = lathe(
  [
    [0, 0],
    [0.085, 0],
    [0.1, 0.012],
    [0.112, 0.05],
    [0.128, 0.056],
    [0.128, 0.06],
    [0.11, 0.056],
    [0.094, 0.014],
    [0, 0.01],
  ],
  44,
);
const frothGeo = new THREE.SphereGeometry(0.064, 28, 12, 0, 6.3, 0, 1.57).scale(1, 0.3, 1);
const coffee = () =>
  group(
    mesh(dabaraGeo, brass),
    mesh(tumblerGeo, brass, 0, 0.01, 0),
    mesh(frothGeo, M.coffee, 0, 0.152, 0),
  );

const dome = (r, squash) =>
  new THREE.SphereGeometry(r, 36, 14, 0, Math.PI * 2, 0, Math.PI / 2).scale(1.1, squash, 1);
const glassGeo = lathe(
  [
    [0, 0.004],
    [0.058, 0.004],
    [0.062, 0.012],
    [0.078, 0.24],
    [0.08, 0.246],
    [0.075, 0.246],
    [0.06, 0.02],
    [0, 0.016],
  ],
  40,
);
const chunkGeo = wobble(new THREE.IcosahedronGeometry(0.075, 4).translate(0, 0.07, 0), 0.07, 30);
const cubeGeo = new THREE.BoxGeometry(0.06, 0.045, 0.06, 2, 2, 2);
const panFloor = 0.02;

/** A pan of separate pieces: fullness = how many are drawn. */
function pieces(geo, mat, n, place, lift = 0) {
  const heap = many(geo, mat, n, place);
  heap.position.y = lift;
  const g = group(pan(), heap);
  g.userData.fill = (f) => (heap.count = Math.ceil(n * f));
  return g;
}
/** A pan or pot whose contents sink as it empties. */
function sinking(shell, contents, low) {
  const g = group(shell, contents);
  g.userData.fill = (f) => {
    contents.scale.y = 0.25 + 0.75 * f;
    contents.position.y = low * (1 - f);
    contents.visible = f > 0;
  };
  return g;
}
function spoonedPot(mat, garnish = true) {
  const liquid = group(mesh(new THREE.CylinderGeometry(0.41, 0.4, 0.02, 48), mat, 0, 0.285, 0));
  if (garnish)
    liquid.add(scatter(leafGeo, M.leaf, 10, 0.3, 0.3), scatter(seedGeo, M.seed, 34, 0.34, 0.297));
  const ladle = group(
    mesh(new THREE.SphereGeometry(0.1, 28, 14, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), polished),
    mesh(
      new THREE.CylinderGeometry(0.011, 0.014, 0.62, 10).translate(0, 0.31, 0),
      polished,
      0.09,
      0,
      0,
    ),
  );
  ladle.position.set(0.12, 0.34, -0.08);
  ladle.rotation.z = -0.5;
  const g = group(mesh(potGeo(0.44, 0.34), steel), liquid, ladle);
  g.userData.fill = (f) => {
    liquid.position.y = -0.17 * (1 - f);
    liquid.visible = f > 0;
  };
  return g;
}
const liquidSkin = (c) =>
  skin(c, { scale: 8, bump: 0.004, oil: 0.9, rough: 0.32, sheen: 0, env: 0.6 });
const drinkRow = (make) => {
  const cups = Array.from({ length: 8 }, (_, i) => {
    const c = make();
    c.position.set(((i % 4) - 1.5) * 0.28, 0.022, i < 4 ? -0.17 : 0.15);
    return c;
  });
  const board = mesh(
    new THREE.ExtrudeGeometry(roundRect(1.2, 0.76, 0.1), {
      depth: 0.012,
      bevelSize: 0.01,
      bevelThickness: 0.01,
    }).rotateX(-Math.PI / 2),
    polished,
  );
  const g = group(board, ...cups);
  g.userData.fill = (f) => cups.forEach((c, i) => (c.visible = i < Math.ceil(8 * f)));
  return g;
};
const drink = (c) => () =>
  group(
    mesh(glassGeo, polished),
    mesh(
      new THREE.CylinderGeometry(0.075, 0.07, 0.02, 36),
      skin(c, { scale: 30, bump: 0.004, rough: 0.4, env: 0.6 }),
      0,
      0.232,
      0,
    ),
  );

/* Each kind: pan(colours) on the counter, one(colours) a helping, body for physics, part of the tray. */
export const kinds = {
  idli: {
    to: 'main',
    body: { r: 0.142, h: 0.09 },
    one: () => mesh(idliGeo, M.idli),
    pan: () => pieces(idliGeo, M.idli, 24, grid(4, 3, 0.275, 0.235, 0.012), panFloor),
  },
  ring: {
    to: 'main',
    body: { r: 0.128, h: 0.1 },
    one: () => mesh(vadaGeo, M.vada),
    pan: () =>
      pieces(vadaGeo, M.vada, 30, (ob, i) => {
        grid(4, 3, 0.26, 0.22, 0.03)(ob, i);
        ob.rotation.x += rnd(-0.25, 0.25);
        ob.rotation.z += rnd(-0.25, 0.25);
      }),
  },
  roll: {
    to: 'main',
    body: { r: 0.11, h: 0.14, hx: 0.345 },
    one: () =>
      group(
        mesh(dosaGeo, M.dosa),
        mesh(new THREE.SphereGeometry(0.045, 16, 12).scale(1.4, 0.8, 1), M.masala, 0.31, 0.075, 0),
      ),
    pan: () => {
      const rolls = [0, 1, 2, 3].map((i) => {
        const d = mesh(
          dosaGeo,
          M.dosa,
          rnd(-0.05, 0.05),
          0.06 + (i === 3 ? 0.13 : 0),
          i === 3 ? -0.11 : -0.28 + i * 0.24,
        );
        d.rotation.y = rnd(-0.12, 0.12);
        return d;
      });
      const g = group(
        mesh(new THREE.CylinderGeometry(0.53, 0.56, 0.06, 64), iron, 0, 0.03, 0),
        ...rolls,
      );
      g.userData.fill = (f) => rolls.forEach((d, i) => (d.visible = i < Math.ceil(4 * f)));
      return g;
    },
  },
  bread: {
    to: 'main',
    body: { r: 0.165, h: 0.12 },
    one: () => mesh(pooriGeo, M.poori),
    pan: () =>
      pieces(
        pooriGeo,
        M.poori,
        17,
        (ob, i) => {
          grid(3, 2, 0.33, 0.3, 0.05)(ob, i);
          ob.position.y *= 1.1;
          ob.rotation.x += rnd(-0.5, 0.5);
          ob.rotation.z += rnd(-0.5, 0.5);
        },
        panFloor,
      ),
  },
  samosa: {
    to: 'side',
    body: { r: 0.11, h: 0.12 },
    one: () => mesh(samosaGeo, M.samosa),
    pan: () =>
      pieces(samosaGeo, M.samosa, 26, (ob, i) => {
        grid(5, 3, 0.2, 0.22, 0.02)(ob, i);
        ob.position.y *= 1.2;
      }),
  },
  balls: {
    to: 'bowl',
    body: { r: 0.075, h: 0.14 },
    one: (c) => mesh(chunkGeo, skin(c, { scale: 12, bump: 0.01, oil: 0.8, rough: 0.35, sheen: 0 })),
    pan: (c) =>
      pieces(
        chunkGeo,
        skin(c, { scale: 12, bump: 0.01, oil: 0.8, rough: 0.35, sheen: 0 }),
        42,
        (ob, i) => {
          grid(7, 4, 0.152, 0.16, 0.012)(ob, i);
          ob.position.y *= 1.4;
        },
      ),
  },
  mound: {
    to: 'side',
    body: { r: 0.13, h: 0.12 },
    one: (c) =>
      group(
        mesh(
          wobble(dome(0.135, 0.75), 0.05, 26),
          skin(c, { scale: 30, bump: 0.022, rough: 0.55, oil: 0.35, env: 0.5 }),
        ),
        scatter(seedGeo, M.seed, 8, 0.07, 0.098),
        scatter(leafGeo, M.leaf, 2, 0.05, 0.1),
      ),
    pan: (c) =>
      sinking(
        pan(),
        group(
          mesh(
            wobble(
              new THREE.SphereGeometry(1, 60, 26, 0, Math.PI * 2, 0, 1.6).scale(0.52, 0.19, 0.33),
              0.05,
              13,
            ),
            skin(c, { scale: 30, bump: 0.022, rough: 0.55, oil: 0.35, env: 0.5 }),
            0,
            0.03,
            0,
          ),
          onDome(seedGeo, M.seed, 60, 0.7, 0.193),
          onDome(leafGeo, M.leaf, 9, 0.5, 0.196),
          onDome(cashewGeo, M.cashew, 14, 0.62, 0.196),
        ),
        0.01,
      ),
  },
  rice: {
    to: 'main',
    body: { r: 0.2, h: 0.13 },
    one: (c) => heap(420, 0.2, 0.17, 0.12, c),
    pan: (c) =>
      sinking(
        pan(),
        group(heap(2400, 0.53, 0.34, 0.2, c), onDome(leafGeo, M.leaf, 8, 0.55, 0.2)),
        0.01,
      ),
  },
  pot: {
    to: 'bowl',
    wet: true,
    body: { r: 0.1, h: 0.03 },
    one: (c) =>
      group(mesh(dome(0.11, 0.26), liquidSkin(c)), scatter(leafGeo, M.leaf, 2, 0.05, 0.03)),
    pan: (c) => spoonedPot(liquidSkin(c)),
  },
  salad: {
    to: 'side',
    body: { r: 0.14, h: 0.09 },
    one: (c) => cubes(34, 0.13, 0.11, 0.07, c),
    pan: (c) => sinking(pan(), cubes(230, 0.5, 0.31, 0.15, c), 0.01),
  },
  cup: { to: 'cup', body: { r: 0.12, h: 0.18 }, one: coffee, pan: () => drinkRow(coffee) },
  glass: {
    to: 'cup',
    body: { r: 0.08, h: 0.25 },
    one: (c) => drink(c)(),
    pan: (c) => drinkRow(drink(c)),
  },
  covered: {
    to: 'side',
    body: { r: 0.12, h: 0.1 },
    one: () =>
      group(
        mesh(new THREE.CylinderGeometry(0.11, 0.1, 0.06, 36), steel, 0, 0.03, 0),
        mesh(dome(0.1, 0.4), polished, 0, 0.06, 0),
      ),
    pan: () => {
      const g = group(mesh(potGeo(0.42, 0.3), steel));
      g.userData.fill = () => {};
      g.userData.covered = true;
      return g;
    },
  },
};
function onDome(geo, mat, n, reach, h) {
  return many(geo, mat, n, (ob) => {
    const a = rnd(0, 6.283),
      r = rnd(0, reach);
    ob.position.set(
      Math.cos(a) * r * 0.52,
      0.03 + Math.sqrt(1 - r * r) * h,
      Math.sin(a) * r * 0.33,
    );
    ob.rotation.y = rnd(0, 6);
  });
}
function cubes(n, w, d, h, colours) {
  return many(
    cubeGeo,
    M.rice,
    n,
    (ob) => {
      const a = rnd(0, 6.283),
        r = Math.sqrt(rnd()),
        up = rnd(0, 1);
      ob.position.set(
        Math.cos(a) * r * w,
        up * h * Math.sqrt(1 - r * r * 0.95) + 0.02,
        Math.sin(a) * r * d,
      );
      ob.rotation.set(rnd(0, 3), rnd(0, 6), rnd(0, 3));
      ob.scale.set(rnd(0.5, 1.2), rnd(0.3, 0.8), rnd(0.5, 1.2));
    },
    colours,
  );
}

/** A steel lid with a knob: on when the dish can't be taken, lifted away when it can. */
export function lid() {
  const g = group(
    mesh(
      lathe(
        [
          [0.5, 0],
          [0.52, 0.006],
          [0.5, 0.02],
          [0.44, 0.09],
          [0.28, 0.17],
          [0.1, 0.21],
          [0, 0.215],
        ],
        56,
      ),
      polished,
    ),
    mesh(new THREE.SphereGeometry(0.045, 24, 16), brass, 0, 0.245, 0),
  );
  g.scale.set(1.16, 1, 0.82);
  return g;
}
export { mesh, group };
