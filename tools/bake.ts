/** Turns the sculpt into a skinned mesh: polygonise → project → weights → ambient occlusion → hair. */
import { writeFileSync } from 'node:fs';
import { horseField } from '../src/horse/anatomy';
import { LOCK_POINTS, POS_SCALE, pack } from '../src/horse/format';
import { BONES, BONE_INDEX, TAIL, headPoint, neckPoint } from '../src/horse/rig';
import type { V3 } from '../src/horse/sdf';

const field = horseField;
const t0 = Date.now();
const log = (m: string) => console.log(`${((Date.now() - t0) / 1000).toFixed(1)}s  ${m}`);
const COARSE = Number(process.env.COARSE ?? 1);

// ── grid: finer around the head and feet ──
const axis = (from: number, to: number, step: (v: number) => number) => {
  const out = [from];
  while (out[out.length - 1] < to) out.push(out[out.length - 1] + step(out[out.length - 1]) * COARSE);
  return out;
};
const ramp = (v: number, a: number, b: number, x: number, y: number) => x + (y - x) * Math.min(1, Math.max(0, (v - a) / (b - a)));
const X = axis(-1.02, 1.56, (v) => ramp(v, 0.95, 1.06, 0.0085, 0.0042));
const Y = axis(0.06, 2.12, (v) => (v < 0.6 ? ramp(v, 0.3, 0.45, 0.006, 0.0085) : ramp(v, 1.38, 1.46, 0.0085, 0.0045)));
const Zp = axis(0, 0.36, (v) => ramp(v, 0.12, 0.17, 0.0045, 0.0075));
const nz = Zp.length;
const Z = [...Zp.slice(1).reverse().map((v) => -v), ...Zp];
const [NX, NY, NZ] = [X.length, Y.length, Z.length];
const at = (i: number, j: number, k: number) => (i * NY + j) * NZ + k;
const D = new Float32Array(NX * NY * NZ);
const B = 8;
for (let i0 = 0; i0 < NX; i0 += B) for (let j0 = 0; j0 < NY; j0 += B) for (let k0 = 0; k0 < nz; k0 += B) {
  const i1 = Math.min(NX, i0 + B) - 1, j1 = Math.min(NY, j0 + B) - 1, k1 = Math.min(nz, k0 + B) - 1;
  const cx = (X[i0] + X[i1]) / 2, cy = (Y[j0] + Y[j1]) / 2, cz = (Zp[k0] + Zp[k1]) / 2;
  const rad = Math.hypot(X[i1] - cx, Y[j1] - cy, Zp[k1] - cz);
  const dc = field.dist(cx, cy, cz);
  const near = Math.abs(dc) < rad * 2.2 + 0.03;
  const local = near ? field.cull(cx, cy, cz, rad) : field;
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) for (let k = k0; k <= k1; k++) {
    const d = near ? local.dist(X[i], Y[j], Zp[k]) : dc;
    D[at(i, j, nz - 1 + k)] = d;
    D[at(i, j, nz - 1 - k)] = d;
  }
}
log(`field sampled on ${NX}×${NY}×${NZ}`);

// Where a grid face touches the surface only at diagonal corners the mesh could pinch: close those sub-cell gaps.
for (let pass = 0, fixed = 1; fixed && pass < 12; pass++) {
  fixed = 0;
  const dirs = [NY * NZ, NZ, 1];
  const fills: number[] = [];
  for (let i = 0; i < NX - 1; i++) for (let j = 0; j < NY - 1; j++) for (let k = 0; k < NZ - 1; k++) {
    const o = at(i, j, k);
    if (Math.abs(D[o]) > 0.03) continue;
    for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) {
      const a = o, b = o + dirs[p], c = o + dirs[q], e = b + dirs[q];
      const [sa, sb, sc, se] = [D[a] < 0, D[b] < 0, D[c] < 0, D[e] < 0];
      if (sa !== se || sb !== sc || sa === sb) continue;
      fills.push(...(sa ? [b, c] : [a, e]));
    }
  }
  for (const f of fills) if (D[f] >= 0) { D[f] = -1e-5; fixed++; }
}

// ── surface nets ──
const vid = new Int32Array(NX * NY * NZ).fill(-1);
const pos: number[] = [];
for (let i = 0; i < NX - 1; i++) for (let j = 0; j < NY - 1; j++) for (let k = 0; k < NZ - 1; k++) {
  if (Math.abs(D[at(i, j, k)]) > 0.03) continue; // no surface within a cell diagonal
  let mask = 0;
  for (let c = 0; c < 8; c++) if (D[at(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))] < 0) mask |= 1 << c;
  if (mask === 0 || mask === 255) continue;
  let sx = 0, sy = 0, sz = 0, n = 0;
  for (let c = 0; c < 8; c++) for (const b of [1, 2, 4]) {
    if (c & b) continue;
    const e = c | b;
    if (((mask >> c) & 1) === ((mask >> e) & 1)) continue;
    const P = (q: number): V3 => [X[i + (q & 1)], Y[j + ((q >> 1) & 1)], Z[k + (q >> 2)]];
    const dv = (q: number) => D[at(i + (q & 1), j + ((q >> 1) & 1), k + (q >> 2))];
    const t = dv(c) / (dv(c) - dv(e));
    const p = P(c), q = P(e);
    sx += p[0] + (q[0] - p[0]) * t; sy += p[1] + (q[1] - p[1]) * t; sz += p[2] + (q[2] - p[2]) * t; n++;
  }
  vid[at(i, j, k)] = pos.length / 3;
  pos.push(sx / n, sy / n, sz / n);
}
const idx: number[] = [];
const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
  if (flip) idx.push(a, c, b, a, d, c); else idx.push(a, b, c, a, c, d);
};
for (let i = 1; i < NX - 1; i++) for (let j = 1; j < NY - 1; j++) for (let k = 1; k < NZ - 1; k++) {
  const d0 = D[at(i, j, k)];
  if (Math.abs(d0) > 0.03) continue;
  const s = d0 < 0;
  const v = (a: number, b: number, c: number) => vid[at(i - a, j - b, k - c)];
  if (s !== D[at(i + 1, j, k)] < 0) quad(v(0, 1, 1), v(0, 0, 1), v(0, 0, 0), v(0, 1, 0), !s);
  if (s !== D[at(i, j + 1, k)] < 0) quad(v(1, 0, 1), v(1, 0, 0), v(0, 0, 0), v(0, 0, 1), !s);
  if (s !== D[at(i, j, k + 1)] < 0) quad(v(1, 1, 0), v(0, 1, 0), v(0, 0, 0), v(1, 0, 0), !s);
}
const V = pos.length / 3;
log(`${V} vertices, ${idx.length / 3} triangles`);

// ── adjacency, relax, project onto the exact surface ──
const nb: number[][] = Array.from({ length: V }, () => []);
const edges = new Set<number>();
for (let t = 0; t < idx.length; t += 3) for (let e = 0; e < 3; e++) {
  const a = idx[t + e], b = idx[t + ((e + 1) % 3)];
  const key = Math.min(a, b) * V + Math.max(a, b);
  if (!edges.has(key)) { edges.add(key); nb[a].push(b); nb[b].push(a); }
}
const project = (p: V3, target = 0, steps = 3): V3 => {
  for (let s = 0; s < steps; s++) {
    const field = horseField.near(...p);
    const d = field.dist(...p) - target;
    const g = field.grad(...p, 0.001);
    const l2 = Math.max(0.2, g[0] ** 2 + g[1] ** 2 + g[2] ** 2);
    const m = Math.max(-0.004, Math.min(0.004, d)) / l2;
    p = [p[0] - g[0] * m, p[1] - g[1] * m, p[2] - g[2] * m];
  }
  return p;
};
for (let pass = 0; pass < 3; pass++) {
  const src = pos.slice();
  for (let v = 0; v < V; v++) {
    let x = 0, y = 0, z = 0;
    for (const n of nb[v]) { x += src[n * 3]; y += src[n * 3 + 1]; z += src[n * 3 + 2]; }
    const k = nb[v].length, w = 0.45;
    const p = project([
      src[v * 3] * (1 - w) + (x / k) * w, src[v * 3 + 1] * (1 - w) + (y / k) * w, src[v * 3 + 2] * (1 - w) + (z / k) * w,
    ], 0, pass === 2 ? 3 : 1);
    pos[v * 3] = p[0]; pos[v * 3 + 1] = p[1]; pos[v * 3 + 2] = p[2];
  }
}
// orientation check + topology
let vol = 0;
for (let t = 0; t < idx.length; t += 3) {
  const [a, b, c] = [idx[t] * 3, idx[t + 1] * 3, idx[t + 2] * 3];
  vol += (pos[a] * (pos[b + 1] * pos[c + 2] - pos[b + 2] * pos[c + 1]) - pos[a + 1] * (pos[b] * pos[c + 2] - pos[b + 2] * pos[c]) + pos[a + 2] * (pos[b] * pos[c + 1] - pos[b + 1] * pos[c])) / 6;
}
if (vol < 0) { for (let t = 0; t < idx.length; t += 3) [idx[t + 1], idx[t + 2]] = [idx[t + 2], idx[t + 1]]; vol = -vol; }
log(`volume ${(vol * 1000).toFixed(0)} L, Euler characteristic ${V - edges.size + idx.length / 3}`);

const chi = V - edges.size + idx.length / 3;
if (chi !== 2) {
  // report where the handle sits: Euler characteristic of the mesh clipped by a sweeping plane
  for (const [nm, a] of [['x', 0], ['y', 1]] as const) {
    let prev = 0;
    for (let c = a ? 0 : -1; c < 2.2; c += 0.02) {
      const inn = (v: number) => pos[v * 3 + a] < c;
      let e = 0, vv = 0, ff = 0;
      for (let v = 0; v < V; v++) if (inn(v)) { vv++; for (const n of nb[v]) if (n > v && inn(n)) e++; }
      for (let t = 0; t < idx.length; t += 3) if (inn(idx[t]) && inn(idx[t + 1]) && inn(idx[t + 2])) ff++;
      const q = vv - e + ff;
      if (q !== prev) console.log(`   χ(${nm}<${c.toFixed(2)}) = ${q}`);
      prev = q;
    }
  }
}
// ── normals and ambient occlusion ──
const nrm = new Float32Array(V * 3);
const ao = new Uint8Array(V);
for (let v = 0; v < V; v++) {
  const p: V3 = [pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]];
  const field = horseField.near(...p);
  const g = field.grad(...p, p[0] > 1 ? 0.0015 : 0.0025);
  const l = Math.hypot(...g) || 1;
  const n = g.map((c) => c / l) as V3;
  nrm.set(n, v * 3);
  let occ = 0;
  for (const [h, w] of [[0.012, 0.7], [0.03, 0.8], [0.07, 0.7], [0.15, 0.55]]) {
    const d = (h > 0.05 ? horseField : field).dist(p[0] + n[0] * h, p[1] + n[1] * h, p[2] + n[2] * h);
    occ += Math.max(0, 1 - Math.max(0, d) / h) * w * 0.5;
  }
  ao[v] = Math.round(255 * Math.max(0.12, Math.min(1, 1 - occ)));
}
log('normals and occlusion');

// ── skin weights: nearest anatomical part, then heat-diffused along the surface ──
const NB = BONES.length;
let W = new Float32Array(V * NB);
let W2 = new Float32Array(V * NB);
const rounds = new Uint8Array(V);
for (let v = 0; v < V; v++) {
  const [x, y, z] = [pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]];
  let name = field.near(x, y, z).bone(x, y, z);
  if (z < 0 && name.endsWith('R')) name = name.slice(0, -1) + 'L';
  W[v * NB + BONE_INDEX[name]] = 1;
  // supple trunk and neck blend widely, limb joints stay crisp
  const limb = Math.min(1, Math.max(0, (0.98 - y) / 0.22));
  rounds[v] = Math.round(190 * (1 - limb) + 9 * limb);
  if (x < -0.84 && y > 0.9) rounds[v] = 25;
}
// flat adjacency keeps the 190 smoothing rounds quick
const start = new Uint32Array(V + 1);
for (let v = 0; v < V; v++) start[v + 1] = start[v] + nb[v].length;
const flat = Uint32Array.from(nb.flat());
// which bones have reached each vertex so far (two 32-bit masks); everything else is still zero
const mask = [new Uint32Array(V), new Uint32Array(V)];
for (let v = 0; v < V; v++) for (let b = 0; b < NB; b++) if (W[v * NB + b] > 0) mask[b >> 5][v] |= 1 << (b & 31);
for (let it = 0; it < 190; it++) {
  const N = W2;
  N.set(W);
  for (let v = 0; v < V; v++) {
    if (rounds[v] <= it) continue;
    const o = v * NB, s0 = start[v], s1 = start[v + 1], f = 0.7 / (s1 - s0);
    for (let h = 0; h < 2; h++) {
      let m = mask[h][v];
      for (let q = s0; q < s1; q++) m |= mask[h][flat[q]];
      mask[h][v] = m;
      while (m !== 0) {
        const bit = 31 - Math.clz32(m), b = h * 32 + bit;
        m = (m & ~(1 << bit)) >>> 0;
        let s = 0;
        for (let q = s0; q < s1; q++) s += W[flat[q] * NB + b];
        N[o + b] = W[o + b] * 0.3 + s * f;
      }
    }
  }
  W2 = W;
  W = N;
}
// the shoulder blade slides beneath the skin: let the upper shoulder's skin stay partly with the ribcage
for (let v = 0; v < V; v++) {
  const t = Math.min(1, Math.max(0, (pos[v * 3 + 1] - 0.98) / 0.24));
  const keep = 1 - 0.5 * t * t * (3 - 2 * t);
  for (const S of ['shoulderR', 'shoulderL']) {
    const o = v * NB + BONE_INDEX[S], w = W[o];
    W[o] = w * keep;
    W[v * NB + BONE_INDEX.chest] += w * (1 - keep);
  }
}
const pick = (o: number): [number[], number[]] => {
  const order = Array.from({ length: NB }, (_, b) => b).sort((a, b) => W[o + b] - W[o + a]).slice(0, 4);
  const w = order.map((b) => W[o + b]);
  const sum = w.reduce((a, b) => a + b, 0);
  const q = w.map((c) => Math.round((c / sum) * 255));
  q[0] += 255 - q.reduce((a, b) => a + b, 0);
  return [order, q];
};
const skinI = new Uint8Array(V * 4), skinW = new Uint8Array(V * 4);
for (let v = 0; v < V; v++) { const [i, w] = pick(v * NB); skinI.set(i, v * 4); skinW.set(w, v * 4); }
log('skin weights');

// ── hair ──
let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const rr = (a: number, b: number) => a + (b - a) * rnd();
const norm = (v: V3): V3 => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const cell = new Map<string, number[]>();
const key = (x: number, y: number, z: number) => `${Math.floor(x / 0.03)},${Math.floor(y / 0.03)},${Math.floor(z / 0.03)}`;
for (let v = 0; v < V; v++) { const k = key(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]); (cell.get(k) ?? cell.set(k, []).get(k)!).push(v); }
const nearest = (p: V3) => {
  let best = 1e9, bi = 0;
  for (let r = 1; r < 5 && best > 1e8; r++)
    for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) for (let c = -r; c <= r; c++)
      for (const v of cell.get(key(p[0] + a * 0.03, p[1] + b * 0.03, p[2] + c * 0.03)) ?? []) {
        const d = (pos[v * 3] - p[0]) ** 2 + (pos[v * 3 + 1] - p[1]) ** 2 + (pos[v * 3 + 2] - p[2]) ** 2;
        if (d < best) { best = d; bi = v; }
      }
  return bi;
};
const hp: number[] = [], hn: number[] = [], hi: number[] = [], hw: number[] = [], hm: number[] = [];
const emit = (pts: V3[], nor: V3[], skin: (p: V3, i: number) => [number[], number[]], width: number, tone: number, kind: number) => {
  pts.forEach((p, i) => {
    hp.push(...p); hn.push(...nor[i]);
    const [a, b] = skin(p, i);
    hi.push(...a); hw.push(...b);
  });
  hm.push(Math.round(width * 1e4), Math.round(tone * 255), kind, Math.floor(rnd() * 255));
};
const M = LOCK_POINTS;
/** let a lock fall under gravity while sliding over the skin */
const drape = (p0: V3, dir: V3, len: number, off: number, stiff: number, pull: (p: V3, t: number) => V3) => {
  const pts: V3[] = [], nor: V3[] = [];
  const sub = 5, step = len / ((M - 1) * sub);
  let p = p0, v = norm(dir);
  for (let i = 0; i <= (M - 1) * sub; i++) {
    const t = i / ((M - 1) * sub);
    if (i % sub === 0) { pts.push([...p]); nor.push(norm(field.near(...p).grad(...p))); }
    const g = pull(p, t);
    v = norm([v[0] * stiff + g[0] * (1 - stiff), v[1] * stiff + g[1] * (1 - stiff), v[2] * stiff + g[2] * (1 - stiff)]);
    p = [p[0] + v[0] * step, p[1] + v[1] * step, p[2] + v[2] * step];
    const lift = off * Math.min(1, t * 8);
    const d = field.near(...p).dist(...p);
    if (d < lift) {
      const n = norm(field.near(...p).grad(...p));
      p = [p[0] + n[0] * (lift - d), p[1] + n[1] * (lift - d), p[2] + n[2] * (lift - d)];
      const dn = v[0] * n[0] + v[1] * n[1] + v[2] * n[2];
      if (dn < 0) v = norm([v[0] - n[0] * dn, v[1] - n[1] * dn, v[2] - n[2] * dn]);
    }
  }
  return { pts, nor };
};
const crestTop = (s: number): V3 => {
  let u = 0.4;
  for (let i = 0; i < 60; i++) { const p = neckPoint(s, u, 0); const d = field.dist(...p); if (d < 0.0005) break; u -= Math.max(0.0008, d * 0.6); }
  return neckPoint(s, u, 0);
};
const surfSkin = (p: V3): [number[], number[]] => pick(nearest(p) * NB);
// mane
const clumps = 46;
for (let c = 0; c < clumps; c++) {
  const s0 = 0.09 + (0.75 * (c + 0.5)) / clumps;
  const f = (s0 - 0.09) / 0.75;
  const len = (0.2 + 0.19 * Math.sin(Math.PI * Math.min(1, f * 0.8 + 0.18))) * rr(0.92, 1.08);
  const drift = rr(-0.16, 0.1);
  for (let h = 0; h < 40; h++) {
    const ds = rr(-1, 1) * 0.013;
    const root = crestTop(s0 + ds);
    const z = rr(-0.013, 0.012);
    const p0 = project([root[0], root[1] - 0.004, z], -0.004, 5);
    const layer = rr(0.003, 0.016);
    const target = root[0] - ds * 0.4;
    const { pts, nor } = drape(p0, [rr(-0.15, 0.05), 0.9, 0.55 + z * 20], len * rr(0.66, 1.06), layer, 0.8, (p, t) => [
      drift + (target + drift * t * len - p[0]) * 3 * t, -1, 0.05,
    ]);
    emit(pts, nor, surfSkin, rr(0.0045, 0.0085), rnd(), 0);
  }
}
// forelock
const HEADBONE: [number[], number[]] = [[BONE_INDEX.head, 0, 0, 0], [255, 0, 0, 0]];
for (let h = 0; h < 230; h++) {
  const z = rr(-0.026, 0.026);
  const p0 = project(headPoint(rr(0.0, 0.05), 0.095, z), -0.004, 6);
  const { pts, nor } = drape(p0, [0.75, 0.35, z * 6], rr(0.17, 0.27), rr(0.003, 0.013), 0.82, (p, t) => [0.45, -1, (z * 0.5 * (1 - t) - p[2]) * 5 + z * 3]);
  emit(pts, nor, () => HEADBONE, rr(0.004, 0.007), rnd(), 1);
}
// tail
const T = [...TAIL, [-0.935, 0.34, 0] as V3];
const tailAt = (t: number): V3 => {
  const f = Math.min(T.length - 1.0001, Math.max(0, t * (T.length - 1)));
  const i = Math.floor(f), g = f - i;
  const P = (q: number) => T[Math.min(T.length - 1, Math.max(0, q))];
  return [0, 1, 2].map((a) => {
    const [p0, p1, p2, p3] = [P(i - 1)[a], P(i)[a], P(i + 1)[a], P(i + 2)[a]];
    return 0.5 * (2 * p1 + (p2 - p0) * g + (2 * p0 - 5 * p1 + 4 * p2 - p3) * g * g + (3 * p1 - p0 - 3 * p2 + p3) * g ** 3);
  }) as V3;
};
for (let h = 0; h < 1300; h++) {
  const a0 = Math.pow(rnd(), 1.5) * 0.35, a1 = rr(0.74, 1.0) - (0.36 - a0) * 0.15;
  const th = rr(0, Math.PI * 2), rad = Math.sqrt(rnd());
  const wob = rr(-0.5, 0.5), wave = rr(0, 6.28);
  const pts: V3[] = [], nor: V3[] = [];
  for (let i = 0; i < M; i++) {
    const q = i / (M - 1), t = a0 + (a1 - a0) * q;
    const c = tailAt(t), e = tailAt(t + 0.01);
    const tan = norm([e[0] - c[0], e[1] - c[1], 0]);
    const nn: V3 = [tan[1], -tan[0], 0]; // points backwards, away from the legs
    const env = 0.024 + 0.05 * Math.sin(Math.PI * Math.min(1, Math.max(0, (t - 0.12) / 1.05))) ** 0.8;
    const R = (i === 0 ? 0.028 : Math.max(t < 0.3 ? 0.034 + 0.01 * rad : 0, env * (0.35 + 0.65 * rad)));
    const ang = th + wob * q + 0.12 * Math.sin(wave + q * 7);
    // on the dock itself hair grows from the sides and top only
    const ox = Math.cos(ang) * R * (t < 0.28 ? 1 : 0.85), oz = Math.sin(ang) * R;
    pts.push([c[0] + nn[0] * -ox, c[1] + nn[1] * -ox, oz]);
    nor.push(norm([nn[0] * -Math.cos(ang), nn[1] * -Math.cos(ang), Math.sin(ang)]));
  }
  const skin = (_: V3, i: number): [number[], number[]] => {
    const f = Math.min(7, Math.max(0, (a0 + ((a1 - a0) * i) / (M - 1)) * (T.length - 1) - 0.5));
    const b = Math.min(6, Math.floor(f)), g = Math.round((f - b) * 255);
    return [[BONE_INDEX[`tail${b}`], BONE_INDEX[`tail${b + 1}`], 0, 0], [255 - g, g, 0, 0]];
  };
  emit(pts, nor, skin, rr(0.005, 0.0095), rnd(), 2);
}
log(`${hm.length / 4} locks of hair`);

const q16 = (a: ArrayLike<number>) => Int16Array.from(a, (v) => Math.round(v * POS_SCALE));
const q8 = (a: ArrayLike<number>) => Int8Array.from(a, (v) => Math.round(v * 127));
const nrm4 = Int16Array.from(nrm, (v) => Math.round(v * 32767));
const out = pack({
  pos: q16(pos), nrm: nrm4, ao, skinI, skinW, idx: Uint32Array.from(idx),
  hairP: q16(hp), hairN: q8(hn), hairI: Uint8Array.from(hi), hairW: Uint8Array.from(hw), hairM: Uint8Array.from(hm),
});
writeFileSync(new URL('../public/horse.bin', import.meta.url), out);
log(`wrote public/horse.bin (${(out.length / 1e6).toFixed(1)} MB)`);
