// Emoji segitiga hijau (naik) & merah (turun) untuk Top Spender.
// Discord tidak punya emoji segitiga hijau bawaan, jadi bot membuat gambarnya sendiri (PNG)
// lalu mengunggahnya sebagai application emoji (milik bot, bisa dipakai di server mana pun).
import { crc32, deflateSync } from 'node:zlib'

const SIZE = 128
const SS = 4 // supersampling per sumbu untuk tepi halus

function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body) >>> 0)
  return Buffer.concat([len, body, crc])
}

/** PNG segitiga sama kaki. up=true → mengarah ke atas. color = [r, g, b] */
export function trianglePng(up, [r, g, b]) {
  const top = 16, bottom = 112, left = 8, right = 120, mid = SIZE / 2
  // Titik di dalam segitiga? (koordinat untuk versi "naik"; versi "turun" dibalik vertikal)
  const inside = (x, y) => {
    if (!up) y = SIZE - y
    if (y < top || y > bottom) return false
    const half = ((y - top) / (bottom - top)) * ((right - left) / 2)
    return x >= mid - half && x <= mid + half
  }
  const raw = Buffer.alloc((SIZE * 4 + 1) * SIZE)
  for (let y = 0; y < SIZE; y++) {
    const row = y * (SIZE * 4 + 1)
    raw[row] = 0 // filter: none
    for (let x = 0; x < SIZE; x++) {
      let hit = 0
      for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
        if (inside(x + (sx + 0.5) / SS, y + (sy + 0.5) / SS)) hit++
      }
      const o = row + 1 + x * 4
      raw[o] = r; raw[o + 1] = g; raw[o + 2] = b
      raw[o + 3] = Math.round((hit / (SS * SS)) * 255)
    }
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(SIZE, 0)
  ihdr.writeUInt32BE(SIZE, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

const SPECS = {
  up: { name: 'spender_naik', png: () => trianglePng(true, [35, 209, 96]) },
  down: { name: 'spender_turun', png: () => trianglePng(false, [242, 63, 67]) },
}

/** Pastikan emoji ada di aplikasi bot. Return { up, down } berupa teks <:nama:id>, atau fallback ▲ ▼ kalau gagal. */
export async function ensureTrendEmojis(client) {
  const out = { up: '▲', down: '▼' }
  try {
    const existing = await client.application.emojis.fetch()
    for (const [key, spec] of Object.entries(SPECS)) {
      let emoji = existing.find((e) => e.name === spec.name)
      if (!emoji) {
        emoji = await client.application.emojis.create({ attachment: spec.png(), name: spec.name })
        console.log(`🏆 Emoji ${spec.name} dibuat.`)
      }
      out[key] = emoji.toString()
    }
  } catch (e) {
    console.warn('⚠️  Emoji panah Top Spender gagal dibuat, pakai ▲ ▼ biasa:', e.message)
  }
  return out
}
