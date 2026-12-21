// Pengumuman dari website (menu Announce) → Discord: #indo-chat & #cek-topup (ANNOUNCE_CHANNEL_IDS), dengan tag @everyone.
import { claimAnnouncement, downloadAnnounceImage, listWaitingAnnouncements, updateAnnouncement, watchAnnouncements } from './dashboard.js'

let client
let channelIds = []
const busy = new Set() // id pengumuman yang sedang diproses

/** Hapus @everyone / @here dari teks (bot menambahkannya sendiri di baris pertama) */
const stripMentions = (s) => String(s || '').replace(/@(everyone|here)\b/gi, '').replace(/[ \t]+\n/g, '\n').replace(/^\s*\n/, '').trim()
const compose = (text, everyone) => `${everyone ? '@everyone\n' : ''}${stripMentions(text)}`.slice(0, 2000)

async function doSend(row) {
  const images = []
  for (const path of row.images || []) {
    try { images.push(await downloadAnnounceImage(path)) } catch (err) { console.error('Gambar pengumuman gagal diunduh:', err.message) }
  }
  const results = []
  for (const channelId of channelIds) {
    try {
      const ch = await client.channels.fetch(channelId)
      const msg = await ch.send({
        content: compose(row.message, row.mention_everyone),
        files: images.map((f) => ({ attachment: f.buffer, name: f.name })),
        allowedMentions: { parse: row.mention_everyone ? ['everyone'] : [] },
      })
      results.push({ channel_id: channelId, channel_name: ch.name, lang: 'id', ok: true, message_id: msg.id, url: msg.url })
    } catch (err) {
      results.push({ channel_id: channelId, lang: 'id', ok: false, error: err.message })
      console.error(`Pengumuman gagal ke ${channelId}:`, err.message)
    }
  }
  const okCount = results.filter((r) => r.ok).length
  const status = okCount === results.length && okCount > 0 ? 'sent' : okCount > 0 ? 'partial' : 'failed'
  const lostImages = (row.images || []).length - images.length
  await updateAnnouncement(row.id, {
    status, results, sent_at: new Date().toISOString(),
    error: status === 'failed' ? 'Tidak ada channel yang berhasil dikirimi' : lostImages ? `${lostImages} gambar gagal diunduh` : null,
  })
  console.log(`📣 Pengumuman dari website terkirim ke ${okCount}/${results.length} channel`)
}

async function handle(row) {
  if (busy.has(row.id)) return
  busy.add(row.id)
  try {
    if (row.status === 'translate') {
      // Fitur terjemahan sudah dihapus: permintaan lama dikembalikan jadi draft
      await updateAnnouncement(row.id, { status: 'draft', error: null }, 'translate')
    } else if (row.status === 'pending') {
      const claimed = await claimAnnouncement(row.id, 'pending', 'sending') // cegah kirim dobel
      if (claimed) await doSend(claimed)
    }
  } catch (err) {
    console.error('Pengumuman gagal:', err.message)
    await updateAnnouncement(row.id, { status: 'failed', error: err.message }, 'sending').catch(() => {})
  } finally {
    busy.delete(row.id)
  }
}

export async function initBroadcast(discordClient, ids) {
  client = discordClient
  channelIds = ids
  watchAnnouncements(handle)
  for (const row of await listWaitingAnnouncements()) {
    if (row.status === 'sending') {
      // Bot mati di tengah pengiriman: jangan kirim ulang otomatis (bisa dobel), biar owner yang cek
      await updateAnnouncement(row.id, { status: 'failed', error: 'Bot restart saat mengirim. Cek channel Discord, lalu kirim ulang kalau perlu.' }).catch(() => {})
    } else await handle(row)
  }
  // Cadangan kalau realtime Supabase putus diam-diam: cek antrian berkala (klaim atomik, jadi tidak dobel)
  setInterval(async () => {
    for (const row of await listWaitingAnnouncements().catch(() => [])) if (!['sending'].includes(row.status)) handle(row)
  }, 30_000)
  console.log('📣 Announce dari website aktif (#indo-chat & #cek-topup)')
}
