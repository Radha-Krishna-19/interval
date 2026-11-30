// The bell rings: a corridor at running speed that becomes a tunnel of light.
import * as THREE from 'three';
import { painted } from './materials.js';

export function buildRush() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#fff3d6');
  scene.fog = new THREE.Fog('#fff0cf', 18, 92);
  const LEN = 130;
  const side = painted(2048, 1024, (g, w, h) => {
    g.fillStyle = '#eadfbe';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#22686c';
    g.fillRect(0, h * 0.58, w, h);
    g.fillStyle = '#5b2017';
    g.fillRect(0, h * 0.57, w, 14);
    const door = (x, text) => {
      g.fillStyle = '#3b2415';
      g.fillRect(x, h * 0.2, 250, h * 0.8);
      g.fillStyle = '#6e4526';
      g.fillRect(x + 14, h * 0.22, 222, h * 0.78);
      g.fillStyle = '#573419';
      g.fillRect(x + 40, h * 0.5, 170, h * 0.4);
      g.fillStyle = '#b9d3d2';
      g.fillRect(x + 40, h * 0.27, 170, h * 0.17);
      g.fillStyle = '#14484d';
      g.fillRect(x + 30, h * 0.075, 190, 92);
      g.fillStyle = '#fdf6e6';
      g.font = '62px Yatra';
      g.textAlign = 'center';
      g.fillText(text, x + 125, h * 0.075 + 68);
    };
    door(160, 'C 204');
    door(1000, 'Lab 3');
    door(1600, 'C 206');
    g.fillStyle = '#8c5a2c'; // the notice board
    g.fillRect(560, h * 0.25, 330, 250);
    for (let i = 0; i < 9; i++) {
      g.fillStyle = ['#fff', '#f9e79f', '#f5b7b1', '#d6eaf8'][i % 4];
      g.fillRect(580 + (i % 3) * 102, h * 0.27 + Math.floor(i / 3) * 76, 86, 64);
    }
  });
  side.wrapS = THREE.RepeatWrapping;
  side.repeat.x = LEN / 11;
  const plane = (w, h, mat, set) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    set(m);
    scene.add(m);
  };
  const mid = -LEN / 2 + 6;
  plane(LEN, 4.6, new THREE.MeshBasicMaterial({ map: side }), (m) => { m.rotation.y = Math.PI / 2; m.position.set(-2.6, 2.3, mid); });
  plane(LEN, 4.6, new THREE.MeshBasicMaterial({ map: side }), (m) => { m.rotation.y = -Math.PI / 2; m.position.set(2.6, 2.3, mid); });
  plane(5.2, LEN, new THREE.MeshBasicMaterial({ color: '#6b2a1e' }), (m) => { m.rotation.x = -Math.PI / 2; m.position.set(0, 0, mid); });
  plane(5.2, LEN, new THREE.MeshBasicMaterial({ color: '#cfc6a8' }), (m) => { m.rotation.x = Math.PI / 2; m.position.set(0, 4.6, mid); });

  const tubes = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.16, 0.06, 1),
    new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffffff').multiplyScalar(4), fog: false }),
    60,
  );
  const shine = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(0.5, 1).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: '#ffd9b0', transparent: true, opacity: 0.16, fog: false }),
    60,
  );
  tubes.frustumCulled = shine.frustumCulled = false;
  scene.add(tubes, shine);

  const cam = new THREE.PerspectiveCamera(60, 1, 0.1, 200);
  const o = new THREE.Object3D();
  return {
    scene,
    cam,
    /** t from 0 (standing in class) to 1 (through the mess doors) */
    update(t, aspect) {
      const run = t * t * t;
      const bob = (1 - run) * 0.05;
      cam.aspect = aspect;
      cam.fov = THREE.MathUtils.lerp(aspect < 1 ? 74 : 58, 122, run);
      cam.position.set(Math.sin(t * 17) * bob, 1.7 + Math.abs(Math.sin(t * 17)) * bob, 2 - run * 108 - t * 2);
      cam.rotation.z = Math.sin(t * 9) * 0.02 + run * 0.22;
      cam.updateProjectionMatrix();
      for (let i = 0; i < 60; i++) {
        o.position.set(i % 2 ? 0.9 : -0.9, 4.5, 2 - Math.floor(i / 2) * 4.2);
        o.scale.set(1, 1, 1.5 + run * 9); // the faster you run, the longer the light
        o.updateMatrix();
        tubes.setMatrixAt(i, o.matrix);
        o.position.y = 0.01;
        o.updateMatrix();
        shine.setMatrixAt(i, o.matrix);
      }
      tubes.instanceMatrix.needsUpdate = shine.instanceMatrix.needsUpdate = true;
      return run;
    },
  };
}
