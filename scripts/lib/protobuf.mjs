// AI Wrapped: a tiny schemaless protobuf reader, enough to pull known fields out of Antigravity's step blobs.
// pb(buf) gives { get(path), all(path), int(path), str(path), msg(path) }, where path is field numbers like '20.7'.

function varint(buf, p) {
  let v = 0, mul = 1, b;
  do {
    if (p >= buf.length) throw new Error('truncated varint');
    b = buf[p++]; v += (b & 0x7f) * mul; mul *= 128;
  } while (b & 0x80 && mul < 2 ** 70);
  return [v, p];
}

// Returns Map<field number, Array<value>>; a value is a Number (varint / fixed) or a Buffer (length-delimited).
export function decode(buf) {
  const out = new Map();
  let p = 0;
  while (p < buf.length) {
    let key; [key, p] = varint(buf, p);
    const f = Math.floor(key / 8), wt = key % 8;
    let v;
    if (wt === 0) [v, p] = varint(buf, p);
    else if (wt === 1) { if (p + 8 > buf.length) throw new Error('truncated'); v = Number(buf.readBigUInt64LE(p)); p += 8; }
    else if (wt === 2) { let n; [n, p] = varint(buf, p); if (p + n > buf.length) throw new Error('truncated'); v = buf.subarray(p, p + n); p += n; }
    else if (wt === 5) { if (p + 4 > buf.length) throw new Error('truncated'); v = buf.readUInt32LE(p); p += 4; }
    else throw new Error('unsupported wire type ' + wt);
    if (!f) throw new Error('field 0');
    (out.get(f) || out.set(f, []).get(f)).push(v);
  }
  return out;
}

const tryDecode = b => { try { return Buffer.isBuffer(b) && b.length ? decode(b) : null; } catch { return null; } };

export function pb(buf) {
  const root = tryDecode(Buffer.isBuffer(buf) ? buf : buf ? Buffer.from(buf) : null);
  // All values at a dotted path, walking into every repeated message on the way.
  const all = path => {
    let level = root ? [root] : [];
    const steps = String(path).split('.').map(Number);
    for (let i = 0; i < steps.length; i++) {
      const vals = level.flatMap(m => m.get(steps[i]) || []);
      if (i === steps.length - 1) return vals;
      level = vals.map(tryDecode).filter(Boolean);
    }
    return [];
  };
  return {
    ok: !!root,
    all,
    get: path => all(path)[0],
    int: path => { const v = all(path)[0]; return typeof v === 'number' ? v : 0; },
    str: path => { const v = all(path)[0]; return Buffer.isBuffer(v) ? v.toString('utf8') : null; },
    strs: path => all(path).filter(Buffer.isBuffer).map(b => b.toString('utf8')),
    msg: path => pb(all(path)[0]),
    msgs: path => all(path).filter(Buffer.isBuffer).map(b => pb(b)),
  };
}

// Packed or unpacked repeated varints.
export function ints(values) {
  const out = [];
  for (const v of values) {
    if (typeof v === 'number') out.push(v);
    else if (Buffer.isBuffer(v)) { let p = 0; try { while (p < v.length) { let n; [n, p] = varint(v, p); out.push(n); } } catch {} }
  }
  return out;
}

// google.protobuf.Timestamp { 1: seconds, 2: nanos } -> epoch ms, or 0 when implausible.
export function tsMs(m) {
  if (!m || !m.ok) return 0;
  const s = m.int('1');
  if (!(s > 946684800 && s < 4102444800)) return 0;
  return s * 1000 + Math.floor(m.int('2') / 1e6);
}
