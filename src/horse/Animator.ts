/** Blends gaits and behaviours into one pose per frame and adds the living details: ears, eyes, tail, gaze. */
import { GAITS, LEGS, bodyPoint, glide, hoofPoints, legPose, smooth, stanceFore, stanceHind, type Body, type LegId, type LegPose } from './gait';
import type { Horse } from './Horse';
import { coatUniforms } from './coat';
import { HIND } from './rig';

export type Move = 'stand' | 'walk' | 'trot' | 'canter' | 'gallop';
export const MOVES: Move[] = ['stand', 'walk', 'trot', 'canter', 'gallop'];
type State = Move | 'graze' | 'rear';

interface Pose { body: Body; legs: Record<LegId, LegPose>; neck: number[] }
const mapLegs = (f: (id: LegId) => LegPose) => Object.fromEntries(LEGS.map((id) => [id, f(id)])) as Record<LegId, LegPose>;

const STAND_X: Record<LegId, number> = { LF: 0.03, RF: -0.03, LH: -0.07, RH: 0.05 };
const GRAZE_X: Record<LegId, number> = { LF: 0.18, RF: -0.12, LH: -0.06, RH: 0.07 };

export class Animator {
  move: Move = 'stand';
  grazing = false;
  phase = 0;
  speed = 0;
  /** −1 … 1, positive turns the horse to its left */
  steer = 0;
  heading = 0;
  /** desired gaze relative to the body, radians */
  look = { yaw: 0, pitch: 0 };
  timeScale = 1;
  private w: Record<State, number> = { stand: 1, walk: 0, trot: 0, canter: 0, gallop: 0, graze: 0, rear: 0 };
  private rearT = -1;
  private t = 0;
  private gaze = { yaw: 0, pitch: 0 };
  private turn = 0;
  private blinkAt = 2; private flickAt = 1.5; private flickSide = 1; private swishAt = 1; private swish = 0;
  private nod = 0; private alert = 0;
  private tail = Array.from({ length: 8 }, () => ({ a: 0, v: 0, z: 0, vz: 0 }));

  constructor(private horse: Horse) {
    for (const b of Object.values(horse.bones)) b.rotation.order = 'ZYX';
  }

  rear(restart = false) { if (this.rearT < 0 || restart) { this.rearT = 0; this.grazing = false; this.move = 'stand'; } }
  get rearing() { return this.rearT >= 0; }

  /** react to a touch on part of the body */
  touch(part: 'head' | 'neck' | 'body' | 'rump', at: [number, number, number]) {
    this.alert = 1;
    if (part === 'head') this.nod = 1;
    if (part === 'rump') this.swishAt = 0;
    coatUniforms.uTwitch.value.set(...at, 1);
    this.flickAt = 0;
  }

  update(dtReal: number) {
    const dt = Math.min(0.05, dtReal) * this.timeScale;
    this.t += dt;
    const t = this.t;

    // ── state weights ──
    if (this.rearT >= 0) { this.rearT += dt; if (this.rearT > 3.1) this.rearT = -1; }
    const rear = this.rearT >= 0 ? smooth(0, 0.85, this.rearT) * (1 - smooth(1.9, 2.9, this.rearT)) : 0;
    const goal: State = this.grazing && this.move === 'stand' ? 'graze' : this.move;
    const rate = goal === 'graze' || this.w.graze > 0.05 ? 1.1 : 2.6;
    let sum = 0;
    for (const s of [...MOVES, 'graze'] as State[]) {
      const d = (s === goal ? 1 : 0) - this.w[s];
      this.w[s] += Math.sign(d) * Math.min(Math.abs(d), rate * dt);
      sum += this.w[s];
    }
    const W = (s: State) => smooth(0, 1, this.w[s] / sum);
    const raw = ([...MOVES, 'graze'] as State[]).map((s) => [s, W(s)] as const).filter(([, v]) => v > 1e-4);
    const total = raw.reduce((a, [, v]) => a + v, 0);

    let freq = 0, fw = 0, speed = 0;
    for (const [s, v] of raw) if (s in GAITS) {
      const g = GAITS[s as keyof typeof GAITS];
      freq += v / g.period; fw += v; speed += (v / total) * g.speed;
    }
    this.speed = speed * (1 - rear);
    if (fw > 0) this.phase = (this.phase + (dt * freq) / fw) % 1;

    // ── blend poses ──
    const P: Pose = { body: { x: 0, y: 0, pitch: 0, chest: 0, pelvis: 0 }, legs: mapLegs(() => [0, 0, 0, 0, 0]), neck: [0, 0, 0, 0, 0] };
    const mixIn = (q: Pose, k: number) => {
      for (const key of ['x', 'y', 'pitch', 'chest', 'pelvis'] as const) P.body[key] += q.body[key] * k;
      for (const id of LEGS) for (let i = 0; i < 5; i++) P.legs[id][i] += q.legs[id][i] * k;
      for (let i = 0; i < 5; i++) P.neck[i] += q.neck[i] * k;
    };
    for (const [s, v] of raw) mixIn(this.pose(s, t), (v / total) * (1 - rear));
    if (rear > 0) mixIn(this.pose('rear', t), rear);

    // keep the lowest hoof on, never under, the turf while blending
    let low = 9;
    for (const id of LEGS) { const h = hoofPoints(id, P.body, P.legs[id]); low = Math.min(low, h.toe[1], h.heel[1]); }
    if (low < 0) P.body.y -= low;
    this.apply(P, rear, dt);
  }

  private pose(s: State, t: number): Pose {
    if (s in GAITS) {
      const g = GAITS[s as keyof typeof GAITS];
      const n = g.neck(this.phase) + g.neckBase;
      return { body: g.body(this.phase), legs: mapLegs((id) => legPose(g, id, this.phase)), neck: [n * 0.45, n * 0.3, n * 0.15, n * 0.1, -n * 0.45] };
    }
    const breathe = Math.sin(t * 1.5);
    if (s === 'stand') {
      const shift = Math.sin(t * 0.37) * 0.006;
      const body: Body = { x: shift, y: -0.004 + 0.0015 * breathe, pitch: 0, chest: 0.002 * breathe, pelvis: 0 };
      const n = 0.02 * Math.sin(t * 0.6);
      return { body, legs: this.planted(body, STAND_X), neck: [n, n, 0, 0, -n] };
    }
    if (s === 'graze') {
      const body: Body = { x: 0.02, y: -0.015, pitch: -0.025, chest: -0.11, pelvis: 0 };
      const nib = 0.035 * Math.sin(t * 2.3) * (0.5 + 0.5 * Math.sin(t * 0.7));
      return { body, legs: this.planted(body, GRAZE_X), neck: [-1.2, -0.51, -0.14, 0.2, 0.96 + nib] };
    }
    // rear: the trunk pivots up over hind legs that stay planted
    const pitch = 0.74 + 0.03 * Math.sin(t * 5);
    const body: Body = { x: 0, y: 0, pitch, chest: 0.05, pelvis: 0 };
    const hip = bodyPoint(body, 'pelvis', HIND.hip);
    body.x = -0.55 - hip[0]; body.y = 1.13 - hip[1];
    const paw = Math.sin(t * 7) * 0.16;
    const fore = (k: number): LegPose => {
      const top = pitch + 0.2, mid = pitch + 0.62 + k, can = mid - 1.45 - k;
      return [top, mid, can, can - 0.55, can - 0.95];
    };
    return {
      body,
      legs: { LF: fore(paw), RF: fore(-paw - 0.12), LH: stanceHind(body, 0.03, 0, 0.12), RH: stanceHind(body, 0.17, 0, 0.12) },
      neck: [-0.12, -0.1, -0.08, -0.08, -0.3],
    };
  }

  private planted(b: Body, x: Record<LegId, number>) {
    return mapLegs((id) => (id[1] === 'F' ? stanceFore(b, x[id], 0, x[id] * 0.35) : stanceHind(b, x[id], 0, 0)));
  }

  private apply(P: Pose, rear: number, dt: number) {
    const { bones, rest } = this.horse, b = P.body, t = this.t;
    const run = Math.min(1, this.speed / 10);
    this.turn += (this.steer * Math.min(1, this.speed) - this.turn) * Math.min(1, dt * 3);
    this.heading += this.turn * dt * (0.55 + 0.25 * (1 - run));

    bones.root.position.set(rest.root.x + b.x, rest.root.y + b.y, 0);
    bones.root.rotation.set(-this.turn * 0.09 * run, 0, b.pitch);
    bones.chest.rotation.set(0, this.turn * 0.06, b.chest);
    bones.pelvis.rotation.set(0, -this.turn * 0.06, b.pelvis);

    for (const id of LEGS) {
      const S = id[0], q = P.legs[id];
      if (id[1] === 'F') {
        const sh = q[0] - b.pitch - b.chest, g = glide(sh), r = rest['shoulder' + S];
        bones['shoulder' + S].position.set(r.x + g[0], r.y + g[1], r.z);
        bones['shoulder' + S].rotation.z = sh;
        bones['forearm' + S].rotation.z = q[1] - q[0];
        bones['carpus' + S].rotation.z = bones['cannonF' + S].rotation.z = (q[2] - q[1]) / 2;
        bones['pasternF' + S].rotation.z = q[3] - q[2];
        bones['hoofF' + S].rotation.z = q[4] - q[3];
      } else {
        bones['thigh' + S].rotation.z = q[0] - b.pitch - b.pelvis;
        bones['gaskin' + S].rotation.z = q[1] - q[0];
        bones['cannonH' + S].rotation.z = q[2] - q[1];
        bones['pasternH' + S].rotation.z = q[3] - q[2];
        bones['hoofH' + S].rotation.z = q[4] - q[3];
      }
    }

    // ── neck, gaze ──
    const calm = this.w.graze > 0.2 || rear > 0.1 ? 0 : 1 - 0.75 * run;
    const ks = Math.min(1, dt * 2.6);
    this.gaze.yaw += (this.look.yaw * calm + this.turn * 0.35 - this.gaze.yaw) * ks;
    this.gaze.pitch += (this.look.pitch * calm - this.gaze.pitch) * ks;
    this.nod *= Math.exp(-dt * 1.3);
    const nod = this.nod * Math.sin(t * 9) * 0.1;
    const share = [0.16, 0.2, 0.22, 0.2, 0.22];
    ['neck1', 'neck2', 'neck3', 'neck4', 'head'].forEach((n, i) => {
      bones[n].rotation.set(0, this.gaze.yaw * share[i], P.neck[i] + this.gaze.pitch * share[i] + nod * (i === 4 ? 1.4 : 0.35));
    });

    // ── ears ──
    this.flickAt -= dt;
    if (this.flickAt < -0.45) { this.flickAt = 1 + Math.random() * 3.5; this.flickSide = Math.random() < 0.5 ? 1 : -1; }
    const fl = this.flickAt < 0 ? Math.sin((-this.flickAt / 0.45) * Math.PI * 2) ** 2 : 0;
    this.alert *= Math.exp(-dt * 0.6);
    for (const [S, sg] of [['R', 1], ['L', -1]] as const) {
      const back = 0.42 * run + 0.18 * this.w.graze + 0.12 * (1 - this.alert) * (1 - run);
      const f = fl * (this.flickSide === sg ? 1 : 0.15);
      bones['ear' + S].rotation.set(sg * (0.05 + 0.1 * f), -sg * (0.15 + 0.35 * back * 2 + 0.6 * f + 0.12 * Math.sin(t * 0.5 + sg)), back + 0.12 * f);
    }

    // ── eyes ──
    this.blinkAt -= dt;
    if (this.blinkAt < -0.26) this.blinkAt = 1.8 + Math.random() * 4;
    this.horse.setBlink(this.blinkAt < 0 ? Math.sin((-this.blinkAt / 0.26) * Math.PI) : 0.12 * this.w.graze);

    // ── tail: a chain of damped springs that chases the body ──
    this.swishAt -= dt;
    if (this.swishAt < 0) { this.swish = (Math.random() < 0.5 ? -1 : 1) * (0.7 + Math.random() * 0.5); this.swishAt = 2.5 + Math.random() * 5; }
    this.swish *= Math.exp(-dt * 1.9);
    const drive = this.swish * Math.sin(t * 5.2) * (1 - 0.6 * run) + 0.05 * Math.sin(t * 0.9) - this.turn * 0.25;
    const lift = -(0.1 * Math.min(1, this.speed / 3) + 0.62 * run + 0.25 * rear) + b.y * 1.5 * Math.min(1, this.speed);
    const upright = -(b.pitch + b.pelvis);
    for (let i = 0; i < 8; i++) {
      const s = this.tail[i], prev = i ? this.tail[i - 1].a : drive;
      const goal = i ? prev : drive * 0.55;
      s.v += ((goal - s.a) * (150 - i * 9) - s.v * 13) * dt; s.a += s.v * dt;
      const gz = (i < 4 ? upright / 4 : 0) + (i < 2 ? lift * 0.5 : -lift * 0.12 * (1 - 0.4 * run)) + 0.03 * run * Math.sin(t * 9 - i * 0.8);
      s.vz += ((gz - s.z) * 110 - s.vz * 15) * dt; s.z += s.vz * dt;
      bones['tail' + i].rotation.set(s.a * (i ? 0.42 : 0.5), 0, s.z);
    }

    // ── shader-side life ──
    coatUniforms.uTime.value = t;
    coatUniforms.uWind.value += (0.12 + 1.15 * run - coatUniforms.uWind.value) * Math.min(1, dt * 2);
    coatUniforms.uTwitch.value.w *= Math.exp(-dt * 3.2);
  }
}
