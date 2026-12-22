/** Small signed-distance toolkit used to sculpt the horse (offline, by tools/bake.ts). Negative = inside. */
export type V3 = [number, number, number];
export type V2 = [number, number];

export interface Station {
  /** distance along the axis (m) */
  s: number;
  /** extent on the negative / positive side of the axis normal */
  lo: number;
  hi: number;
  /** offset at which the section is widest (default: middle) */
  c?: number;
  /** half width */
  w: number;
  /** lateral centre */
  cz?: number;
  /** superellipse exponent; 2 = ellipse */
  n?: number;
}

const monotone = (xs: number[], ys: number[]) => {
  // Fritsch–Carlson: smooth through every station without ever overshooting between them.
  const n = xs.length;
  const d: number[] = [];
  const m: number[] = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1] * d[i] <= 0) continue;
    const h0 = xs[i] - xs[i - 1];
    const h1 = xs[i + 1] - xs[i];
    m[i] = (3 * (h0 + h1)) / ((2 * h1 + h0) / d[i - 1] + (h1 + 2 * h0) / d[i]);
  }
  return (x: number) => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0;
    while (x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i];
    const t = (x - xs[i]) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    return (
      (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] +
      (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1]
    );
  };
};

export interface Shape {
  dist(x: number, y: number, z: number): number;
  /** bone that owns this point of the shape */
  bone(x: number, y: number, z: number): string;
}

const TABLE = 1024;

/** A generalised cylinder: a straight axis in the side plane with freely varying oval sections. */
export class Loft implements Shape {
  private t: Float64Array[];
  private s0: number;
  private s1: number;
  constructor(
    private o: V2, private d: V2, st: Station[],
    private bones: [number, string][], private cap = 0.03,
  ) {
    const l = Math.hypot(d[0], d[1]);
    this.d = [d[0] / l, d[1] / l];
    const xs = st.map((q) => q.s);
    this.s0 = xs[0];
    this.s1 = xs[xs.length - 1];
    const cols = [
      st.map((q) => q.lo), st.map((q) => q.hi), st.map((q) => q.c ?? (q.lo + q.hi) / 2),
      st.map((q) => q.w), st.map((q) => q.cz ?? 0), st.map((q) => q.n ?? 2),
    ];
    this.t = cols.map((c) => {
      const f = monotone(xs, c);
      return Float64Array.from({ length: TABLE + 1 }, (_, i) => f(this.s0 + ((this.s1 - this.s0) * i) / TABLE));
    });
  }
  dist(x: number, y: number, z: number) {
    const rx = x - this.o[0];
    const ry = y - this.o[1];
    const s = rx * this.d[0] + ry * this.d[1];
    const u = -rx * this.d[1] + ry * this.d[0];
    const sc = Math.min(this.s1, Math.max(this.s0, s));
    const f = ((sc - this.s0) / (this.s1 - this.s0)) * TABLE;
    const i = Math.min(TABLE - 1, Math.floor(f));
    const g = f - i;
    const v = (k: number) => this.t[k][i] * (1 - g) + this.t[k][i + 1] * g;
    const lo = v(0), hi = v(1), c = v(2), w = v(3), cz = v(4), n = v(5);
    const r = u > c ? hi - c : c - lo;
    const a = Math.abs(u - c) / r;
    const b = Math.abs(z - cz) / w;
    const o = (s - sc) / this.cap;
    if (a + b < 1e-3 && Math.abs(o) < 1e-3) return -Math.min(r, w);
    const round = n < 2.001;
    const k0 = (round ? len2(a, b) : Math.pow(Math.pow(a, n) + Math.pow(b, n), 1 / n)) || 1e-9;
    const k = len2(k0, o);
    const q = round ? 1 / k0 : Math.pow(k0, 1 - n);
    const ga = ((round ? a : Math.pow(a, n - 1)) * q) / r;
    const gb = ((round ? b : Math.pow(b, n - 1)) * q) / w;
    const grad = len3((ga * k0) / k, (gb * k0) / k, o / k / this.cap);
    return (k - 1) / Math.max(grad, 1e-6);
  }
  bone(x: number, y: number) {
    const s = (x - this.o[0]) * this.d[0] + (y - this.o[1]) * this.d[1];
    for (const [end, name] of this.bones) if (s < end) return name;
    return this.bones[this.bones.length - 1][1];
  }
}

/** Ellipsoid whose first radius points along `ang` (degrees, side plane), optionally yawed/rolled. */
export class Ellipsoid implements Shape {
  private m: number[];
  constructor(private c: V3, private r: V3, ang: number, private b: string, yaw = 0, roll = 0) {
    const [ca, sa] = [Math.cos((ang * Math.PI) / 180), Math.sin((ang * Math.PI) / 180)];
    const [cy, sy] = [Math.cos((yaw * Math.PI) / 180), Math.sin((yaw * Math.PI) / 180)];
    const [cr, sr] = [Math.cos((roll * Math.PI) / 180), Math.sin((roll * Math.PI) / 180)];
    // rows = local axes in world space: yaw swings axis 1 outward (+z), roll tips axis 2 outward
    const a1 = [ca * cy, sa * cy, sy];
    const n0 = [-sa, ca, 0];
    const z0 = [-ca * sy, -sa * sy, cy];
    const a2 = n0.map((v, i) => v * cr + z0[i] * sr);
    const a3 = n0.map((v, i) => -v * sr + z0[i] * cr);
    this.m = [...a1, ...a2, ...a3];
  }
  dist(x: number, y: number, z: number) {
    const dx = x - this.c[0], dy = y - this.c[1], dz = z - this.c[2];
    const m = this.m, r = this.r;
    const a = (m[0] * dx + m[1] * dy + m[2] * dz) / r[0];
    const b = (m[3] * dx + m[4] * dy + m[5] * dz) / r[1];
    const c = (m[6] * dx + m[7] * dy + m[8] * dz) / r[2];
    const k0 = len3(a, b, c);
    const k1 = len3(a / r[0], b / r[1], c / r[2]);
    return k1 < 1e-6 ? -Math.min(...r) : (k0 * (k0 - 1)) / k1;
  }
  bone() { return this.b; }
}

/** Tapered capsule. */
export class Capsule implements Shape {
  constructor(private a: V3, private e: V3, private ra: number, private rb: number, private b: string) {}
  dist(x: number, y: number, z: number) {
    const { a, e } = this;
    const bx = e[0] - a[0], by = e[1] - a[1], bz = e[2] - a[2];
    const px = x - a[0], py = y - a[1], pz = z - a[2];
    const h = Math.min(1, Math.max(0, (px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz)));
    return len3(px - bx * h, py - by * h, pz - bz * h) - (this.ra + (this.rb - this.ra) * h);
  }
  bone() { return this.b; }
}

/** A shallow surface crease (amp > 0) or raised cord such as a tendon or vein (amp < 0), drawn in side view. */
export interface Crease { pts: V2[]; sigma: number; amp: number; zMin?: number }

const len2 = (a: number, b: number) => Math.sqrt(a * a + b * b);
const len3 = (a: number, b: number, c: number) => Math.sqrt(a * a + b * b + c * c);

export type Op =
  | { op: 'add' | 'cut'; shape: Shape; k: number }
  | { op: 'crease'; crease: Crease };

const smin = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - (h * h * h * k) / 6;
};

const creaseAt = (c: Crease, x: number, y: number, z: number) => {
  let best = 1e9, along = 0;
  const n = c.pts.length - 1;
  for (let i = 0; i < n; i++) {
    const [ax, ay] = c.pts[i], [bx, by] = c.pts[i + 1];
    const dx = bx - ax, dy = by - ay;
    const h = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
    const d = len2(x - ax - dx * h, y - ay - dy * h);
    if (d < best) { best = d; along = (i + h) / n; }
  }
  if (best > c.sigma * 4) return 0;
  const ends = Math.min(1, along * 5, (1 - along) * 5);
  const zf = Math.min(1, Math.max(0, (z - (c.zMin ?? 0)) / 0.02));
  return c.amp * Math.exp(-((best / c.sigma) ** 2)) * ends * ends * (3 - 2 * ends) * zf;
};

/** Mirror-symmetric field: every op is defined on the z >= 0 half only. */
export class Field {
  constructor(private ops: Op[]) {}
  dist(x: number, y: number, zz: number) {
    const z = Math.abs(zz);
    let d = 1e3;
    for (const o of this.ops) {
      if (o.op === 'add') d = smin(d, o.shape.dist(x, y, z), o.k);
      else if (o.op === 'cut') d = -smin(-d, o.shape.dist(x, y, z), o.k);
      else if (o.op === 'crease' && Math.abs(d) < 0.05) d += creaseAt(o.crease, x, y, z);
    }
    return d;
  }
  private cells = new Map<number, Field>();
  /** The same field with every shape that cannot reach this 4 cm neighbourhood left out (much faster). */
  near(x: number, y: number, z: number): Field {
    const S = 0.04, q = (v: number) => Math.floor(v / S);
    const [i, j, k] = [q(x), q(y), q(Math.abs(z))];
    const key = (i + 512) * 1048576 + (j + 512) * 1024 + k;
    let f = this.cells.get(key);
    if (!f) this.cells.set(key, (f = this.cull((i + 0.5) * S, (j + 0.5) * S, (k + 0.5) * S, 0.05)));
    return f;
  }
  cull(x: number, y: number, z: number, rad: number): Field {
    // shapes further than the nearest one by more than the blend width cannot matter
    let min = 1e9;
    const d = this.ops.map((o) => {
      if (o.op === 'crease') return 0;
      const v = o.shape.dist(x, y, z);
      if (o.op === 'add') min = Math.min(min, v);
      return v;
    });
    return new Field(this.ops.filter((o, i) => {
      if (o.op === 'crease') {
        const m = o.crease.sigma * 4 + rad;
        const xs = o.crease.pts.map((p) => p[0]), ys = o.crease.pts.map((p) => p[1]);
        return x > Math.min(...xs) - m && x < Math.max(...xs) + m && y > Math.min(...ys) - m && y < Math.max(...ys) + m;
      }
      return o.op === 'cut' ? d[i] < rad * 2 + 0.03 : d[i] < min + 0.12 + rad * 3;
    }));
  }
  grad(x: number, y: number, z: number, h = 0.002): V3 {
    return [
      (this.dist(x + h, y, z) - this.dist(x - h, y, z)) / (2 * h),
      (this.dist(x, y + h, z) - this.dist(x, y - h, z)) / (2 * h),
      (this.dist(x, y, z + h) - this.dist(x, y, z - h)) / (2 * h),
    ];
  }
  bone(x: number, y: number, zz: number) {
    const z = Math.abs(zz);
    let best = 1e9, name = '';
    for (const o of this.ops) {
      if (o.op !== 'add') continue;
      const d = o.shape.dist(x, y, z);
      if (d < best) { best = d; name = o.shape.bone(x, y, z); }
    }
    return name;
  }
}
