// Temporary: puts a made-up note beside every picture of a video (H.264 or H.265), some of it zeros. beside.mjs <in> <out>
import { readFileSync, writeFileSync } from 'node:fs';
const [, , input, output] = process.argv;
const b = readFileSync(input);
const boxes = (from, to) => { const out = []; for (let at = from; at + 8 <= to;) { const size = b.readUInt32BE(at); if (size < 8) break; out.push({ type: b.toString('latin1', at + 4, at + 8), at, end: at + size }); at += size; } return out; };
const inside = (box, ...path) => path.reduce((x, t) => x && boxes(x.at + 8, x.end).find((c) => c.type === t), box);
const u32 = (n) => { const x = Buffer.alloc(4); x.writeUInt32BE(n); return x; };
const top = boxes(0, b.length), old = top.find((x) => x.type === 'moov'), first = top[0];
const chunks = [];
for (const trak of boxes(old.at + 8, old.end).filter((x) => x.type === 'trak')) {
  const hdlr = inside(trak, 'mdia', 'hdlr'), stbl = inside(trak, 'mdia', 'minf', 'stbl'), [stco, stsc, stsz, stsd] = ['stco', 'stsc', 'stsz', 'stsd'].map((t) => inside(stbl, t));
  const picture = b.toString('latin1', hdlr.at + 16, hdlr.at + 20) === 'vide' && b.toString('latin1', stsd.at + 20, stsd.at + 24);
  const one = b.readUInt32BE(stsz.at + 12), rows = b.readUInt32BE(stsc.at + 12), count = b.readUInt32BE(stco.at + 12);
  let sample = 0, row = 0;
  for (let i = 0; i < count; i++) {
    while (row + 1 < rows && b.readUInt32BE(stsc.at + 16 + (row + 1) * 12) <= i + 1) row++;
    const n = b.readUInt32BE(stsc.at + 20 + row * 12), start = b.readUInt32BE(stco.at + 16 + i * 4);
    chunks.push({ start, picture, sizes: one ? null : Array.from({ length: n }, (_, k) => [stsz.at + 20 + (sample + k) * 4 - old.at, b.readUInt32BE(stsz.at + 20 + (sample + k) * 4)]), at: stco.at + 16 + i * 4 - old.at });
    sample += n;
  }
}
chunks.sort((x, y) => x.start - y.start);
const moov = Buffer.from(b.subarray(old.at, old.end)); let at = first.end + 8, made = 0; const parts = []; const put = (x) => { parts.push(x); at += x.length; };
const note = (h265) => {
  const body = Buffer.concat([Buffer.from('NOTE made up by '), u32(0), u32(made++), Buffer.from('NOTE made up '), Buffer.from([0, 0, 1, 0, 0, 0, 64, 0, 0])]); const out = []; let zeros = 0;
  for (const v of body) { if (zeros > 1 && v < 4) { out.push(3); zeros = 0; } out.push(v); zeros = v ? 0 : zeros + 1; }
  const unit = Buffer.concat([Buffer.from(h265 ? [0x4e, 1] : [6]), Buffer.from([5, body.length]), Buffer.from(out), Buffer.from([0x80])]); return Buffer.concat([u32(unit.length), unit]);
};
chunks.forEach((c, i) => {
  moov.writeUInt32BE(at, c.at);
  if (!c.sizes) { const mdat = top.find((x) => x.type === 'mdat'); return put(b.subarray(c.start, chunks[i + 1]?.start ?? mdat.end)); }
  let from = c.start;
  for (const [where, size] of c.sizes) { const n = c.picture ? note(/^h/.test(c.picture)) : Buffer.alloc(0); if (c.picture) moov.writeUInt32BE(size + n.length, where); put(Buffer.concat([n, b.subarray(from, from + size)])); from += size; }
});
writeFileSync(output, Buffer.concat([b.subarray(0, first.end), u32(at - first.end), Buffer.from('mdat'), ...parts, moov]));
console.log(output.split('/').pop(), made, 'notes');
