/**
 * Leg kinematics. While a hoof is on the ground the limb is solved backwards from the planted hoof, so feet
 * never slide and limb lengths never change; in the air, joint angles flow from lift-off to landing.
 * Angles are radians about the lateral axis; positive swings a hanging limb forward.
 */
import { FORE, HIND } from './rig';

export type P2 = [number, number];
export type LegId = 'LH' | 'LF' | 'RH' | 'RF';
export const LEGS: LegId[] = ['LH', 'LF', 'RH', 'RF'];

export interface Body { y: number; x: number; pitch: number; chest: number; pelvis: number }
/** absolute segment angles relative to the rest pose, proximal → distal */
export type LegPose = [top: number, mid: number, cannon: number, pastern: number, hoof: number];

export interface Gait {
  name: string;
  speed: number;
  period: number;
  duty: { fore: number; hind: number };
  phase: Record<LegId, number>;
  /** where the middle of the stance sits relative to the resting hoof */
  bias: { fore: number; hind: number };
  shoulder: number;
  carpus: number;
  hock: number;
  fetlock: number;
  body: (p: number) => Body;
  neck: (p: number) => number;
  neckBase: number;
}

const TAU = Math.PI * 2;
const c = (p: number, at = 0, k = 1) => Math.cos(TAU * (p * k - at));
const deg = Math.PI / 180;

export const GAITS: Record<'walk' | 'trot' | 'canter' | 'gallop', Gait> = {
  walk: {
    name: 'Walk', speed: 1.35, period: 1.12, duty: { fore: 0.61, hind: 0.62 },
    phase: { LH: 0, LF: 0.25, RH: 0.5, RF: 0.75 }, bias: { fore: -0.11, hind: 0.03 },
    shoulder: 17, carpus: 46, hock: 24, fetlock: 40,
    body: (p) => ({ y: -0.016 + 0.004 * c(p, 0.11, 2), x: 0, pitch: 0.022 * c(p, 0.11, 2), chest: 0, pelvis: 0.015 * c(p, 0, 2) }),
    neck: (p) => 0.05 * c(p, 0.55, 2), neckBase: -0.16,
  },
  trot: {
    name: 'Trot', speed: 3.3, period: 0.72, duty: { fore: 0.38, hind: 0.4 },
    phase: { LH: 0, RF: 0, RH: 0.5, LF: 0.5 }, bias: { fore: -0.11, hind: 0.03 },
    shoulder: 17, carpus: 72, hock: 42, fetlock: 58,
    body: (p) => ({ y: -0.018 - 0.014 * c(p, 0.38, 2), x: 0, pitch: 0.006 * c(p, 0.1, 2), chest: 0, pelvis: 0.012 * c(p, 0.2, 2) }),
    neck: (p) => 0.018 * c(p, 0.5, 2), neckBase: 0.03,
  },
  canter: {
    name: 'Canter', speed: 5.4, period: 0.6, duty: { fore: 0.29, hind: 0.29 },
    phase: { LH: 0, RH: 0.23, LF: 0.25, RF: 0.47 }, bias: { fore: -0.12, hind: 0.05 },
    shoulder: 18, carpus: 74, hock: 44, fetlock: 60,
    body: (p) => ({ y: -0.006 + 0.022 * c(p, 0.9), x: 0, pitch: 0.04 * c(p, 0.0), chest: -0.03 * c(p, 0.1), pelvis: 0.09 * c(p, 0.92) }),
    neck: (p) => -0.075 * c(p, 0.05), neckBase: -0.06,
  },
  gallop: {
    name: 'Gallop', speed: 10.5, period: 0.46, duty: { fore: 0.2, hind: 0.2 },
    phase: { LH: 0, RH: 0.11, LF: 0.35, RF: 0.47 }, bias: { fore: -0.12, hind: 0.06 },
    shoulder: 20, carpus: 88, hock: 52, fetlock: 66,
    body: (p) => ({ y: -0.008 + 0.018 * c(p, 0.85), x: 0, pitch: 0.03 * c(p, 0.0), chest: -0.045 * c(p, 0.12), pelvis: 0.15 * c(p, 0.9) }),
    neck: (p) => -0.08 * c(p, 0.05), neckBase: -0.32,
  },
};

const sub = (a: readonly number[], b: readonly number[]): P2 => [a[0] - b[0], a[1] - b[1]];
const len = (a: P2) => Math.sqrt(a[0] * a[0] + a[1] * a[1]);
const ang = (a: P2) => Math.atan2(a[1], a[0]);
const rot = (a: P2, t: number): P2 => [a[0] * Math.cos(t) - a[1] * Math.sin(t), a[0] * Math.sin(t) + a[1] * Math.cos(t)];
const plus = (a: readonly number[], b: P2): P2 => [a[0] + b[0], a[1] + b[1]];
const wrap = (a: number) => a - TAU * Math.round(a / TAU);
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const ease = (t: number) => t * t * t * (t * (6 * t - 15) + 10);
export const smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
/** 0 → 1 → 0 with soft ends, peaking at `peak` */
const bump = (t: number, peak: number) => {
  const q = t < peak ? t / peak : (1 - t) / (1 - peak);
  return smooth(0, 1, clamp(q, 0, 1));
};

const ROOT: P2 = [-0.05, 1.35], CHEST: P2 = [0.12, 1.38], PELVIS: P2 = [-0.28, 1.4];
export const bodyPoint = (b: Body, part: 'chest' | 'pelvis', p: readonly number[]): P2 => {
  const pivot = part === 'chest' ? CHEST : PELVIS;
  const q = plus(pivot, rot(sub(p, pivot), b[part]));
  const r = plus(ROOT, rot(sub(q, ROOT), b.pitch));
  return [r[0] + b.x, r[1] + b.y];
};

/** worst reach shortfall seen by the solver; tools/check.ts asserts it stays tiny */
export const stats = { miss: 0 };

const rFore = { upper: sub(FORE.elbow, FORE.shoulder), leg: sub(FORE.fetlock, FORE.elbow), past: sub(FORE.coffin, FORE.fetlock) };
const rHind = {
  femur: sub(HIND.stifle, HIND.hip), tibia: sub(HIND.hock, HIND.stifle), cannon: sub(HIND.fetlock, HIND.hock),
  past: sub(HIND.coffin, HIND.fetlock),
};

const coffinAt = (leg: typeof FORE | typeof HIND, x: number, roll: number, y: number): P2 => {
  const toe: P2 = [leg.toe[0] + x, leg.toe[1] + y];
  return plus(toe, rot(sub(leg.coffin, leg.toe), roll));
};

/** horses have no collarbone: the shoulder blade glides over the ribs as it swings, keeping the elbow low */
export const glide = (sh: number): P2 => [0.14 * sh, -0.7 * sh * sh];
const elbowAt = (b: Body, top: number): P2 => {
  const g = glide(top - b.pitch - b.chest);
  return plus(bodyPoint(b, 'chest', [FORE.shoulder[0] + g[0], FORE.shoulder[1] + g[1]]), rot(rFore.upper, top));
};

/** hoof displaced `x` from rest, rolled over the toe by `roll`; shoulder swing `sh` */
export function stanceFore(b: Body, x: number, roll: number, sh: number, y = 0): LegPose {
  const C = coffinAt(FORE, x, roll, y);
  const base = b.pitch + b.chest + sh;
  const a = len(rFore.leg), p = len(rFore.past);
  const elbow = (extra: number) => elbowAt(b, base + extra);
  // near the ends of a long stride the scapula swings a little further so the limb never has to stretch
  const reach = (a + p) * 0.992;
  let extra = 0;
  if (len(sub(C, elbow(0))) > reach) {
    const dir = C[0] > elbow(0)[0] ? 1 : -1;
    let lo = 0, hi = 0.18;
    for (let i = 0; i < 18; i++) { const m = (lo + hi) / 2; if (len(sub(C, elbow(m * dir))) > reach) lo = m; else hi = m; }
    extra = hi * dir;
  }
  const top = base + extra;
  const E = elbow(extra);
  const d = sub(C, E), D = len(d);
  stats.miss = Math.max(stats.miss, D - (a + p));
  const Dc = Math.min(D, (a + p) * 0.99999);
  const cos = clamp((a * a + Dc * Dc - p * p) / (2 * a * Dc), -1, 1);
  const la = ang(d) - Math.acos(cos); // fetlock behind the elbow–hoof line
  const F = plus(E, [Math.cos(la) * a, Math.sin(la) * a]);
  const leg = wrap(la - ang(rFore.leg));
  return [top, leg, leg, wrap(ang(sub(C, F)) - ang(rFore.past)), roll];
}

/** the stifle and hock are tied together (reciprocal apparatus): one flexion value closes the chain */
const hindShape = (f: number): P2 => plus(plus(rHind.femur, rot(rHind.tibia, -f)), rHind.cannon);
export function stanceHind(b: Body, x: number, roll: number, load: number, y = 0): LegPose {
  const C = coffinAt(HIND, x, roll, y);
  const past = load + roll * 0.9;
  const F = sub(C, rot(rHind.past, past));
  const H = bodyPoint(b, 'pelvis', HIND.hip);
  const d = sub(F, H), D = len(d);
  let lo = -0.5, hi = 1.6;
  stats.miss = Math.max(stats.miss, D - len(hindShape(lo)));
  for (let i = 0; i < 22; i++) { const m = (lo + hi) / 2; if (len(hindShape(m)) > D) lo = m; else hi = m; }
  const f = (lo + hi) / 2;
  const fem = wrap(ang(d) - ang(hindShape(f)));
  return [fem, fem - f, fem, past, roll];
}

export function legPose(g: Gait, id: LegId, phase: number): LegPose {
  const fore = id[1] === 'F';
  const duty = fore ? g.duty.fore : g.duty.hind;
  const off = g.phase[id];
  const half = (g.speed * g.period * duty) / 2;
  const u = (((phase - off) % 1) + 1) % 1;
  const bias = fore ? g.bias.fore : g.bias.hind;
  const scapula = (t: number) => {
    // smooth scapular pendulum, continuous through both halves of the stride
    return 1 - (2 * t) / duty;
  };
  const stance = (t: number): LegPose => {
    const s = t / duty, b = g.body(off + t);
    const x = bias + half * (1 - 2 * s);
    const roll = -(fore ? 0.62 : 0.7) * smooth(0.68, 1.12, s) * (fore ? 1 : 1);
    return fore
      ? stanceFore(b, x, roll, scapula(t) * g.shoulder * deg)
      : stanceHind(b, x, roll, 0.2 * Math.sin(Math.PI * clamp(s / 0.85, 0, 1)));
  };
  if (u < duty) return stance(u);
  const t = (u - duty) / (1 - duty);
  const A = stance(duty - 1e-6), B = stance(0);
  // continue the velocity of the stance so the limb doesn't hitch at lift-off or touch-down
  const e = 0.004, A0 = stance(duty - e), B1 = stance(e);
  const k = (1 - duty) / e;
  const go = (i: number, lim = 1.6) => {
    const ma = clamp((A[i] - A0[i]) * k, -lim, lim), mb = clamp((B1[i] - B[i]) * k, -lim, lim);
    const t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * A[i] + (t3 - 2 * t2 + t) * ma + (-2 * t3 + 3 * t2) * B[i] + (t3 - t2) * mb;
  };
  const relP = (P: LegPose) => P[3] - P[2], relH = (P: LegPose) => P[4] - P[3];
  const mix = (a: number, b: number) => a + (b - a) * ease(clamp(t * 1.15, 0, 1));
  const b = g.body(phase);
  let pose: LegPose;
  if (fore) {
    const flex = g.carpus * deg * bump(t, 0.4);
    const mid = go(1) + 0.3 * flex * bump(t, 0.5);
    const can = mid - flex;
    const past = can + mix(relP(A), relP(B)) - g.fetlock * deg * bump(t, 0.36);
    pose = [go(0, 2.4), mid, can, past, past + mix(relH(A), relH(B)) - 0.35 * bump(t, 0.32)];
  } else {
    const f = mix(A[0] - A[1], B[0] - B[1]) + g.hock * deg * bump(t, 0.42);
    const fem = go(0) + 0.32 * g.hock * deg * bump(t, 0.5);
    const past = fem + mix(relP(A), relP(B)) - g.fetlock * deg * bump(t, 0.36);
    pose = [fem, fem - f, fem, past, past + mix(relH(A), relH(B)) - 0.3 * bump(t, 0.32)];
  }
  // fold the limb just enough that the hoof always clears the ground
  const h = hoofPoints(id, b, pose);
  const lift = 0.03 * bump(t, 0.5) - Math.min(h.toe[1], h.heel[1]);
  return lift > 0 ? raise(fore, b, pose, h.coffin, lift) : pose;
}

const rKnee = { up: sub(FORE.carpus, FORE.elbow), low: sub(FORE.fetlock, FORE.carpus) };
function raise(fore: boolean, b: Body, p: LegPose, coffin: P2, lift: number): LegPose {
  if (fore) {
    const F = sub(plus(coffin, [0, lift]), rot(rFore.past, p[3]));
    const E = elbowAt(b, p[0]);
    const l1 = len(rKnee.up), l2 = len(rKnee.low);
    const d = sub(F, E), D = Math.min(len(d), (l1 + l2) * 0.9999);
    const k = ang(d) + Math.acos(clamp((l1 * l1 + D * D - l2 * l2) / (2 * l1 * D), -1, 1));
    const K = plus(E, [Math.cos(k) * l1, Math.sin(k) * l1]);
    return [p[0], wrap(k - ang(rKnee.up)), wrap(ang(sub(F, K)) - ang(rKnee.low)), p[3], p[4]];
  }
  const F = sub(plus(coffin, [0, lift]), rot(rHind.past, p[3]));
  const d = sub(F, bodyPoint(b, 'pelvis', HIND.hip)), D = len(d);
  let lo = -0.5, hi = 1.9;
  for (let i = 0; i < 22; i++) { const m = (lo + hi) / 2; if (len(hindShape(m)) > D) lo = m; else hi = m; }
  const fem = wrap(ang(d) - ang(hindShape(lo)));
  return [fem, fem - lo, fem, p[3], p[4]];
}

/** forward kinematics: toe and heel of the hoof in the side plane */
export function hoofPoints(id: LegId, b: Body, p: LegPose): { toe: P2; heel: P2; coffin: P2 } {
  const fore = id[1] === 'F';
  const R = fore ? FORE : HIND;
  let C: P2;
  if (fore) {
    const E = elbowAt(b, p[0]);
    const K0 = sub(FORE.carpus, FORE.elbow), K1 = sub(FORE.fetlock, FORE.carpus);
    C = plus(plus(plus(E, rot(K0, p[1])), rot(K1, p[2])), rot(rFore.past, p[3]));
  } else {
    const S = plus(bodyPoint(b, 'pelvis', HIND.hip), rot(rHind.femur, p[0]));
    C = plus(plus(plus(S, rot(rHind.tibia, p[1])), rot(rHind.cannon, p[2])), rot(rHind.past, p[3]));
  }
  return { coffin: C, toe: plus(C, rot(sub(R.toe, R.coffin), p[4])), heel: plus(C, rot(sub(R.heel, R.coffin), p[4])) };
}
