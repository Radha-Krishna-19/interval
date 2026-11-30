// The room: two-tone oil paint, red oxide floor, steel counter, shelves, clock, tube lights.
import * as THREE from 'three';
import { DISHES, mesh, rnd, roundRect } from './food.js';
import { brass, counterSteel, finish, painted, polished, steel } from './materials.js';

export const STEP = 1.5;
export const LAST = (DISHES.length - 1) * STEP;
export const WINDOW_X = LAST + 3.4;
const LEFT = -6, RIGHT = WINDOW_X + 6, LEN = RIGHT - LEFT, MID = (LEFT + RIGHT) / 2;

/** The light of the room, baked once into what the steel reflects. */
export function roomLight(renderer) {
  const s = new THREE.Scene();
  const box = (w, h, d, x, y, z, color, power = 1) => {
    const m = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, d),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide }),
    );
    m.position.set(x, y, z);
    s.add(m);
  };
  box(20, 10, 20, 0, 3, 0, '#8f9190', 0.5);
  box(16, 0.1, 14, 0, 7.6, 2, '#eef4f4', 1.5); // whitewashed ceiling
  box(20, 3, 0.1, 0, -0.4, -9.8, '#1d6066', 0.8);
  box(20, 5, 0.1, 0, 3.6, -9.8, '#efe2bf', 0.8);
  box(20, 0.1, 20, 0, -1.9, 0, '#8d8478', 0.8);
  for (let i = -2; i <= 2; i++) box(0.34, 0.1, 8, i * 3.4, 7.2, 1.5, '#f4fbff', 13);
  box(0.1, 4.5, 4, -9.7, 3, 3, '#ffd9a0', 9); // the evening window
  box(0.1, 4.5, 3, 9.7, 3, 5, '#cfe6ff', 4);
  box(16, 6, 0.1, 0, 3, 9.7, '#f7e4c4', 1.7);
  const gen = new THREE.PMREMGenerator(renderer);
  const env = gen.fromScene(s, 0.02).texture;
  gen.dispose();
  return env;
}

function wall() {
  const tex = painted(2048, 1024, (g, w, h) => {
    g.fillStyle = '#eadfbe';
    g.fillRect(0, 0, w, h);
    const line = h * 0.6;
    g.fillStyle = '#22686c';
    g.fillRect(0, line, w, h);
    g.fillStyle = '#5b2017';
    g.fillRect(0, line - 12, w, 13);
    for (let i = 0; i < 2600; i++) { // roller marks and age
      const y = Math.random() * h;
      g.fillStyle = `rgba(${Math.random() > 0.5 ? '255,250,230' : '40,30,10'},${Math.random() * 0.028})`;
      g.fillRect(Math.random() * w, y, 2 + Math.random() * 5, 30 + Math.random() * 160);
    }
    const grad = g.createLinearGradient(0, h * 0.7, 0, h);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(0,10,10,.35)');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
  });
  tex.wrapS = THREE.RepeatWrapping;
  tex.repeat.x = LEN / 7;
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(LEN, 4.4),
    new THREE.MeshPhysicalMaterial({ map: tex, roughness: 0.55, clearcoat: 0.18, clearcoatRoughness: 0.4, envMapIntensity: 0.5 }),
  );
  m.position.set(MID, 1.1, -1.75);
  m.receiveShadow = true;
  return m;
}

/** Letters painted straight on the wall. */
function lettering(text, x, y, w, color = '#5b2017') {
  const tex = painted(2048, 420, (g, W, H) => {
    g.font = `${H * 0.72}px Yatra`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const fit = Math.min(1, (W * 0.96) / g.measureText(text).width);
    g.translate(W / 2, H / 2);
    g.scale(fit, fit);
    g.fillStyle = '#00000026';
    g.fillText(text, 9, 10);
    g.fillStyle = color;
    g.fillText(text, 0, 0);
  });
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(w, (w * 420) / 2048),
    new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.6, envMapIntensity: 0.5 }),
  );
  m.position.set(x, y, -1.74);
  return m;
}

export function enamel(title, price, note) {
  const tex = painted(768, 320, (g, w, h) => {
    g.fillStyle = '#f7efdd';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#164b50';
    g.fillRect(14, 14, w - 28, h - 28);
    g.strokeStyle = '#f7efdd';
    g.lineWidth = 3;
    g.strokeRect(28, 28, w - 56, h - 56);
    g.fillStyle = '#fdf6e6';
    let size = 112;
    do g.font = `${(size -= 4)}px Yatra`;
    while (g.measureText(title).width > w - 110);
    g.fillText(title, 52, 148);
    g.font = '54px Yatra';
    g.fillStyle = '#e9c77c';
    g.fillText(note, 54, 248);
    g.font = '96px Yatra';
    g.textAlign = 'right';
    g.fillText(price ? `${price}/-` : 'free', w - 52, 258);
  });
  const face = new THREE.MeshPhysicalMaterial({ map: tex, roughness: 0.28, clearcoat: 0.5, envMapIntensity: 0.6 });
  const m = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.258, 0.012), [steel, steel, steel, steel, face, steel]);
  m.castShadow = true;
  return m;
}

const turned = (pts, n = 40) => new THREE.LatheGeometry(pts.map(([a, b]) => new THREE.Vector2(a, b)), n);
const tinGeo = (r, h) =>
  turned([[0, 0], [r, 0], [r, h * 0.03], [r * 0.985, h * 0.05], [r * 0.985, h * 0.8], [r * 1.03, h * 0.81], [r * 1.03, h * 0.96], [r * 0.9, h], [r * 0.2, h * 1.01], [r * 0.12, h * 1.08], [0, h * 1.09]]);
const plateGeo = turned([[0, 0], [0.2, 0], [0.24, 0.02], [0.26, 0.022], [0.26, 0.026], [0.235, 0.026], [0.2, 0.008], [0, 0.008]]);

function clock() {
  const g = new THREE.Group();
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const face = new THREE.Mesh(new THREE.CircleGeometry(0.3, 48), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.4 }));
  face.position.z = 0.03;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.31, 0.03, 14, 60), brass);
  rim.position.z = 0.03;
  g.add(face, rim);
  g.tick = () => {
    const x = c.getContext('2d'), now = new Date();
    x.setTransform(1, 0, 0, 1, 256, 256);
    x.fillStyle = '#f8f0dc';
    x.beginPath();
    x.arc(0, 0, 256, 0, 7);
    x.fill();
    const m = now.getMinutes() + now.getSeconds() / 60;
    x.fillStyle = '#7c2d20';
    x.font = '50px Yatra';
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    for (let i = 1; i <= 12; i++) x.fillText(i, Math.sin((i * Math.PI) / 6) * 200, -Math.cos((i * Math.PI) / 6) * 200);
    const hand = (a, l, w, col) => {
      x.save();
      x.rotate(a);
      x.strokeStyle = col;
      x.lineWidth = w;
      x.lineCap = 'round';
      x.beginPath();
      x.moveTo(0, 26);
      x.lineTo(0, -l);
      x.stroke();
      x.restore();
    };
    hand(((now.getHours() % 12) + m / 60) * (Math.PI / 6), 116, 17, '#1b2726');
    hand((m * Math.PI) / 30, 180, 11, '#1b2726');
    hand((now.getSeconds() * Math.PI) / 30, 190, 4, '#a2321f');
    tex.needsUpdate = true;
  };
  return g;
}

export function buildHall(scene) {
  scene.add(wall());
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(LEN, 9),
    new THREE.MeshPhysicalMaterial({ color: '#7c2d20', roughness: 0.42, clearcoat: 0.6, clearcoatRoughness: 0.3, envMapIntensity: 0.6 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(MID, -1.1, 2);
  floor.receiveShadow = true;
  scene.add(floor);

  // counter: a steel slab with a rolled edge, tiled front
  const slab = mesh(new THREE.BoxGeometry(LEN, 0.07, 1.15), counterSteel, MID, -0.035, -0.05);
  const edge = mesh(new THREE.CylinderGeometry(0.035, 0.035, LEN, 20).rotateZ(Math.PI / 2), counterSteel, MID, -0.035, 0.525);
  const splash = mesh(new THREE.BoxGeometry(LEN, 0.2, 0.02), counterSteel, MID, 0.1, -0.63);
  scene.add(slab, edge, splash);
  const tile = painted(512, 512, (g, w, h) => {
    g.fillStyle = '#b9b29c';
    g.fillRect(0, 0, w, h);
    for (let y = 0; y < 4; y++)
      for (let x = 0; x < 4; x++) {
        g.fillStyle = `hsl(44 34% ${86 + Math.random() * 6}%)`;
        g.fillRect(x * 128 + 3, y * 128 + 3, 122, 122);
      }
  });
  tile.wrapS = tile.wrapT = THREE.RepeatWrapping;
  tile.repeat.set(LEN / 0.8, 1.25);
  const front = new THREE.Mesh(
    new THREE.PlaneGeometry(LEN, 1),
    new THREE.MeshPhysicalMaterial({ map: tile, roughness: 0.25, clearcoat: 0.4, envMapIntensity: 0.5 }),
  );
  front.position.set(MID, -0.57, 0.5);
  front.receiveShadow = true;
  scene.add(front);

  const rail = new THREE.MeshPhysicalMaterial({ color: '#eef1f2', metalness: 1, roughness: 0.25 });
  // the tray rail: three steel pipes along the whole counter
  for (const z of [0.72, 1.06, 1.4])
    scene.add(mesh(new THREE.CylinderGeometry(0.028, 0.028, LEN, 16).rotateZ(Math.PI / 2), rail, MID, -0.18, z));
  for (let x = LEFT; x < RIGHT; x += 1.5) scene.add(mesh(new THREE.BoxGeometry(0.03, 0.03, 1.0), rail, x + 0.75, -0.215, 1.0));

  // shelf with the mess's own steel
  scene.add(mesh(new THREE.BoxGeometry(LEN, 0.03, 0.42), steel, MID, 0.98, -1.5));
  let x = LEFT + 0.4;
  while (x < WINDOW_X - 1.3) {
    const kind = rnd();
    if (kind < 0.35) {
      const r = rnd(0.15, 0.22);
      scene.add(mesh(tinGeo(r, rnd(0.34, 0.5)), steel, x, 0.995, -1.5));
      x += r * 2 + 0.07;
    } else if (kind < 0.6) {
      const n = 5 + Math.floor(rnd(0, 7));
      for (let i = 0; i < n; i++) scene.add(mesh(plateGeo, polished, x + 0.1 + rnd(-0.006, 0.006), 0.995 + i * 0.024, -1.48));
      x += 0.62;
    } else if (kind < 0.75) {
      scene.add(mesh(tinGeo(0.11, 0.24), brass, x, 0.995, -1.48));
      x += 0.3;
    } else x += rnd(0.5, 1.6);
  }

  scene.add(lettering('Sopanam Mess', 0, 0.42, 1.8, '#f4e6c3'));
  scene.add(lettering('Please wash your own plate', 7.0, 0.44, 2.0, '#f4e6c3'));
  scene.add(lettering('No second helpings before 1.30', 12.4, 0.44, 2.1, '#f4e6c3'));
  scene.add(lettering('Tokens', WINDOW_X, 1.4, 1.0));
  const c = clock();
  c.position.set(2.6, 1.62, -1.72);
  scene.add(c);

  // tube lights you can see
  for (let i = LEFT + 1; i < RIGHT; i += 4.5) {
    const tube = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.03, 1.5, 4, 10).rotateZ(Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: new THREE.Color('#eef8ff').multiplyScalar(3) }),
    );
    tube.position.set(i, 2.55, -1.62);
    scene.add(tube);
  }

  const spots = DISHES.map((d, i) => {
    const g = d.pan();
    g.position.set(i * STEP, 0.004, -0.06);
    scene.add(g);
    const sign = enamel(d.name, d.price, d.note);
    sign.position.set(i * STEP, 0.118, 0.46);
    sign.rotation.x = -0.42;
    scene.add(sign);
    return { dish: d, group: g, x: i * STEP };
  });

  // token window: a brass plate with a slot
  const plate = new THREE.Mesh(
    new THREE.ExtrudeGeometry(roundRect(1.7, 0.8, 0.08), { depth: 0.04, bevelSize: 0.015, bevelThickness: 0.015 }),
    new THREE.MeshPhysicalMaterial({ color: '#f0bd5a', metalness: 1, roughness: 0.5, envMapIntensity: 1.5 }),
  );
  plate.position.set(WINDOW_X, 0.5, -0.58);
  plate.castShadow = true;
  const hole = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.09, 0.02), finish(new THREE.MeshBasicMaterial({ color: '#0b0806' })));
  hole.position.set(WINDOW_X, 0.5, -0.515);
  scene.add(plate, hole);

  return { spots, clock: c, slot: new THREE.Vector3(WINDOW_X, 0.5, -0.53) };
}
