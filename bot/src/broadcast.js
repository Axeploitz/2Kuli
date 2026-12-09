// Pengumuman dari website (menu Announce) → Discord.
// Versi Indonesia ke channel ANNOUNCE_CHANNEL_IDS, versi Inggris ke ANNOUNCE_CHANNEL_IDS_EN (#international-chat).
// Terjemahan: Claude (kalau ANTHROPIC_API_KEY diisi, sekaligus merapikan grammar), selain itu Google Translate.
import Anthropic from '@anthropic-ai/sdk'
import {
  claimAnnouncement, downloadAnnounceImage, listPromoCodeNames, listWaitingAnnouncements, updateAnnouncement, watchAnnouncements,
} from './dashboard.js'

const claude = process.env.ANTHROPIC_API_KEY ? new Anthropic() : null
const MAX_LEN = 1900

let client
let channels = { id: [], en: [] }
const busy = new Set() // id pengumuman yang sedang diproses

const SYSTEM = `You translate Discord announcements for "2Kuli", an Indonesian Roblox Robux top-up community, from Indonesian into natural, friendly English for the international members.

Rules:
- Output ONLY the English announcement text. No preface, no notes, no quotes around it.
- Fix spelling and grammar, and make it read like a native English speaker wrote it, but keep the meaning, tone, energy and length. Casual caps/hype is fine if the original uses it.
- Keep exactly as written: voucher/discount codes, numbers, percentages, prices (keep "Rp" amounts as they are), dates, emojis, URLs, Discord markdown (**bold**, *italic*, __underline__, ~~strike~~, > quotes, - lists, # headings), line breaks, and Discord tokens like <#123>, <@123>, <@&123>, <:name:123>.
- Do not add @everyone or @here; it is added automatically.
- "Robux", "Roblox", "2Kuli", "Via Payouts", "Via Username", "QRIS" stay unchanged.`

/** Hapus @everyone / @here dari teks (bot menambahkannya sendiri di baris pertama) */
const stripMentions = (s) => String(s || '').replace(/@(everyone|here)\b/gi, '').replace(/[ \t]+\n/g, '\n').replace(/^\s*\n/, '').trim()

async function translateClaude(text) {
  const res = await claude.beta.messages.create({
    model: 'claude-opus-5-5',
    max_tokens: 4000,
    output_config: { effort: 'low' },
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: SYSTEM,
    messages: [{ role: 'user', content: `<announcement>\n${text}\n</announcement>` }],
  })
  if (res.stop_reason === 'refusal') throw new Error('Claude menolak menerjemahkan')
  const out = res.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim()
  if (!out) throw new Error('Terjemahan kosong')
  return out.replace(/^<announcement>\s*|\s*<\/announcement>$/g, '').trim()
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Lindungi bagian yang tidak boleh diterjemahkan dengan {0}, {1}, ...:
 * mention/emoji/channel Discord, link, `kode`, kode voucher (huruf+angka mis. HEMAT20, atau yang terdaftar di menu Code).
 */
async function protect(text) {
  const codes = (await listPromoCodeNames().catch(() => [])).sort((a, b) => b.length - a.length).map(escapeRe)
  const parts = [
    '<[^>\\s]+>', 'https?://\\S+', '`[^`]+`', '(?:Rp|R\\$|IDR)\\s?\\d[\\d.,]*\\d',
    '\\b(?=[A-Za-z0-9_-]*\\d)(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]{3,20}\\b',
    ...(codes.length ? [`\\b(?:${codes.join('|')})\\b`] : []),
  ]
  const kept = []
  const masked = text.replace(new RegExp(parts.join('|'), 'g'), (m) => `{${kept.push(m) - 1}}`)
  return { masked, restore: (out) => out.replace(/\{\s*(\d+)\s*\}/g, (m, i) => kept[i] ?? m) }
}

async function translateGoogle(raw) {
  const { masked: text, restore } = await protect(raw)
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=id&tl=en&dt=t&q=${encodeURIComponent(text)}`
  const res = await fetch(url, { signal: AbortSignal.timeout(15000) })
  if (!res.ok) throw new Error(`Google Translate HTTP ${res.status}`)
  const data = await res.json()
  const out = (data?.[0] || []).map((p) => p?.[0] || '').join('').trim()
  if (!out) throw new Error('Terjemahan kosong')
  return restore(out)
}

/** return { text, translator } */
export async function translateToEnglish(text) {
  const clean = stripMentions(text)
  if (claude) {
    try {
      return { text: (await translateClaude(clean)).slice(0, MAX_LEN), translator: 'claude' }
    } catch (err) {
      if (err instanceof Anthropic.AuthenticationError) console.error('ANTHROPIC_API_KEY tidak valid, pakai Google Translate.')
      else console.error('Terjemahan Claude gagal, pakai Google Translate:', err.message)
    }
  }
  return { text: (await translateGoogle(clean)).slice(0, MAX_LEN), translator: 'google' }
}

const compose = (text, everyone) => `${everyone ? '@everyone\n' : ''}${stripMentions(text)}`.slice(0, 2000)

async function doTranslate(row) {
  const t = await translateToEnglish(row.message)
  // Hanya jadi draft kalau owner belum menekan Kirim / membatalkan
  await updateAnnouncement(row.id, { message_en: t.text, translator: t.translator, status: 'draft', error: null }, 'translate')
  console.log(`📝 Terjemahan pengumuman siap (${t.translator})`)
}

async function doSend(row) {
  let { message_en: en, translator } = row
  if (!en?.trim() && channels.en.length) {
    const t = await translateToEnglish(row.message)
    en = t.text
    translator = t.translator
  }
  const images = []
  for (const path of row.images || []) {
    try { images.push(await downloadAnnounceImage(path)) } catch (err) { console.error('Gambar pengumuman gagal diunduh:', err.message) }
  }
  const results = []
  for (const [lang, ids, text] of [['id', channels.id, row.message], ['en', channels.en, en]]) {
    for (const channelId of ids) {
      try {
        const ch = await client.channels.fetch(channelId)
        const msg = await ch.send({
          content: compose(text, row.mention_everyone),
          files: images.map((f) => ({ attachment: f.buffer, name: f.name })),
          allowedMentions: { parse: row.mention_everyone ? ['everyone'] : [] },
        })
        results.push({ channel_id: channelId, channel_name: ch.name, lang, ok: true, message_id: msg.id, url: msg.url })
      } catch (err) {
        results.push({ channel_id: channelId, lang, ok: false, error: err.message })
        console.error(`Pengumuman gagal ke ${channelId}:`, err.message)
      }
    }
  }
  const okCount = results.filter((r) => r.ok).length
  const status = okCount === results.length && okCount > 0 ? 'sent' : okCount > 0 ? 'partial' : 'failed'
  const lostImages = (row.images || []).length - images.length
  await updateAnnouncement(row.id, {
    status, results, message_en: en || null, translator: translator || null, sent_at: new Date().toISOString(),
    error: status === 'failed' ? 'Tidak ada channel yang berhasil dikirimi' : lostImages ? `${lostImages} gambar gagal diunduh` : null,
  })
  console.log(`📣 Pengumuman dari website terkirim ke ${okCount}/${results.length} channel`)
}

async function handle(row) {
  if (busy.has(row.id)) return
  busy.add(row.id)
  try {
    if (row.status === 'translate') {
      await doTranslate(row)
    } else if (row.status === 'pending') {
      const claimed = await claimAnnouncement(row.id, 'pending', 'sending') // cegah kirim dobel
      if (claimed) await doSend(claimed)
    }
  } catch (err) {
    console.error('Pengumuman gagal:', err.message)
    const failed = row.status === 'translate' ? 'draft' : 'failed'
    await updateAnnouncement(row.id, { status: failed, error: err.message }, row.status === 'translate' ? 'translate' : 'sending').catch(() => {})
  } finally {
    busy.delete(row.id)
  }
}

export async function initBroadcast(discordClient, { idChannels, enChannels }) {
  client = discordClient
  channels = { id: idChannels, en: enChannels }
  watchAnnouncements(handle)
  for (const row of await listWaitingAnnouncements()) {
    if (row.status === 'sending') {
      // Bot mati di tengah pengiriman: jangan kirim ulang otomatis (bisa dobel), biar owner yang cek
      await updateAnnouncement(row.id, { status: 'failed', error: 'Bot restart saat mengirim. Cek channel Discord, lalu kirim ulang kalau perlu.' }).catch(() => {})
    } else await handle(row)
  }
  console.log(`📣 Announce dari website aktif (terjemahan: ${claude ? 'Claude' : 'Google Translate'})`)
}
