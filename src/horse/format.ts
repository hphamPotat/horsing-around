/** Binary container shared by the baker and the viewer: u32 header length, JSON header, then raw arrays. */
type Arr = Int16Array | Uint8Array | Uint32Array | Int8Array;
const CTORS = { i16: Int16Array, u8: Uint8Array, u32: Uint32Array, i8: Int8Array };
type Kind = keyof typeof CTORS;
interface Entry { name: string; kind: Kind; offset: number; length: number }

/** positions are stored as int16 at this many units per metre */
export const POS_SCALE = 12000;

export function pack(arrays: Record<string, Arr>): Uint8Array {
  const entries: Entry[] = [];
  let offset = 0;
  for (const [name, a] of Object.entries(arrays)) {
    const kind = (Object.keys(CTORS) as Kind[]).find((k) => a instanceof CTORS[k])!;
    entries.push({ name, kind, offset, length: a.length });
    offset += Math.ceil(a.byteLength / 4) * 4;
  }
  let json = JSON.stringify(entries);
  while (json.length % 4) json += ' ';
  const head = new TextEncoder().encode(json);
  const out = new Uint8Array(4 + head.length + offset);
  new DataView(out.buffer).setUint32(0, head.length, true);
  out.set(head, 4);
  for (const e of entries) {
    const a = arrays[e.name];
    out.set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), 4 + head.length + e.offset);
  }
  return out;
}

export function unpack(buf: ArrayBuffer): Record<string, Arr> {
  const n = new DataView(buf).getUint32(0, true);
  const entries = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))) as Entry[];
  return Object.fromEntries(entries.map((e) => [e.name, new CTORS[e.kind](buf, 4 + n + e.offset, e.length)]));
}

/** points per hair lock */
export const LOCK_POINTS = 12;
