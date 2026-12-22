/** Late-afternoon meadow. The horse stays at the origin; the ground scrolls beneath it, so there is no edge to reach. */
import * as THREE from 'three';

export const SUN = new THREE.Vector3(0.52, 0.5, 0.62).normalize();
const HORIZON = new THREE.Color('#dcd8c8'), ZENITH = new THREE.Color('#3f7fc0');

const NOISE2 = /* glsl */ `
float h2(vec2 p){ vec3 q = fract(vec3(p.xyx)*.1031); q += dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float n2(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y); }
vec3 turf(vec2 p){ float a=n2(p*.35), b=n2(p*1.7+9.), c=n2(p*.06+3.);
  vec3 g = mix(vec3(.085,.135,.030), vec3(.170,.205,.055), a*.6+b*.4);
  return mix(g, vec3(.235,.215,.085), smoothstep(.45,.9,c*.6+b*.4)*.6); }
`;

export class Meadow {
  readonly group = new THREE.Group();
  readonly sun = new THREE.DirectionalLight('#ffe7c4', 3.6);
  private u = { uOffset: { value: new THREE.Vector2() }, uTime: { value: 0 }, uWindy: { value: 0.3 } };
  private sky: THREE.Mesh;

  constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer, blades: number) {
    this.sky = this.makeSky();
    scene.fog = new THREE.Fog('#a9ad84', 20, 165);

    // image-based light from the same sky, with a green bounce from below
    const env = new THREE.Scene();
    env.add(this.makeSky(true));
    const pm = new THREE.PMREMGenerator(renderer);
    scene.environment = pm.fromScene(env, 0.02).texture;
    scene.environmentIntensity = 0.75;
    pm.dispose();

    this.sun.position.copy(SUN).multiplyScalar(8);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const c = this.sun.shadow.camera;
    c.left = -2.4; c.right = 2.4; c.top = 2.4; c.bottom = -2.2; c.near = 2; c.far = 14;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.012;
    this.sun.shadow.radius = 4;
    this.group.add(this.sun, this.sun.target);
    this.sun.target.position.set(0.1, 0.9, 0);

    this.group.add(this.sky, this.makeGround(), this.makeGrass(blades), ...this.makeHills());
    scene.add(this.group);
  }

  update(t: number, offset: THREE.Vector2, speed: number, centre: THREE.Vector3) {
    this.u.uTime.value = t;
    this.u.uOffset.value.copy(offset);
    this.u.uWindy.value = 0.3 + speed * 0.03;
    this.sky.position.copy(centre).setY(0);
  }

  private makeSky(env = false) {
    const m = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { sun: { value: SUN }, hz: { value: HORIZON }, zn: { value: ZENITH }, env: { value: env ? 1 : 0 } },
      vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: /* glsl */ `varying vec3 d; uniform vec3 sun, hz, zn; uniform float env; ${NOISE2}
        void main(){ vec3 v = normalize(d); float y = max(v.y,0.);
          vec3 c = mix(hz*1.05, zn*.85, 1.-exp(-y*3.6));
          float s = max(dot(v,sun),0.);
          c += vec3(1.,.72,.42)*(pow(s,6.)*.16 + pow(s,60.)*.35) ;
          vec2 q = v.xz/(y+.12)*1.3; float cl = n2(q*1.1)*.5+n2(q*2.3+4.)*.28+n2(q*5.1)*.15+n2(q*11.)*.07;
          c = mix(c, vec3(1.05,1.,.93), smoothstep(.54,.86,cl)*smoothstep(.03,.25,y)*.8);
          if(env>.5){ c += vec3(1.,.82,.6)*smoothstep(.985,.999,s)*9.; if(v.y<0.) c = mix(hz*.6, vec3(.13,.15,.06), smoothstep(0.,-.15,v.y)); }
          gl_FragColor = vec4(c,1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(env ? 50 : 400, 48, 32), m);
    mesh.renderOrder = -10;
    return mesh;
  }

  private makeGround() {
    const m = new THREE.MeshStandardMaterial({ roughness: 1, envMapIntensity: 0.7 });
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.u);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vG;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvG = vec2(position.x, -position.y);');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vG; uniform vec2 uOffset;' + NOISE2)
        .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
          vec2 w = vG + uOffset; float d = length(vG);
          float fine = n2(w*38.)*.5 + n2(w*90.)*.5;
          diffuseColor.rgb = turf(w) * mix(.45 + .7*fine, 1.0, smoothstep(6.,26.,d));`);
    };
    const g = new THREE.Mesh(new THREE.CircleGeometry(170, 64), m);
    g.rotation.x = -Math.PI / 2;
    g.receiveShadow = true;
    return g;
  }

  private makeGrass(count: number) {
    const SIZE = 22, SEG = 3;
    const g = new THREE.InstancedBufferGeometry();
    const p: number[] = [], ix: number[] = [];
    for (let i = 0; i <= SEG; i++) { const t = i / SEG, w = 1 - t * t * 0.95; p.push(-w, t, 0, w, t, 0); if (i < SEG) ix.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(p.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    g.setIndex(ix);
    const a = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) a.set([Math.random() * SIZE, Math.random() * SIZE, Math.random() * Math.PI * 2, Math.random()], i * 4);
    g.setAttribute('blade', new THREE.InstancedBufferAttribute(a, 4));
    g.instanceCount = count;
    const m = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.75, envMapIntensity: 0.6 });
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.u);
      s.vertexShader = s.vertexShader
        .replace('#include <common>', `#include <common>\nattribute vec4 blade; uniform vec2 uOffset; uniform float uTime, uWindy; varying vec3 vGr; varying float vT;${NOISE2}`)
        .replace('#include <begin_vertex>', /* glsl */ `
          vec2 q = mod(blade.xy - uOffset, ${SIZE.toFixed(1)}) - ${(SIZE / 2).toFixed(1)};
          vec2 wq = q + uOffset; float dist = length(q);
          float fade = 1. - smoothstep(${(SIZE * 0.33).toFixed(1)}, ${(SIZE * 0.49).toFixed(1)}, dist);
          float hgt = (.035 + .06*blade.w*blade.w + .045*n2(wq*1.3)) * fade;
          float cs = cos(blade.z), sn = sin(blade.z);
          float bend = (.35 + .5*fract(blade.w*7.)) + uWindy*.5*sin(uTime*2.2 + wq.x*.9 + wq.y*.6);
          vec3 transformed = vec3(position.x*.0035*(1.+dist*.12), position.y*hgt, position.y*position.y*hgt*bend);
          transformed = vec3(cs*transformed.x + sn*transformed.z + q.x, transformed.y, -sn*transformed.x + cs*transformed.z + q.y);
          vT = position.y; vGr = turf(wq)*(.75+.6*fract(blade.w*13.));
          if (blade.w > .994) vGr = mix(vGr, fract(blade.w*991.) > .4 ? vec3(.8,.78,.7) : vec3(.75,.55,.08), smoothstep(.6,.8,position.y));`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vGr; varying float vT;')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = vGr*mix(.5,1.5,vT);')
        .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);');
    };
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    return mesh;
  }

  /** two receding ridges and a hedge line, built as silhouettes */
  private makeHills() {
    const ring = (r: number, h: number, rough: number, seed: number, col: string, top: string) => {
      const N = 720, p: number[] = [], c: number[] = [], ix: number[] = [];
      const lo = new THREE.Color(col), hi = new THREE.Color(top);
      for (let i = 0; i <= N; i++) {
        const a = (i / N) * Math.PI * 2;
        let y = 0;
        for (const [f, k] of [[2, 1], [5, 0.5], [11, 0.25]]) y += Math.sin(a * f + seed * f) * k;
        for (const [f, k] of [[60, 1], [137, 0.7], [291, 0.5]]) y += rough * k * Math.abs(Math.sin(a * f + seed));
        const H = Math.max(0.12, 0.55 + y * 0.26) * h;
        p.push(Math.cos(a) * r, -1, Math.sin(a) * r, Math.cos(a) * r, H, Math.sin(a) * r);
        c.push(lo.r, lo.g, lo.b, hi.r, hi.g, hi.b);
        if (i < N) ix.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
      g.setIndex(ix);
      return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: false }));
    };
    return [
      ring(300, 34, 0.02, 1.3, '#b9bfae', '#a3b0b4'),
      ring(220, 17, 0.06, 4.1, '#a9b08f', '#8b9a84'),
      ring(160, 6.5, 0.7, 2.2, '#9da379', '#5f6f47'),
    ];
  }
}
