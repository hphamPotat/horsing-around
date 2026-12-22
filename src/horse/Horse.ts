/** Assembles skin, hooves, ears, eyes and hair on one skeleton. */
import * as THREE from 'three';
import { coatUniforms, makeCoatMaterial, makeHairMaterial, makeHoofMaterial } from './coat';
import { LOCK_POINTS, POS_SCALE, unpack } from './format';
import { BONES, BONE_INDEX, EYE, FORE, HEAD, HIND, HOOF_Z, headPoint } from './rig';

export class Horse {
  readonly group = new THREE.Group();
  readonly bones: Record<string, THREE.Bone> = {};
  readonly rest: Record<string, THREE.Vector3> = {};
  readonly skeleton: THREE.Skeleton;
  private lids: THREE.Object3D[] = [];
  private bind = new THREE.Matrix4();

  constructor(data: ArrayBuffer) {
    const list = BONES.map((d) => {
      const b = new THREE.Bone();
      b.name = d.name;
      const at = new THREE.Vector3(...d.pos);
      const par = d.parent ? BONES[BONE_INDEX[d.parent]] : null;
      b.position.copy(at);
      if (par) { b.position.sub(new THREE.Vector3(...par.pos)); this.bones[par.name].add(b); }
      this.bones[d.name] = b;
      this.rest[d.name] = b.position.clone();
      return b;
    });
    this.group.add(this.bones.root);
    this.group.updateMatrixWorld(true);
    this.skeleton = new THREE.Skeleton(list);

    const m = unpack(data);
    const coat = makeCoatMaterial(), hoof = makeHoofMaterial(), hair = makeHairMaterial();

    const pos = Float32Array.from(m.pos, (v) => v / POS_SCALE);
    const skin = new THREE.BufferGeometry();
    skin.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    skin.setAttribute('normal', new THREE.BufferAttribute(m.nrm as Int16Array, 3, true));
    skin.setAttribute('ao', new THREE.BufferAttribute(m.ao as Uint8Array, 1, true));
    skin.setAttribute('inner', new THREE.BufferAttribute(new Uint8Array(pos.length / 3), 1, true));
    skin.setAttribute('skinIndex', new THREE.BufferAttribute(m.skinI as Uint8Array, 4));
    skin.setAttribute('skinWeight', new THREE.BufferAttribute(m.skinW as Uint8Array, 4, true));
    skin.setIndex(new THREE.BufferAttribute(m.idx as Uint32Array, 1));
    this.addSkinned(skin, coat);

    for (const sg of [1, -1]) {
      const S = sg > 0 ? 'R' : 'L';
      this.addSkinned(earGeometry(sg, BONE_INDEX['ear' + S], BONE_INDEX.head), coat);
      this.addSkinned(hoofGeometry(FORE.coffin, FORE.toe, FORE.heel, HOOF_Z.fore * sg, 0.062, BONE_INDEX['hoofF' + S]), hoof);
      this.addSkinned(hoofGeometry(HIND.coffin, HIND.toe, HIND.heel, HOOF_Z.hind * sg, 0.057, BONE_INDEX['hoofH' + S]), hoof);
      this.addEye(sg, coat);
    }
    this.addSkinned(hairGeometry(m), hair);
  }

  private addSkinned(g: THREE.BufferGeometry, mat: THREE.Material) {
    const mesh = new THREE.SkinnedMesh(g, mat);
    mesh.bind(this.skeleton, this.bind);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    this.group.add(mesh);
  }

  private addEye(sg: number, coat: THREE.Material) {
    const at = new THREE.Vector3(...headPoint(EYE.s, EYE.u, EYE.z * sg)).sub(new THREE.Vector3(...BONES[BONE_INDEX.head].pos));
    const holder = new THREE.Group();
    holder.position.copy(at);
    // local frame: x along the face towards the muzzle, y towards the forehead, z outwards
    holder.rotation.z = Math.atan2(HEAD.d[1], HEAD.d[0]);
    this.bones.head.add(holder);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(EYE.r, 40, 28), eyeMaterial(sg));
    holder.add(ball);
    // upper lid: a shell that rotates over the ball when blinking
    const r = EYE.r * 1.075;
    const lid = new THREE.SphereGeometry(r, 32, 14, 0, Math.PI * 2, 0, Math.PI / 2);
    const n = lid.attributes.position.count;
    const one = (v: number) => new THREE.BufferAttribute(new Float32Array(n).fill(v), 1);
    lid.setAttribute('ao', one(0.75));
    lid.setAttribute('inner', one(0));
    const lm = (coat as THREE.MeshPhysicalMaterial).clone();
    lm.side = THREE.DoubleSide;
    lm.color.set('#ffffff');
    lm.onBeforeCompile = (s) => {
      s.uniforms.uMuzzle = coatUniforms.uMuzzle;
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uMuzzle;')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = uMuzzle*.5;');
    };
    lm.customProgramCacheKey = () => 'lid';
    const lidMesh = new THREE.Mesh(lid, lm);
    lidMesh.userData.side = sg;
    holder.add(lidMesh);
    this.lids.push(lidMesh);
    this.setBlink(0);
  }

  /** 0 = open, 1 = closed */
  setBlink(k: number) {
    for (const l of this.lids) l.rotation.x = l.userData.side * (-0.42 + 1.55 * k);
  }
}

function eyeMaterial(sg: number) {
  const m = new THREE.MeshPhysicalMaterial({ roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 0.6 });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = normalize(position);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vP;')
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
        vec2 q = vP.xy; float side = vP.z*${sg.toFixed(1)};
        float r = length(q);
        float a = atan(q.y,q.x);
        float fib = .5+.5*sin(a*46.+sin(a*17.)*2.);
        vec3 iris = mix(vec3(.030,.012,.005), vec3(.04,.016,.007), smoothstep(.75,.3,r)*(.6+.4*fib));
        // the horse's pupil is a horizontal oval; undo the tilt of the head so it stays level
        vec2 l = mat2(.77,.64,-.64,.77)*q;
        float pupil = smoothstep(1.06,.94, length(l/vec2(.44,.24)));
        vec3 col = mix(iris, vec3(.003,.003,.006), pupil);
        col = mix(col, vec3(.02,.012,.01), smoothstep(.72,.82,r));
        col = mix(col, vec3(.12,.09,.075), smoothstep(.93,1.,r)*step(0.,side));
        diffuseColor.rgb = col;`);
  };
  m.customProgramCacheKey = () => 'eye' + sg;
  return m;
}

/** leaf-shaped, forward-cupped ear with real thickness */
function earGeometry(sg: number, bone: number, head: number) {
  const NV = 26, NU = 30, H = 0.172;
  const base = new THREE.Vector3(...headPoint(0.03, 0.066, 0.046 * sg));
  const up = new THREE.Vector3(-0.02, 1, 0.2 * sg).normalize();
  const front = new THREE.Vector3(1, 0.0, 0.42 * sg).addScaledVector(up, 0).normalize();
  front.addScaledVector(up, -front.dot(up)).normalize();
  const lat = new THREE.Vector3().crossVectors(front, up); // to the horse's right
  const pos: number[] = [], inner: number[] = [], ao: number[] = [], si: number[] = [], sw: number[] = [], idx: number[] = [];
  const prof = (v: number) => 0.0285 * Math.pow(Math.max(0, 1 - v), 0.62) * (0.8 + 1.15 * v * (1 - 0.35 * v)) ;
  for (let j = 0; j <= NV; j++) {
    const v = j / NV;
    const r = Math.max(0.0008, prof(v));
    const open = 0.35 + 1.15 * Math.min(1, v / 0.4) - 0.5 * v; // half-angle of the opening
    const cx = 0.012 * Math.sin(v * Math.PI) - 0.006 * v + 0.016 * v * v * v; // slight S-curve, tip pricks forward
    const cz = -0.014 * v * v * sg;
    const th = Math.min(0.0032, r * 0.35);
    for (let i = 0; i < NU; i++) {
      const half = NU / 2;
      const out = i < half;
      const t = out ? i / (half - 1) : 1 - (i - half) / (half - 1);
      const a = open + (Math.PI * 2 - open * 2) * t; // measured from the front opening
      const R = out ? r : r - th;
      const c = new THREE.Vector3().copy(base).addScaledVector(up, v * H - 0.012)
        .addScaledVector(front, Math.cos(a) * R * 0.82 + cx).addScaledVector(lat, Math.sin(a) * R + cz);
      pos.push(c.x, c.y, c.z);
      inner.push(out ? 0 : 1);
      ao.push(out ? 1 : 0.35 + 0.5 * v);
      const w = Math.min(1, Math.max(0, (v - 0.02) / 0.12));
      si.push(bone, head, 0, 0); sw.push(w, 1 - w, 0, 0);
      if (j < NV) {
        const n = (i + 1) % NU, A = j * NU + i, B = j * NU + n, C = A + NU, D = B + NU;
        idx.push(A, C, B, B, C, D);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('inner', new THREE.Float32BufferAttribute(inner, 1));
  g.setAttribute('ao', new THREE.Float32BufferAttribute(ao, 1));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** hoof capsule: sloping wall, rounded toe, open heels, bevelled ground edge */
function hoofGeometry(cof: readonly [number, number], toe: readonly [number, number], heel: readonly [number, number], z: number, hw: number, bone: number) {
  const N = 48;
  const pos: number[] = [], idx: number[] = [];
  const len = toe[0] - heel[0];
  // plan outline, unit length: round toe, narrowing heels with a shallow notch for the frog
  const outline = (a: number): [number, number] => {
    const x = Math.cos(a), y = Math.sin(a);
    const back = Math.max(0, -x);
    const notch = Math.pow(back, 10) * 0.16;
    return [x * (1 - notch), y * (1 - 0.1 * back * back)];
  };
  const rings: [y: number, k: number, grow: number][] = [[0.0, 0, 0.95], [0.004, 0, 1], [0.03, 0.27, 1], [0.06, 0.55, 1], [0.088, 0.82, 1], [0.1, 0.94, 1.0], [0.107, 1.0, 0.94], [0.108, 1.0, 0.7]];
  for (const [y, k, gr] of rings) {
    // sole ellipse → coronet ellipse
    const cx0 = heel[0] + len * 0.5, cx1 = cof[0] - 0.004;
    const cx = cx0 + (cx1 - cx0) * k, rx = (len * 0.5 * (1 - k) + 0.05 * k) * gr, rz = (hw * (1 - k) + 0.047 * k) * gr;
    for (let i = 0; i < N; i++) {
      const [ox, oz] = outline((i / N) * Math.PI * 2);
      const tilt = k * 0.012 * ox; // coronet is higher at the toe
      pos.push(cx + ox * rx, y + tilt, z + oz * rz);
    }
  }
  for (let j = 0; j < rings.length - 1; j++) for (let i = 0; i < N; i++) {
    const a = j * N + i, b = j * N + ((i + 1) % N);
    idx.push(a, a + N, b, b, a + N, b + N);
  }
  const cap = (row: number, y: number, x: number, flip: boolean) => {
    const c = pos.length / 3;
    pos.push(x, y, z);
    for (let i = 0; i < N; i++) { const a = row * N + i, b = row * N + ((i + 1) % N); if (flip) idx.push(c, b, a); else idx.push(c, a, b); }
  };
  cap(0, 0.004, heel[0] + len * 0.5, false);
  cap(rings.length - 1, 0.108, cof[0], true);
  const n = pos.length / 3;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(Array.from({ length: n }, () => [bone, 0, 0, 0]).flat(), 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [1, 0, 0, 0]).flat(), 4));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** expand baked guide curves into tapered, slightly convex ribbons */
function hairGeometry(m: ReturnType<typeof unpack>) {
  const M = LOCK_POINTS, L = m.hairM.length / 4, across = 3;
  const V = L * M * across;
  const pos = new Float32Array(V * 3), nor = new Float32Array(V * 3), lock = new Float32Array(V * 4);
  const si = new Uint8Array(V * 4), sw = new Uint8Array(V * 4);
  const idx = new Uint32Array(L * (M - 1) * (across - 1) * 6);
  const P = (l: number, i: number, o: THREE.Vector3) => { const k = (l * M + Math.min(M - 1, Math.max(0, i))) * 3; return o.set(m.hairP[k], m.hairP[k + 1], m.hairP[k + 2]).divideScalar(POS_SCALE); };
  const a = new THREE.Vector3(), b = new THREE.Vector3(), t = new THREE.Vector3(), n = new THREE.Vector3(), s = new THREE.Vector3(), p = new THREE.Vector3();
  let v = 0, q = 0;
  for (let l = 0; l < L; l++) {
    const width = m.hairM[l * 4] / 1e4, tone = m.hairM[l * 4 + 1] / 255, seed = m.hairM[l * 4 + 3] / 255;
    const twist = (seed - 0.5) * 1.3;
    for (let i = 0; i < M; i++) {
      const f = i / (M - 1);
      t.subVectors(P(l, i + 1, b), P(l, i - 1, a)).normalize();
      const k = (l * M + i) * 3;
      n.set(m.hairN[k], m.hairN[k + 1], m.hairN[k + 2]).normalize();
      s.crossVectors(t, n).normalize();
      n.crossVectors(s, t).normalize();
      s.applyAxisAngle(t, twist * (0.4 + f)); n.applyAxisAngle(t, twist * (0.4 + f));
      const w = width * (0.75 + 0.6 * Math.sin(Math.PI * Math.min(1, f * 1.1))) * (1 - 0.72 * f * f * f);
      P(l, i, p);
      for (let c = 0; c < across; c++) {
        const x = c - 1, o = v * 3;
        pos[o] = p.x + s.x * x * w + n.x * (1 - x * x) * w * 0.25;
        pos[o + 1] = p.y + s.y * x * w + n.y * (1 - x * x) * w * 0.25;
        pos[o + 2] = p.z + s.z * x * w + n.z * (1 - x * x) * w * 0.25;
        nor[o] = n.x + s.x * x * 0.7; nor[o + 1] = n.y + s.y * x * 0.7; nor[o + 2] = n.z + s.z * x * 0.7;
        lock.set([x, f, tone, seed], v * 4);
        for (let e = 0; e < 4; e++) { si[v * 4 + e] = m.hairI[(l * M + i) * 4 + e]; sw[v * 4 + e] = m.hairW[(l * M + i) * 4 + e]; }
        if (i < M - 1 && c < across - 1) { idx.set([v, v + across, v + 1, v + 1, v + across, v + across + 1], q); q += 6; }
        v++;
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('lock', new THREE.BufferAttribute(lock, 4));
  g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4, true));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}
