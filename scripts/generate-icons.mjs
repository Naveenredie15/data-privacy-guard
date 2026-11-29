// Generates public/icon/{16,32,48,128}.png — a shield with a keyhole — with no
// dependencies. Run: node scripts/generate-icons.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
};

// Shield test in unit coordinates (0..1).
function inShield(x, y) {
  if (y < 0.1 || y > 0.94) return false;
  const half = y < 0.55 ? 0.38 : 0.38 * Math.sqrt(Math.max(0, 1 - ((y - 0.55) / 0.39) ** 2));
  return Math.abs(x - 0.5) <= half;
}
function inKeyhole(x, y) {
  const circle = (x - 0.5) ** 2 + (y - 0.42) ** 2 <= 0.085 ** 2;
  const stem = Math.abs(x - 0.5) <= 0.04 + (y - 0.42) * 0.12 && y >= 0.42 && y <= 0.68;
  return circle || stem;
}

function render(size) {
  const ss = 4; // supersampling
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let py = 0; py < size; py++) {
    raw[py * (size * 4 + 1)] = 0;
    for (let px = 0; px < size; px++) {
      let shield = 0;
      let hole = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const x = (px + (sx + 0.5) / ss) / size;
          const y = (py + (sy + 0.5) / ss) / size;
          if (inShield(x, y)) {
            if (inKeyhole(x, y)) hole++;
            else shield++;
          }
        }
      }
      const n = ss * ss;
      const a = (shield + hole) / n;
      // Emerald shield (#059669), white keyhole.
      const t = shield + hole === 0 ? 0 : hole / (shield + hole);
      const r = Math.round(5 + (255 - 5) * t);
      const g = Math.round(150 + (255 - 150) * t);
      const b = Math.round(105 + (255 - 105) * t);
      const o = py * (size * 4 + 1) + 1 + px * 4;
      raw[o] = r;
      raw[o + 1] = g;
      raw[o + 2] = b;
      raw[o + 3] = Math.round(a * 255);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync('public/icon', { recursive: true });
for (const size of [16, 32, 48, 128]) writeFileSync(`public/icon/${size}.png`, render(size));
process.stdout.write('icons written\n');
