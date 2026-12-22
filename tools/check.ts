/** Numerical proof that the horse is sound: closed symmetric mesh, sane weights, hooves that neither sink nor slide. */
import { readFileSync } from 'node:fs';
import { POS_SCALE, unpack } from '../src/horse/format';
import { GAITS, LEGS, hoofPoints, legPose, stats, type LegPose } from '../src/horse/gait';
import { BONES } from '../src/horse/rig';

let bad = 0;
const ok = (name: string, pass: boolean, info = '') => { console.log(`${pass ? '  ok  ' : ' FAIL '} ${name} ${info}`); if (!pass) bad++; };

const only = process.argv[2]; // 'mesh', 'gait' or nothing for both
if (only !== 'gait') {
const file = readFileSync(new URL('../public/horse.bin', import.meta.url));
const m = unpack(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer);
const V = m.pos.length / 3, P = (v: number, a: number) => m.pos[v * 3 + a] / POS_SCALE;
{
  const edge = new Map<number, number>();
  const parent = Int32Array.from({ length: V }, (_, i) => i);
  const find = (a: number): number => { while (parent[a] !== a) a = parent[a] = parent[parent[a]]; return a; };
  for (let t = 0; t < m.idx.length; t += 3) for (let e = 0; e < 3; e++) {
    const a = m.idx[t + e], b = m.idx[t + ((e + 1) % 3)];
    const k = Math.min(a, b) * V + Math.max(a, b);
    edge.set(k, (edge.get(k) ?? 0) + (a < b ? 1 : 1001));
    parent[find(a)] = find(b);
  }
  let open = 0;
  for (const [k, c] of edge) if (c !== 1002) { open++; const v = k % V; if (open < 14) console.log(`       bad edge near ${[0, 1, 2].map((a) => P(v, a).toFixed(3))}`); }
  let comps = 0;
  for (let v = 0; v < V; v++) if (find(v) === v) comps++;
  ok('skin is closed and consistently oriented', open === 0, `(${open} bad edges of ${edge.size})`);
  ok('skin is one piece', comps === 1, `(${comps})`);
  ok('skin has no holes or handles', V - edge.size + m.idx.length / 3 === 2, `(χ = ${V - edge.size + m.idx.length / 3})`);
}
{
  const lo = [9, 9, 9], hi = [-9, -9, -9];
  for (let v = 0; v < V; v++) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], P(v, a)); hi[a] = Math.max(hi[a], P(v, a)); }
  ok('left and right match', Math.abs(lo[2] + hi[2]) < 0.002, `(z ${lo[2].toFixed(3)} … ${hi[2].toFixed(3)})`);
  let withers = 0;
  for (let v = 0; v < V; v++) if (Math.abs(P(v, 0) - 0.42) < 0.02) withers = Math.max(withers, P(v, 1));
  ok('withers height 1.55–1.65 m', withers > 1.55 && withers < 1.65, `(${withers.toFixed(3)})`);
}
{
  let sum = 0, cross = 0;
  for (let v = 0; v < V; v++) {
    let s = 0;
    for (let q = 0; q < 4; q++) {
      s += m.skinW[v * 4 + q];
      const n = BONES[m.skinI[v * 4 + q]].name;
      if (m.skinW[v * 4 + q] > 3 && P(v, 1) < 0.8 && ((n.endsWith('L') && P(v, 2) > 0) || (n.endsWith('R') && P(v, 2) < 0))) cross++;
    }
    if (s !== 255) sum++;
  }
  ok('weights normalised', sum === 0);
  ok('no leg is pulled by the opposite leg', cross === 0, `(${cross})`);
}
}
if (only !== 'mesh') for (const g of Object.values(GAITS)) {
  stats.miss = 0;
  let where = '', jw = '', sink = 9, slide = 0, jump = 0, clear = { fore: 0, hind: 0 };
  let sag = 0;
  const range: number[][] = [];
  for (const id of LEGS) {
    const fore = id[1] === 'F', duty = fore ? g.duty.fore : g.duty.hind, side = fore ? 'fore' : 'hind';
    let prev: LegPose | null = null, px: number | null = null, top = 0;
    const N = 480;
    for (let i = 0; i <= N; i++) {
      const ph = i / N, pose = legPose(g, id, ph), h = hoofPoints(id, g.body(ph), pose);
      
      top = Math.max(top, Math.min(h.toe[1], h.heel[1]));
      const u = (((ph - g.phase[id]) % 1) + 1) % 1;
      const l = Math.min(h.toe[1], h.heel[1]);
      if (l < sink) { sink = l; where = `${id} u=${u.toFixed(3)}`; }
      if (u < duty) sag = Math.max(sag, pose[3]);
      if (u < duty - 0.003 && u > 0.003) {
        if (px !== null) slide = Math.max(slide, Math.abs(h.toe[0] - px + (g.speed * g.period) / N));
        px = h.toe[0];
      } else px = null;
      if (prev) for (let q = 0; q < 5; q++) if (Math.abs(pose[q] - prev[q]) > jump) { jump = Math.abs(pose[q] - prev[q]); jw = `${id} seg ${q} u=${u.toFixed(3)}`; }
      prev = pose;
      const rel = fore ? [pose[0], pose[1] - pose[0], pose[2] - pose[1], pose[3] - pose[2], pose[4] - pose[3]]
        : [pose[0], pose[1] - pose[0], pose[2] - pose[1], pose[3] - pose[2], pose[4] - pose[3]];
      rel.forEach((r, q) => { const k = (fore ? 0 : 5) + q; range[k] ??= [9, -9]; range[k][0] = Math.min(range[k][0], r); range[k][1] = Math.max(range[k][1], r); });
    }
    clear[side] = Math.max(clear[side], top);
  }
  console.log(`\n${g.name}`);
  ok('hooves never sink into the ground', sink > -0.012, `(lowest ${(sink * 1000).toFixed(1)} mm, ${where})`);
  ok('planted hooves do not slide', slide < 0.0015, `(${(slide * 1000).toFixed(2)} mm/sample)`);
  ok('legs always reach', stats.miss < 0.004, `(${(stats.miss * 1000).toFixed(1)} mm short)`);
  ok('fetlocks do not collapse', sag < 0.62, `(pastern drops ${(sag * 57.3).toFixed(0)}°)`);
  ok('no popping', jump < 0.14, `(max ${(jump * 57.3).toFixed(1)}° between 1/480 strides, ${jw})`);
  console.log(`       hoof lift fore ${(clear.fore * 100).toFixed(0)} cm, hind ${(clear.hind * 100).toFixed(0)} cm`);
  console.log('       joints °  ' + range.map((r, i) => `${['shoulder', 'elbow', 'carpus', 'fetlockF', 'hoofF', 'hip', 'stifle', 'hock', 'fetlockH', 'hoofH'][i]} ${(r[0] * 57.3).toFixed(0)}…${(r[1] * 57.3).toFixed(0)}`).join(', '));
}
console.log(bad ? `\n${bad} check(s) failed` : '\nAll checks passed');
process.exit(bad ? 1 : 0);
