/** The sculpt: bones, muscle groups and surface landmarks combined into one watertight field. */
import { Capsule, Ellipsoid, Field, Loft, type Op, type Shape, type Station, type V2, type V3 } from './sdf';
import { EYE, HEAD, HOOF_Z, NECK, headPoint, neckPoint } from './rig';

const ops: Op[] = [];
const add = (shape: Shape, k: number) => ops.push({ op: 'add', shape, k });
const cut = (shape: Shape, k: number) => ops.push({ op: 'cut', shape, k });
const crease = (pts: V2[], sigma: number, amp: number, zMin = 0) =>
  ops.push({ op: 'crease', crease: { pts, sigma, amp, zMin } });

// ───────────────────────── trunk ─────────────────────────
// s = x + 0.82 along the spine; lo/hi are the belly and top lines read off a side view.
const trunk = (x: number, hi: number, lo: number, c: number, w: number, n = 2): Station => ({ s: x + 0.82, lo, hi, c, w, n });
add(new Loft([-0.82, 0], [1, 0], [
  trunk(-0.82, 1.435, 1.24, 1.34, 0.07),
  trunk(-0.72, 1.495, 1.12, 1.33, 0.15),
  trunk(-0.58, 1.55, 1.05, 1.33, 0.212),
  trunk(-0.43, 1.572, 1.0, 1.3, 0.24),
  trunk(-0.27, 1.55, 0.95, 1.25, 0.262),
  trunk(-0.08, 1.518, 0.895, 1.2, 0.296, 2.1),
  trunk(0.12, 1.512, 0.855, 1.18, 0.293, 2.1),
  trunk(0.28, 1.545, 0.84, 1.16, 0.262),
  trunk(0.42, 1.59, 0.842, 1.14, 0.222),
  trunk(0.54, 1.565, 0.88, 1.13, 0.185),
  trunk(0.66, 1.46, 0.92, 1.14, 0.165),
  trunk(0.75, 1.32, 1.005, 1.16, 0.115),
], [[0.42, 'pelvis'], [0.92, 'root'], [9, 'chest']], 0.05), 0.02);

// ───────────────────────── neck ──────────────────────────
add(new Loft(NECK.o, NECK.d, [
  { s: -0.05, lo: -0.265, hi: 0.235, c: -0.04, w: 0.16 },
  { s: 0.1, lo: -0.264, hi: 0.232, c: -0.05, w: 0.15 },
  { s: 0.25, lo: -0.24, hi: 0.222, c: -0.045, w: 0.13 },
  { s: 0.4, lo: -0.202, hi: 0.208, c: -0.03, w: 0.108 },
  { s: 0.55, lo: -0.17, hi: 0.187, c: -0.015, w: 0.091 },
  { s: 0.7, lo: -0.142, hi: 0.153, c: 0, w: 0.081 },
  { s: 0.84, lo: -0.1, hi: 0.115, c: 0.01, w: 0.07 },
], [[0.2, 'neck1'], [0.38, 'neck2'], [0.565, 'neck3'], [0.75, 'neck4'], [9, 'head']], 0.05), 0.1);

// ───────────────────────── head ──────────────────────────
add(new Loft(HEAD.o, HEAD.d, [
  { s: 0.0, lo: -0.07, hi: 0.078, c: 0.02, w: 0.062 },
  { s: 0.07, lo: -0.115, hi: 0.097, c: 0.025, w: 0.08 },
  { s: 0.14, lo: -0.148, hi: 0.104, c: 0.03, w: 0.09, n: 2.15 },
  { s: 0.2, lo: -0.15, hi: 0.1, c: 0.03, w: 0.09, n: 2.25 },
  { s: 0.27, lo: -0.125, hi: 0.088, c: 0.02, w: 0.078, n: 2.3 },
  { s: 0.34, lo: -0.095, hi: 0.074, c: 0.01, w: 0.063, n: 2.3 },
  { s: 0.42, lo: -0.073, hi: 0.06, c: 0, w: 0.053, n: 2.3 },
  { s: 0.5, lo: -0.064, hi: 0.051, c: -0.004, w: 0.051, n: 2.3 },
  { s: 0.56, lo: -0.06, hi: 0.046, c: -0.004, w: 0.053, n: 2.25 },
  { s: 0.605, lo: -0.046, hi: 0.03, c: -0.006, w: 0.043, n: 2.1 },
], [[9, 'head']], 0.022), 0.05);
const H = (s: number, u: number, z: number) => headPoint(s, u, z);
const HA = (Math.atan2(HEAD.d[1], HEAD.d[0]) * 180) / Math.PI;
add(new Ellipsoid(H(0.175, -0.062, 0.05), [0.104, 0.094, 0.041], HA + 12, 'head', -4), 0.03); // masseter / cheek
add(new Ellipsoid(H(0.105, 0.03, 0.058), [0.06, 0.045, 0.03], HA, 'head'), 0.03); // temporalis
add(new Ellipsoid(H(0.17, 0.066, 0.066), [0.05, 0.018, 0.024], HA - 6, 'head'), 0.022); // brow ridge
add(new Capsule(H(0.225, 0.008, 0.072), H(0.36, -0.004, 0.052), 0.014, 0.007, 'head'), 0.018); // facial crest
add(new Ellipsoid(H(0.548, 0.008, 0.034), [0.04, 0.03, 0.022], HA, 'head'), 0.02); // nostril flare
add(new Ellipsoid(H(0.592, -0.016, 0.012), [0.03, 0.026, 0.034], HA, 'head'), 0.02); // upper lip
add(new Ellipsoid(H(0.56, -0.053, 0), [0.034, 0.022, 0.032], HA, 'head'), 0.014); // chin and lower lip

// ─────────────────── shoulder and chest ──────────────────
add(new Ellipsoid([0.545, 1.29, 0.115], [0.27, 0.115, 0.078], -51, 'shoulderR', 6), 0.07); // scapula + spinatus
add(new Ellipsoid([0.695, 1.13, 0.118], [0.085, 0.07, 0.062], -60, 'shoulderR'), 0.09); // point of shoulder
add(new Ellipsoid([0.5, 1.1, 0.15], [0.15, 0.115, 0.07], 28, 'shoulderR'), 0.06); // triceps
add(new Ellipsoid([0.675, 1.12, 0.068], [0.11, 0.07, 0.06], 66, 'chest'), 0.1); // pectorals

// ───────────────────────── foreleg ───────────────────────
const vert = (y: number, front: number, back: number, w: number, cz: number, n = 2): Station => ({ s: 1.04 - y, lo: back, hi: front, w, cz, n });
add(new Loft([0, 1.04], [0, -1], [
  vert(1.04, 0.65, 0.45, 0.066, 0.15),
  vert(0.95, 0.644, 0.447, 0.07, 0.156),
  vert(0.87, 0.632, 0.468, 0.066, 0.155),
  vert(0.78, 0.62, 0.492, 0.057, 0.152),
  vert(0.68, 0.607, 0.508, 0.047, 0.149),
  vert(0.6, 0.6, 0.516, 0.042, 0.147),
  vert(0.54, 0.604, 0.513, 0.046, 0.146, 2.3),
  vert(0.495, 0.606, 0.506, 0.0475, 0.1455, 2.4),
  vert(0.45, 0.597, 0.507, 0.042, 0.145, 2.3),
  vert(0.4, 0.586, 0.516, 0.0325, 0.1445),
  vert(0.34, 0.582, 0.519, 0.028, 0.144),
  vert(0.285, 0.583, 0.514, 0.0295, 0.1435),
  vert(0.24, 0.589, 0.503, 0.0375, 0.143),
  vert(0.215, 0.592, 0.508, 0.036, 0.1425),
], [[0.09, 'forearmR'], [0.525, 'forearmR'], [0.58, 'carpusR'], [0.805, 'cannonFR'], [9, 'pasternFR']], 0.022), 0.045);
add(new Ellipsoid([0.462, 0.955, 0.15], [0.05, 0.032, 0.03], 70, 'forearmR'), 0.03); // olecranon (point of elbow)
add(new Ellipsoid([0.6, 0.88, 0.165], [0.13, 0.042, 0.048], 96, 'forearmR'), 0.04); // extensor carpi radialis
// pastern: runs from fetlock into the coronary band
const pastern = (fx: number, fy: number, cx: number, cy: number, z: number, bone: string, hoof: string) => {
  const d: V2 = [cx - fx, cy - fy];
  const L = Math.hypot(...d);
  add(new Loft([fx, fy], d, [
    { s: 0, lo: -0.038, hi: 0.035, w: 0.034, cz: z },
    { s: L * 0.45, lo: -0.032, hi: 0.03, w: 0.0285, cz: z },
    { s: L * 0.8, lo: -0.04, hi: 0.036, w: 0.036, cz: z },
    { s: L * 1.02, lo: -0.05, hi: 0.044, w: 0.045, cz: z },
  ], [[L * 0.78, bone], [9, hoof]], 0.012), 0.02);
};
pastern(0.55, 0.235, 0.636, 0.1, HOOF_Z.fore, 'pasternFR', 'hoofFR');
add(new Ellipsoid([0.522, 0.222, HOOF_Z.fore], [0.022, 0.03, 0.028], 0, 'pasternFR'), 0.02); // sesamoids / ergot

// ─────────────────────── hindquarters ────────────────────
add(new Ellipsoid([-0.5, 1.36, 0.11], [0.27, 0.15, 0.12], -12, 'pelvis', -6), 0.13); // gluteals
add(new Ellipsoid([-0.335, 1.43, 0.165], [0.07, 0.045, 0.04], -40, 'pelvis'), 0.12); // point of hip
// thigh, hamstrings and quadriceps as one form, read straight off the side-view outline down into the gaskin
const thigh = (y: number, front: number, back: number, w: number, cz: number): Station => ({ s: 1.4 - y, lo: back, hi: front, w, cz });
add(new Loft([0, 1.4], [0, -1], [
  thigh(1.4, -0.36, -0.79, 0.1, 0.09),
  thigh(1.3, -0.31, -0.845, 0.128, 0.115),
  thigh(1.2, -0.305, -0.86, 0.13, 0.13),
  thigh(1.1, -0.315, -0.838, 0.118, 0.142),
  thigh(1.02, -0.335, -0.8, 0.101, 0.15),
  thigh(0.95, -0.4, -0.765, 0.083, 0.152),
  thigh(0.89, -0.475, -0.752, 0.068, 0.15),
  thigh(0.83, -0.545, -0.758, 0.055, 0.147),
  thigh(0.77, -0.61, -0.775, 0.045, 0.144),
], [[0.4, 'thighR'], [9, 'gaskinR']], 0.05), 0.07);
add(new Ellipsoid([-0.43, 1.12, 0.185], [0.14, 0.075, 0.062], 66, 'thighR'), 0.08); // quadriceps
add(new Ellipsoid([-0.378, 1.005, 0.17], [0.045, 0.045, 0.04], 0, 'gaskinR'), 0.09); // patella
add(new Ellipsoid([-0.76, 1.2, 0.125], [0.17, 0.07, 0.085], 84, 'thighR'), 0.07); // semitendinosus
const gd: V2 = [-0.587, -0.81];
add(new Loft([-0.5, 1.045], gd, [
  { s: 0, lo: -0.135, hi: 0.115, w: 0.08, cz: 0.155 },
  { s: 0.12, lo: -0.112, hi: 0.092, w: 0.068, cz: 0.153 },
  { s: 0.23, lo: -0.085, hi: 0.07, w: 0.053, cz: 0.148 },
  { s: 0.33, lo: -0.062, hi: 0.054, w: 0.041, cz: 0.143 },
  { s: 0.42, lo: -0.052, hi: 0.046, w: 0.0375, cz: 0.139 },
  { s: 0.5, lo: -0.045, hi: 0.043, w: 0.037, cz: 0.138 },
], [[0.47, 'gaskinR'], [9, 'cannonHR']], 0.03), 0.05);
add(new Capsule([-0.758, 0.84, 0.138], [-0.862, 0.688, 0.138], 0.018, 0.0165, 'gaskinR'), 0.03); // Achilles tendon
add(new Ellipsoid([-0.775, 0.785, 0.135], [0.095, 0.03, 0.018], 57, 'gaskinR'), 0.04); // skin web in front of the tendon
add(new Ellipsoid([-0.858, 0.668, 0.138], [0.034, 0.024, 0.024], 70, 'cannonHR'), 0.03); // point of hock
add(new Loft([0, 0.72], [0, -1], [
  { s: 0.0, lo: -0.84, hi: -0.752, w: 0.036, cz: 0.138 },
  { s: 0.07, lo: -0.866, hi: -0.742, w: 0.0415, cz: 0.138, n: 2.3 },
  { s: 0.13, lo: -0.858, hi: -0.742, w: 0.0415, cz: 0.138, n: 2.3 },
  { s: 0.19, lo: -0.844, hi: -0.754, w: 0.035, cz: 0.138, n: 2.1 },
  { s: 0.26, lo: -0.837, hi: -0.764, w: 0.0295, cz: 0.138 },
  { s: 0.35, lo: -0.835, hi: -0.766, w: 0.0285, cz: 0.138 },
  { s: 0.41, lo: -0.838, hi: -0.764, w: 0.0305, cz: 0.138 },
  { s: 0.458, lo: -0.846, hi: -0.756, w: 0.038, cz: 0.138 },
  { s: 0.483, lo: -0.841, hi: -0.754, w: 0.0365, cz: 0.138 },
], [[0.46, 'cannonHR'], [9, 'pasternHR']], 0.022), 0.035);
pastern(-0.796, 0.262, -0.713, 0.1, HOOF_Z.hind, 'pasternHR', 'hoofHR');
add(new Ellipsoid([-0.826, 0.248, HOOF_Z.hind], [0.022, 0.03, 0.028], 0, 'pasternHR'), 0.02);
add(new Ellipsoid([-0.31, 1.07, 0.14], [0.11, 0.045, 0.05], 58, 'root'), 0.08); // flank fold
// dock
add(new Capsule([-0.64, 1.435, 0], [-0.85, 1.385, 0], 0.06, 0.029, 'tail0'), 0.1);
add(new Capsule([-0.85, 1.385, 0], [-0.912, 1.28, 0], 0.029, 0.018, 'tail1'), 0.03);

// ──────────────────── surface landmarks ──────────────────
const N = (s: number, u: number): V2 => { const p = neckPoint(s, u, 0); return [p[0], p[1]]; };
const F = (s: number, u: number): V2 => { const p = headPoint(s, u, 0); return [p[0], p[1]]; };
crease([N(0.72, -0.075), N(0.45, -0.115), N(0.2, -0.17), N(0.1, -0.21)], 0.022, 0.007, 0.03); // jugular groove
crease([[0.41, 1.47], [0.47, 1.33], [0.56, 1.2], [0.63, 1.11]], 0.022, 0.0055, 0.05); // scapular spine
crease([[0.37, 1.18], [0.4, 1.05], [0.46, 0.97]], 0.022, 0.006, 0.05); // behind the triceps
crease([[0.66, 1.33], [0.74, 1.2], [0.75, 1.1]], 0.02, 0.006, 0.05); // front of the shoulder
crease([[-0.68, 1.36], [-0.7, 1.2], [-0.675, 1.05], [-0.65, 0.95]], 0.028, 0.004, 0.05); // semitendinosus line
crease([[-0.37, 1.32], [-0.46, 1.2], [-0.47, 1.08]], 0.035, 0.0025, 0.05); // tensor fasciae latae
crease([[-0.55, 0.93], [-0.68, 0.8], [-0.77, 0.7]], 0.013, 0.004, 0.13); // gaskin extensor groove
crease([[-0.76, 0.8], [-0.825, 0.7]], 0.018, 0.0035, 0); // hollow in front of the Achilles tendon
add(new Ellipsoid([-0.775, 0.785, 0.135], [0.095, 0.03, 0.018], 57, 'gaskinR'), 0.04); // skin web in front of the tendon
crease([[0.545, 0.93], [0.56, 0.75], [0.56, 0.6]], 0.012, 0.004, 0.14); // forearm groove
crease([[0.545, 0.43], [0.548, 0.34], [0.545, 0.275]], 0.007, 0.0035, 0); // suspensory groove
crease([[-0.806, 0.56], [-0.806, 0.4], [-0.808, 0.31]], 0.007, 0.0035, 0);
crease([F(0.26, -0.035), F(0.33, -0.036), F(0.42, -0.03)], 0.012, 0.003, 0.02); // under the facial crest
crease([F(0.3, 0.045), F(0.4, 0.032), F(0.5, 0.03)], 0.012, 0.0025, 0.02); // beside the nasal bone

// eye: a lid bulge with an almond opening, the eyeball itself is a separate glossy mesh
const eye: V3 = H(EYE.s, EYE.u, EYE.z);
add(new Ellipsoid(eye, [0.037, 0.03, 0.0285], HA, 'head'), 0.014);
cut(new Ellipsoid([eye[0], eye[1], eye[2] + 0.021], [0.0225, 0.0138, 0.021], HA + 4, 'head'), 0.005);
// nostril: comma shaped, slanting
cut(new Ellipsoid(H(0.558, 0.012, 0.059), [0.02, 0.0095, 0.02], HA + 38, 'head', -18), 0.008);
// mouth
crease([F(0.468, -0.036), F(0.52, -0.034), F(0.575, -0.04), F(0.64, -0.044)], 0.0042, 0.0065);

export const horseField = new Field(ops);
