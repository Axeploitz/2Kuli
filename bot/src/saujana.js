// Top Spender Saujana: website (menu Saujana) mengolah CSV "Sales Of Goods" → top 5 spender,
// bot mencari akun Discord + membuat kartu profil Roblox, lalu mengirim ke #top-spender-saujana.
import { fileURLToPath } from 'node:url'
import { GlobalFonts, createCanvas, loadImage } from '@napi-rs/canvas'
import { profileCardData } from './roblox.js'
import {
  addMajestyMembers, claimSaujana, discordIdsForRoblox, downloadSaujanaCard, listWaitingSaujana, updateSaujana, uploadSaujanaCard, watchSaujana,
} from './dashboard.js'

export const SAUJANA_CHANNEL_ID = process.env.SAUJANA_CHANNEL_ID || '1570303482831970325' // #top-spender-saujana

const THANKS = 'Thank you for your incredible support and generosity. Your contributions mean so much to us and help make Saujana even better. We truly appreciate every single one of you! ❤️'
const CLOSING = [
  '# TOP SPENDER SAUJANA 💖',
  'Leaderboard Top Spender Saujana akan diperbarui setiap bulan. Terima kasih atas dukungan kalian! ❤️',
  'The Saujana Top Spender Leaderboard will be updated every month. Thank you for your support! ❤️',
  '```Data diambil dari laporan Sales Of Goods komunitas.```',
  "```Data is sourced from the community's Sales Of Goods reports.```",
].join('\n')

export const TICKET_CHANNEL_ID = process.env.SAUJANA_TICKET_CHANNEL_ID || '1407395440181117099' // #【🎫】open-ticket
const MAJESTY = [
  '====================',
  '',
  '# THE TOP 5 SPENDERS CAN CLAIM AN EXCLUSIVE **MAJESTY BADGE!**',
  `*please text <#${TICKET_CHANNEL_ID}>  to claim yours!*`,
  '',
  '```BADGE KHUSUS MAJESTY AKAN DIPERBARUI SETIAP BULAN (THE EXCLUSIVE MAJESTY BADGE UPDATE EVERY MONTH)',
  'EXCLUSIVE BENEFITS :',
  '- MAJESTY Join Notification',
  '- MAJESTY Custom Profile tag',
  '- MAJESTY Chat Tag',
  '- MAJESTY Tag',
  '- MAJESTY Overhead```',
].join('\n')

const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
/** "NOV - DEC 2026" dari tanggal rentang leaderboard (YYYY-MM-DD) */
export function periodHeading(row) {
  const a = row.source?.date_from, b = row.source?.date_to
  if (!a || !b) return String(row.period || '').toUpperCase()
  const [ya, ma] = a.split('-').map(Number), [yb, mb] = b.split('-').map(Number)
  if (ya === yb && ma === mb) return `${MON[ma - 1]} ${ya}`
  return ya === yb ? `${MON[ma - 1]} - ${MON[mb - 1]} ${yb}` : `${MON[ma - 1]} ${ya} - ${MON[mb - 1]} ${yb}`
}
export const headerMessage = (row) => `@everyone\n# 🔊 TOP SPENDER PERIODE ${periodHeading(row)}`

/**
 * Daftar MAJESTY MEMBER (paling bawah): yang pernah masuk TOP 5, dengan spending periode ini kalau ada.
 * Dipecah jadi beberapa pesan kalau lebih dari 2000 karakter.
 */
export function majestyMessages(row) {
  const list = [...(row.majesty || [])].sort((a, b) => (b.total || 0) - (a.total || 0) || (b.since_total || 0) - (a.since_total || 0))
  if (!list.length) return []
  const period = periodHeading(row)
  const head = ['====================', '', '# 👑 MAJESTY MEMBER']
  // Spending periode terbaru; kalau periode ini tidak spend, spending saat masuk TOP 5 (periode "since")
  const lines = list.map((m) => {
    // Tag Discord + (username Roblox); tanpa Discord cukup @username Roblox
    const tag = m.discord_id ? `<@${m.discord_id}>${m.name ? ` (${m.name})` : ''}` : `@${m.name || m.roblox_id}`
    if (m.total > 0) return `- ${tag} · **${fmt(m.total)} Robux** · ${period}`
    if (m.since_total > 0) return `- ${tag} · **${fmt(m.since_total)} Robux** · ${m.since || '-'}`
    return `- ${tag}${m.since ? ` · ${m.since}` : ''}`
  })
  const out = []
  let cur = head.join('\n')
  for (const l of lines) {
    if ((cur + '\n' + l).length > 1990) { out.push(cur); cur = l } else cur += '\n' + l
  }
  out.push(cur)
  return out
}

const fmt = (n) => Number(n || 0).toLocaleString('de-DE') // 16755 → 16.755
const tagOf = (e) => (e.discord_id ? `<@${e.discord_id}>` : `@${e.name || e.roblox_id}`)

export function entryMessage(e) {
  return `${e.rank > 1 ? '=================================\n\n' : ''}# TOP ${e.rank} ${tagOf(e)} 💖\n\`\`\`${THANKS}\`\`\`\n**TOTAL : ${fmt(e.total)} Robux**`
}

// ---------- Kartu profil (mirip halaman profil Roblox) ----------
const FONT_DIR = fileURLToPath(new URL('../assets/fonts/', import.meta.url))
GlobalFonts.registerFromPath(FONT_DIR + 'Inter-Regular.ttf', 'InterR')
GlobalFonts.registerFromPath(FONT_DIR + 'Inter-SemiBold.ttf', 'InterSB')
GlobalFonts.registerFromPath(FONT_DIR + 'Inter-Bold.ttf', 'InterB')

async function img(url) {
  if (!url) return null
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(15_000) })
    return res.ok ? await loadImage(Buffer.from(await res.arrayBuffer())) : null
  } catch { return null }
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
}

function fitText(ctx, text, maxW) {
  let t = String(text)
  if (ctx.measureText(t).width <= maxW) return t
  while (t.length > 1 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1)
  return t + '…'
}

function pill(ctx, x, y, text, { bg = '#25262b', fg = '#e6e7ea', font = '26px InterSB', padX = 22, h = 50 } = {}) {
  ctx.font = font
  const w = ctx.measureText(text).width + padX * 2
  roundRect(ctx, x, y, w, h, h / 2)
  ctx.fillStyle = bg
  ctx.fill()
  ctx.fillStyle = fg
  ctx.textBaseline = 'middle'
  ctx.fillText(text, x + padX, y + h / 2 + 1)
  return w
}

const CARD_STYLE = 2 // naikkan kalau desain kartu berubah → kartu lama dibuat ulang

export async function renderCard(entry, period) {
  const W = 1600, H = 700
  const p = await profileCardData(entry.roblox_id)
  const [avatar, head, bg] = await Promise.all([img(p.avatar), img(p.headshot), img(p.background)])
  const canvas = createCanvas(W, H)
  const ctx = canvas.getContext('2d')

  ctx.fillStyle = '#121316'
  ctx.fillRect(0, 0, W, H)

  // Banner = background profil Roblox milik pemain (kalau tidak pasang, panel polos seperti di Roblox)
  const B = { x: 16, y: 14, w: W - 32, h: 436 }
  ctx.save()
  roundRect(ctx, B.x, B.y, B.w, B.h, 18)
  ctx.clip()
  ctx.fillStyle = '#232527'
  ctx.fillRect(B.x, B.y, B.w, B.h)
  if (bg) {
    // Isi penuh lebar banner, potong atas-bawah di tengah (seperti tampilan profil Roblox)
    const scale = Math.max(B.w / bg.width, B.h / bg.height)
    const w = bg.width * scale, h = bg.height * scale
    ctx.drawImage(bg, B.x + (B.w - w) / 2, B.y + (B.h - h) / 2, w, h)
  }
  if (avatar) {
    const s = 470
    ctx.drawImage(avatar, W / 2 - s / 2, B.y + B.h - s + 30, s, s)
  }
  ctx.restore()
  // Tombol "3D" di pojok kanan atas, seperti di Roblox
  roundRect(ctx, B.x + B.w - 92, B.y + 22, 70, 62, 12)
  ctx.fillStyle = 'rgba(30,31,35,0.55)'
  ctx.fill()
  ctx.fillStyle = '#ffffff'
  ctx.font = '28px InterSB'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText('3D', B.x + B.w - 57, B.y + 54)
  ctx.textAlign = 'left'

  // Foto kepala (lingkaran)
  const cx = 112, cy = 520, r = 92
  ctx.beginPath()
  ctx.arc(cx, cy, r + 8, 0, Math.PI * 2)
  ctx.fillStyle = '#121316'
  ctx.fill()
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.fillStyle = '#2b2d33'
  ctx.fill()
  if (head) {
    ctx.save()
    ctx.beginPath()
    ctx.arc(cx, cy, r, 0, Math.PI * 2)
    ctx.clip()
    ctx.drawImage(head, cx - r, cy - r, r * 2, r * 2)
    ctx.restore()
  }
  ctx.lineWidth = 6
  ctx.strokeStyle = '#393b3d'
  ctx.beginPath()
  ctx.arc(cx, cy, r + 2, 0, Math.PI * 2)
  ctx.stroke()

  // Nama
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = '#ffffff'
  ctx.font = '46px InterB'
  ctx.fillText(fitText(ctx, p.displayName || p.name, 760), 232, 516)
  ctx.fillStyle = '#c3c6cc'
  ctx.font = '28px InterR'
  ctx.fillText(fitText(ctx, `@${p.name}`, 760), 232, 558)

  // Teman / follower
  let x = 16
  const stats = [
    p.friends != null && `${fmt(p.friends)} Friends`,
    p.followers != null && `${fmt(p.followers)} ${p.followers === 1 ? 'Follower' : 'Followers'}`,
    p.following != null && `${fmt(p.following)} Following`,
  ].filter(Boolean)
  for (const s of stats) x += pill(ctx, x, 628, s) + 12

  // Kotak kanan: total Robux
  const R = { x: 1092, y: 474, w: 492, h: 96 }
  roundRect(ctx, R.x, R.y, R.w, R.h, 14)
  ctx.fillStyle = '#1a1b1f'
  ctx.fill()
  ctx.lineWidth = 2
  ctx.strokeStyle = '#2e3036'
  ctx.stroke()
  ctx.fillStyle = '#ffffff'
  ctx.font = '28px InterB'
  ctx.fillText(fitText(ctx, `TOP ${entry.rank} SPENDER SAUJANA`, R.w - 44), R.x + 22, R.y + 42)
  ctx.fillStyle = '#c3c6cc'
  ctx.font = '24px InterR'
  ctx.fillText(fitText(ctx, period ? `Periode ${period}` : 'Sales Of Goods', R.w - 44), R.x + 22, R.y + 76)

  roundRect(ctx, R.x, 592, R.w, 58, 12)
  ctx.fillStyle = '#335fff'
  ctx.fill()
  ctx.fillStyle = '#ffffff'
  ctx.font = '28px InterB'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(`TOTAL : ${fmt(entry.total)} Robux`, R.x + R.w / 2, 622)
  ctx.textAlign = 'left'

  return { buffer: canvas.toBuffer('image/png'), profile: p }
}

// ---------- Cari akun Discord dari nama Roblox ----------
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '')

async function findDiscord(guild, entry) {
  const want = [entry.name, entry.display_name].map(norm).filter((s) => s.length >= 3)
  const prefix = norm(String(entry.name || '').match(/^[A-Za-z]+/)?.[0])
  const queries = [...new Set([entry.query, entry.name, entry.display_name, prefix.length >= 4 && prefix].filter(Boolean).map((q) => String(q).trim()))]
  const found = new Map() // id → { id, username, global_name, nick, score, note? }

  for (const id of await discordIdsForRoblox(entry.roblox_id).catch(() => [])) {
    const m = await guild.members.fetch(id).catch(() => null)
    if (m) found.set(id, { ...memberInfo(m), score: 200, note: 'Pernah topup di 2Kuli dengan akun Roblox ini' })
  }
  for (const q of queries) {
    const list = await guild.members.search({ query: q.slice(0, 32), limit: 10 }).catch(() => null)
    for (const m of list?.values() || []) {
      if (found.has(m.id) || m.user.bot) continue
      const names = [m.user.username, m.user.globalName, m.nickname].map(norm).filter(Boolean)
      let score = 10
      if (names.some((n) => want.includes(n))) score = 100
      else if (names.some((n) => want.some((w) => n.length >= 4 && w.length >= 4 && (n.startsWith(w) || w.startsWith(n))))) score = 50
      else if (entry.query && names.some((n) => n.includes(norm(entry.query)))) score = 40
      found.set(m.id, { ...memberInfo(m), score })
    }
  }
  const candidates = [...found.values()].sort((a, b) => b.score - a.score).slice(0, 6)
  // ID Discord yang diisi manual oleh owner: ambil namanya supaya preview di website sama dengan Discord
  if (entry.discord_id && !candidates.some((c) => c.id === entry.discord_id)) {
    const m = await guild.members.fetch(entry.discord_id).catch(() => null)
    if (m) candidates.push({ ...memberInfo(m), score: 0, note: 'Diisi manual' })
    else {
      const u = await client.users.fetch(entry.discord_id).catch(() => null)
      candidates.push(u
        ? { id: u.id, username: u.username, global_name: u.globalName || null, nick: null, avatar: u.displayAvatarURL({ size: 64 }), score: 0, note: 'Diisi manual · tidak ada di server' }
        : { id: entry.discord_id, username: null, global_name: null, nick: null, missing: true, score: 0, note: 'Akun tidak ditemukan' })
    }
  }
  const top = candidates[0]
  const auto = top && top.score >= 100 && !(candidates[1]?.score >= top.score) ? top.id : null
  return { candidates, auto }
}

const memberInfo = (m) => ({ id: m.id, username: m.user.username, global_name: m.user.globalName || null, nick: m.nickname || null, avatar: m.displayAvatarURL({ size: 64 }) })

// ---------- Alur status ----------
let client
let guildId
const busy = new Set()

async function doResolve(row) {
  const guild = await client.guilds.fetch(guildId)
  const entries = []
  for (const e of row.entries || []) {
    const next = { ...e }
    // Kartu yang sudah ada tidak dibuat ulang (peringkat, total & periode tidak berubah), kecuali desainnya versi lama
    if (!e.card || e.card_style !== CARD_STYLE || e.card_rank !== e.rank) try {
      const { buffer, profile } = await renderCard(e, row.period)
      Object.assign(next, { name: profile.name, display_name: profile.displayName, headshot: profile.headshot })
      next.card = await uploadSaujanaCard(`saujana/${row.id}/${e.rank}-${e.roblox_id}.png`, buffer)
      next.card_v = Date.now()
      next.card_style = CARD_STYLE
      next.card_rank = e.rank
      delete next.card_error
    } catch (err) {
      next.card_error = err.message
      console.error(`Kartu Top Spender Saujana #${e.rank} gagal:`, err.message)
    }
    try {
      const { candidates, auto } = await findDiscord(guild, next)
      next.candidates = candidates
      // Pilihan owner tidak ditimpa; yang belum dipilih diisi otomatis kalau cocok persis
      if (next.discord_id === undefined) next.discord_id = auto
    } catch (err) {
      console.error(`Cari Discord #${e.rank} gagal:`, err.message)
    }
    delete next.query
    entries.push(next)
  }
  // Nama, warna nama & foto bot di server: dipakai preview Discord di website
  const me = await guild.members.fetchMe().catch(() => null)
  const bot = me
    ? { name: me.displayName, color: me.displayHexColor === '#000000' ? null : me.displayHexColor, avatar: me.displayAvatarURL({ size: 128 }) }
    : { name: client.user.displayName, color: null, avatar: client.user.displayAvatarURL({ size: 128 }) }
  const channel = await client.channels.fetch(SAUJANA_CHANNEL_ID).catch(() => null)
  const ticket = await client.channels.fetch(TICKET_CHANNEL_ID).catch(() => null)
  // Nama yang tampil untuk mention Majesty Member (preview website)
  const mentions = {}
  for (const m of row.majesty || []) {
    if (!m.discord_id) continue
    const mem = await guild.members.fetch(m.discord_id).catch(() => null)
    const u = mem ? null : await client.users.fetch(m.discord_id).catch(() => null)
    mentions[m.discord_id] = mem ? mem.displayName : u ? (u.globalName || u.username) : null
  }
  const source = { ...(row.source || {}), bot, channel_name: channel?.name || 'top-spender-saujana', channels: { [TICKET_CHANNEL_ID]: ticket?.name || 'open-ticket' }, mentions }
  await updateSaujana(row.id, { entries, source, status: 'draft', error: null }, 'resolving')
  console.log(`🏆 Top Spender Saujana siap dicek di website (${entries.length} akun)`)
}

async function doSend(row) {
  const ch = await client.channels.fetch(SAUJANA_CHANNEL_ID)
  const results = []
  const entries = [...(row.entries || [])].sort((a, b) => a.rank - b.rank)
  // Urutan: judul periode + @everyone → TOP 1–5 (+ kartu) → penutup → MAJESTY BADGE.
  // rank di results: -1 judul, 1–5 TOP, 0 penutup, 100 MAJESTY
  const steps = [
    { rank: -1, send: () => ({ content: headerMessage(row), allowedMentions: { parse: ['everyone'] } }) },
    ...entries.map((e) => ({
      rank: e.rank,
      send: async () => {
        let card
        try { card = e.card && e.card_style === CARD_STYLE && e.card_rank === e.rank ? await downloadSaujanaCard(e.card) : null } catch { card = null }
        if (!card) card = (await renderCard(e, row.period)).buffer
        return {
          content: entryMessage(e),
          files: [{ attachment: card, name: `top-${e.rank}-${e.name || e.roblox_id}.png` }],
          allowedMentions: { parse: [], users: e.discord_id ? [e.discord_id] : [] },
        }
      },
    })),
    { rank: 0, send: () => ({ content: CLOSING, allowedMentions: { parse: [] } }) },
    { rank: 100, send: () => ({ content: MAJESTY, allowedMentions: { parse: [] } }) },
    // Daftar Majesty Member: mention tampil tapi tidak mem-ping
    ...majestyMessages(row).map((content, i) => ({ rank: 200 + i, send: () => ({ content, allowedMentions: { parse: [] } }) })),
  ]
  let failed = false
  for (const step of steps) {
    try {
      const msg = await ch.send(await step.send())
      results.push({ rank: step.rank, ok: true, message_id: msg.id, url: msg.url })
    } catch (err) {
      results.push({ rank: step.rank, ok: false, error: err.message })
      failed = true
      break // jangan lanjut supaya urutan pesan tidak loncat
    }
  }
  const okCount = results.filter((r) => r.ok).length
  const status = !failed ? 'sent' : okCount ? 'partial' : 'failed'
  // TOP 5 yang sudah diumumkan → Majesty Member (periode berikutnya tidak diumumkan lagi)
  const announced = entries.filter((e) => results.some((r) => r.rank === e.rank && r.ok))
  await addMajestyMembers(announced.map((e) => ({
    roblox_id: String(e.roblox_id), name: e.name || null, display_name: e.display_name || null, discord_id: e.discord_id || null,
    since: periodHeading(row), rank: e.rank, total: e.total, leaderboard_id: row.id,
  }))).catch((err) => console.error('Gagal menyimpan Majesty Member:', err.message))
  await updateSaujana(row.id, {
    status, results, sent_at: new Date().toISOString(),
    error: failed ? results.find((r) => !r.ok)?.error || 'Gagal mengirim' : null,
  })
  console.log(`🏆 Top Spender Saujana terkirim: ${okCount}/${steps.length} pesan (${status})`)
}

/**
 * Perbarui pesan yang sudah terkirim (tombol "Perbarui pesan di Discord" di website):
 * isi pesan disusun ulang dari data terbaru lalu di-edit lewat message_id di results.
 * Pesan yang isinya sudah sama tidak disentuh. Edit tidak mem-ping siapa pun.
 */
async function doEdit(row) {
  const ch = await client.channels.fetch(SAUJANA_CHANNEL_ID)
  const entries = Object.fromEntries((row.entries || []).map((e) => [e.rank, e]))
  const majestyParts = majestyMessages(row)
  const contentFor = (rank) => {
    if (rank === -1) return headerMessage(row)
    if (rank === 0) return CLOSING
    if (rank === 100) return MAJESTY
    if (rank >= 200) return majestyParts[rank - 200] ?? null
    return entries[rank] ? entryMessage(entries[rank]) : null
  }
  const results = [...(row.results || [])]
  const log = []
  for (const r of results.filter((x) => x.ok && x.message_id)) {
    const content = contentFor(r.rank)
    if (content == null) continue
    try {
      const msg = await ch.messages.fetch(r.message_id)
      if (msg.content === content) continue
      await msg.edit({ content, allowedMentions: { parse: [] } })
      log.push({ rank: r.rank, ok: true })
    } catch (err) {
      log.push({ rank: r.rank, ok: false, error: err.code === 10008 ? 'Pesan sudah dihapus di Discord' : err.message })
    }
  }
  // Daftar Majesty Member jadi lebih panjang → sisa pesannya dikirim di bawah
  for (let i = 0; i < majestyParts.length; i++) {
    if (results.some((x) => x.rank === 200 + i && x.ok)) continue
    try {
      const msg = await ch.send({ content: majestyParts[i], allowedMentions: { parse: [] } })
      results.push({ rank: 200 + i, ok: true, message_id: msg.id, url: msg.url })
      log.push({ rank: 200 + i, ok: true, sent: true })
    } catch (err) {
      log.push({ rank: 200 + i, ok: false, error: err.message })
    }
  }
  const failed = log.filter((x) => !x.ok)
  await updateSaujana(row.id, {
    results,
    source: { ...(row.source || {}), edited_at: new Date().toISOString(), edit_log: log },
    error: failed.length ? `Sebagian pesan gagal diperbarui: ${failed.map((x) => x.error).join('; ')}` : null,
  })
  console.log(`✏️ Top Spender Saujana: ${log.filter((x) => x.ok).length} pesan diperbarui${failed.length ? `, ${failed.length} gagal` : ''}`)
}

const wantsEdit = (row) => ['sent', 'partial'].includes(row.status) && row.source?.edit_request
  && (!row.source.edited_at || row.source.edit_request > row.source.edited_at)

async function handle(row) {
  if (busy.has(row.id)) return
  busy.add(row.id)
  try {
    if (row.status === 'resolve') {
      const claimed = await claimSaujana(row.id, 'resolve', 'resolving')
      if (claimed) await doResolve(claimed)
    } else if (row.status === 'pending') {
      const claimed = await claimSaujana(row.id, 'pending', 'sending')
      if (claimed) await doSend(claimed)
    } else if (wantsEdit(row)) {
      await doEdit(row)
    }
  } catch (err) {
    console.error('Top Spender Saujana gagal:', err.message)
    if (row.status === 'resolve') await updateSaujana(row.id, { status: 'draft', error: `Gagal mencari data akun: ${err.message}` }, 'resolving').catch(() => {})
    else if (wantsEdit(row)) await updateSaujana(row.id, { source: { ...row.source, edited_at: new Date().toISOString() }, error: `Gagal memperbarui pesan: ${err.message}` }).catch(() => {})
    else await updateSaujana(row.id, { status: 'failed', error: err.message }, 'sending').catch(() => {})
  } finally {
    busy.delete(row.id)
  }
}

export async function initSaujana(discordClient, gid) {
  client = discordClient
  guildId = gid
  watchSaujana(handle)
  for (const row of await listWaitingSaujana()) {
    if (row.status === 'sending') {
      await updateSaujana(row.id, { status: 'failed', error: 'Bot restart saat mengirim. Cek channel Discord, lalu kirim ulang kalau perlu.' }).catch(() => {})
    } else if (row.status === 'resolving') {
      await updateSaujana(row.id, { status: 'resolve' }).catch(() => {})
      await handle({ ...row, status: 'resolve' })
    } else await handle(row)
  }
  // Cadangan kalau realtime Supabase putus diam-diam: cek antrian berkala (klaim atomik, jadi tidak dobel)
  setInterval(async () => {
    for (const row of await listWaitingSaujana().catch(() => [])) if (!['sending', 'resolving'].includes(row.status)) handle(row)
  }, 30_000)
  console.log('🏆 Top Spender Saujana dari website aktif (#top-spender-saujana)')
}
