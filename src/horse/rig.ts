/** Rest skeleton of a 1.60 m (15.3 hh) horse. x = forward, y = up, +z = the horse's right. Metres. */
import type { V3 } from './sdf';

export interface BoneDef { name: string; parent: string | null; pos: V3 }

const mid: BoneDef[] = [
  { name: 'root', parent: null, pos: [-0.05, 1.35, 0] },
  { name: 'chest', parent: 'root', pos: [0.12, 1.38, 0] },
  { name: 'pelvis', parent: 'root', pos: [-0.28, 1.4, 0] },
  { name: 'neck1', parent: 'chest', pos: [0.5, 1.33, 0] },
  { name: 'neck2', parent: 'neck1', pos: [0.65, 1.47, 0] },
  { name: 'neck3', parent: 'neck2', pos: [0.78, 1.6, 0] },
  { name: 'neck4', parent: 'neck3', pos: [0.91, 1.73, 0] },
  { name: 'head', parent: 'neck4', pos: [1.045, 1.89, 0] },
];

/** Tail vertebrae, then the hair that continues below them. */
export const TAIL: V3[] = [
  [-0.79, 1.412, 0], [-0.855, 1.385, 0], [-0.905, 1.31, 0], [-0.938, 1.205, 0],
  [-0.955, 1.08, 0], [-0.955, 0.94, 0], [-0.95, 0.79, 0], [-0.945, 0.63, 0], [-0.94, 0.46, 0],
];
for (let i = 0; i < 8; i++) mid.push({ name: `tail${i}`, parent: i ? `tail${i - 1}` : 'pelvis', pos: TAIL[i] });

export const FORE = {
  shoulder: [0.45, 1.4], elbow: [0.53, 0.95], carpus: [0.556, 0.485], fetlock: [0.548, 0.235],
  coffin: [0.632, 0.105], toe: [0.738, 0], heel: [0.605, 0],
} as const;
export const HIND = {
  hip: [-0.56, 1.28], stifle: [-0.42, 1.02], hock: [-0.8, 0.63], fetlock: [-0.797, 0.262],
  coffin: [-0.717, 0.105], toe: [-0.614, 0], heel: [-0.742, 0],
} as const;

export const HOOF_Z = { fore: 0.142, hind: 0.138 };

const side = (S: 'L' | 'R', sg: number): BoneDef[] => {
  const p = (q: readonly [number, number], z: number): V3 => [q[0], q[1], z * sg];
  return [
    { name: 'shoulder' + S, parent: 'chest', pos: p(FORE.shoulder, 0.12) },
    { name: 'forearm' + S, parent: 'shoulder' + S, pos: p(FORE.elbow, 0.16) },
    // the carpus is a two-row joint: its flexion is split over two hinges so the knee folds without pinching
    { name: 'carpus' + S, parent: 'forearm' + S, pos: p([0.556, 0.512], 0.146) },
    { name: 'cannonF' + S, parent: 'carpus' + S, pos: p([0.554, 0.458], 0.145) },
    { name: 'pasternF' + S, parent: 'cannonF' + S, pos: p(FORE.fetlock, 0.143) },
    { name: 'hoofF' + S, parent: 'pasternF' + S, pos: p(FORE.coffin, 0.142) },
    { name: 'thigh' + S, parent: 'pelvis', pos: p(HIND.hip, 0.13) },
    { name: 'gaskin' + S, parent: 'thigh' + S, pos: p(HIND.stifle, 0.17) },
    { name: 'cannonH' + S, parent: 'gaskin' + S, pos: p(HIND.hock, 0.138) },
    { name: 'pasternH' + S, parent: 'cannonH' + S, pos: p(HIND.fetlock, 0.138) },
    { name: 'hoofH' + S, parent: 'pasternH' + S, pos: p(HIND.coffin, 0.138) },
    { name: 'ear' + S, parent: 'head', pos: [1.085, 1.985, 0.05 * sg] },
  ];
};

export const BONES: BoneDef[] = [...mid, ...side('R', 1), ...side('L', -1)];
export const BONE_INDEX: Record<string, number> = Object.fromEntries(BONES.map((b, i) => [b.name, i]));

/** Head frame: origin behind the forehead, s runs poll → muzzle, u runs jaw → face. */
export const HEAD = { o: [1.031, 1.962] as [number, number], d: [0.64, -0.7684] as [number, number] };
export const headPoint = (s: number, u: number, z: number): V3 => [
  HEAD.o[0] + HEAD.d[0] * s - HEAD.d[1] * u, HEAD.o[1] + HEAD.d[1] * s + HEAD.d[0] * u, z,
];
export const NECK = { o: [0.5, 1.33] as [number, number], d: [0.7251, 0.6887] as [number, number] };
export const neckPoint = (s: number, u: number, z: number): V3 => [
  NECK.o[0] + NECK.d[0] * s - NECK.d[1] * u, NECK.o[1] + NECK.d[1] * s + NECK.d[0] * u, z,
];
export const EYE = { s: 0.185, u: 0.04, z: 0.0725, r: 0.0245 };
