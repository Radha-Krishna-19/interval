// The last step of every frame: focus, tone, soft corners and a little grain.
import * as THREE from 'three';

const FRAG = `
uniform sampler2D tScene; uniform float uSoft, uTime; uniform vec2 uRes;
varying vec2 vUv;
float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
void main() {
  vec3 c = texture2D(tScene, vUv).rgb;
  if (uSoft > 0.01) c = mix(c, textureLod(tScene, vUv, 4.5).rgb * .8, uSoft);
  vec2 q = vUv - .5; c *= 1.0 - dot(q, q) * .42;
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.rgb += (h(vUv * uRes + fract(uTime)) - .5) * .016;
}`;

export class Lens {
  constructor(renderer) {
    this.r = renderer;
    this.target = new THREE.WebGLRenderTarget(4, 4, {
      type: THREE.HalfFloatType,
      samples: 4,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
    });
    this.u = {
      tScene: { value: this.target.texture },
      uSoft: { value: 0 },
      uTime: { value: 0 },
      uRes: { value: new THREE.Vector2() },
    };
    this.scene = new THREE.Scene();
    const sheet = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        uniforms: this.u,
        depthTest: false,
        depthWrite: false,
        fragmentShader: FRAG,
        vertexShader:
          'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
      }),
    );
    sheet.frustumCulled = false;
    this.scene.add(sheet);
    this.cam = new THREE.Camera();
  }
  size(w, h, dpr) {
    this.target.setSize(Math.round(w * dpr), Math.round(h * dpr));
    this.u.uRes.value.set(w, h);
  }
  draw(scene, cam) {
    this.r.setRenderTarget(this.target);
    this.r.render(scene, cam);
    this.r.setRenderTarget(null);
    this.r.render(this.scene, this.cam);
  }
  dispose() {
    this.target.dispose();
  }
}
