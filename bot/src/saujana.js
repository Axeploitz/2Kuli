// Top Spender Saujana: website (menu Saujana) mengolah CSV "Sales Of Goods" → top 5 spender,
// bot mencari akun Discord + membuat kartu profil Roblox, lalu mengirim ke #top-spender-saujana.
import { fileURLToPath } from 'node:url'
import { GlobalFonts, createCanvas, loadImage } from '@napi-rs/canvas'
import { profileCardData } from './roblox.js'
import {
  claimSaujana, discordIdsForRoblox, downloadSaujanaCard, listWaitingSaujana, updateSaujana, uploadSaujanaCard, watchSaujana,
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

const RANK_THEME = {
  1: ['#3b1d6e', '#7b3fe4', '#f2b84b'],
  2: ['#1d2f6e', '#3f7be4', '#c9d3e6'],
  3: ['#5a2a14', '#d26a2c', '#e8a374'],
  4: ['#14465a', '#2cb0d2', '#9be3f2'],
  5: ['#5a1440', '#d22c8a', '#f29bd0'],
}

export async function renderCard(entry, period) {
  const W = 1600, H = 700
  const p = await profileCardData(entry.roblox_id)
  const [avatar, head] = await Promise.all([img(p.avatar), img(p.headshot)])
  const [c1, c2, accent] = RANK_THEME[entry.rank] || RANK_THEME[5]
  const canvas = createCanvas(W, H)
  const ctx = canvas.getContext('2d')

  ctx.fillStyle = '#121316'
  ctx.fillRect(0, 0, W, H)

  // Banner
  const B = { x: 16, y: 14, w: W - 32, h: 436 }
  ctx.save()
  roundRect(ctx, B.x, B.y, B.w, B.h, 18)
  ctx.clip()
  const g = ctx.createLinearGradient(B.x, B.y, B.x + B.w, B.y + B.h)
  g.addColorStop(0, c1)
  g.addColorStop(0.55, c2)
  g.addColorStop(1, c1)
  ctx.fillStyle = g
  ctx.fillRect(B.x, B.y, B.w, B.h)
  const glow = ctx.createRadialGradient(W / 2, B.y + B.h * 0.65, 20, W / 2, B.y + B.h * 0.65, 520)
  glow.addColorStop(0, 'rgba(255,255,255,0.38)')
  glow.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = glow
  ctx.fillRect(B.x, B.y, B.w, B.h)
  // Teks besar samar di belakang avatar
  ctx.font = '170px InterB'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = 'rgba(255,255,255,0.10)'
  ctx.fillText('SAUJANA', W / 2, B.y + B.h / 2)
  ctx.textAlign = 'left'
  if (avatar) {
    const s = 470
    ctx.drawImage(avatar, W / 2 - s / 2, B.y + B.h - s + 40, s, s)
  }
  ctx.restore()
  // Label peringkat di banner
  pill(ctx, B.x + 28, B.y + 26, `TOP ${entry.rank}`, { bg: 'rgba(0,0,0,0.45)', fg: accent, font: '30px InterB', h: 56, padX: 26 })
  ctx.font = '26px InterSB'
  ctx.textAlign = 'right'
  ctx.textBaseline = 'top'
  ctx.fillStyle = 'rgba(255,255,255,0.85)'
  ctx.fillText('Top Spender Saujana', B.x + B.w - 30, B.y + 30)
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
  ctx.lineWidth = 5
  ctx.strokeStyle = accent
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
    // Kartu yang sudah ada tidak dibuat ulang (peringkat, total & periode tidak berubah)
    if (!e.card) try {
      const { buffer, profile } = await renderCard(e, row.period)
      Object.assign(next, { name: profile.name, display_name: profile.displayName, headshot: profile.headshot })
      next.card = await uploadSaujanaCard(`saujana/${row.id}/${e.rank}-${e.roblox_id}.png`, buffer)
      next.card_v = Date.now()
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
  const source = { ...(row.source || {}), bot, channel_name: channel?.name || 'top-spender-saujana' }
  await updateSaujana(row.id, { entries, source, status: 'draft', error: null }, 'resolving')
  console.log(`🏆 Top Spender Saujana siap dicek di website (${entries.length} akun)`)
}

async function doSend(row) {
  const ch = await client.channels.fetch(SAUJANA_CHANNEL_ID)
  const results = []
  const entries = [...(row.entries || [])].sort((a, b) => a.rank - b.rank)
  let failed = false
  for (const e of entries) {
    try {
      let card
      try { card = e.card ? await downloadSaujanaCard(e.card) : null } catch { card = null }
      if (!card) card = (await renderCard(e, row.period)).buffer
      const msg = await ch.send({
        content: entryMessage(e),
        files: [{ attachment: card, name: `top-${e.rank}-${e.name || e.roblox_id}.png` }],
        allowedMentions: { parse: [], users: e.discord_id ? [e.discord_id] : [] },
      })
      results.push({ rank: e.rank, ok: true, message_id: msg.id, url: msg.url })
    } catch (err) {
      results.push({ rank: e.rank, ok: false, error: err.message })
      failed = true
      break // jangan lanjut supaya urutan TOP tidak loncat
    }
  }
  if (!failed) {
    try {
      const msg = await ch.send({ content: CLOSING, allowedMentions: { parse: [] } })
      results.push({ rank: 0, ok: true, message_id: msg.id, url: msg.url })
    } catch (err) {
      results.push({ rank: 0, ok: false, error: err.message })
      failed = true
    }
  }
  const okCount = results.filter((r) => r.ok).length
  const status = !failed ? 'sent' : okCount ? 'partial' : 'failed'
  await updateSaujana(row.id, {
    status, results, sent_at: new Date().toISOString(),
    error: failed ? results.find((r) => !r.ok)?.error || 'Gagal mengirim' : null,
  })
  console.log(`🏆 Top Spender Saujana terkirim: ${okCount} pesan (${status})`)
}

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
    }
  } catch (err) {
    console.error('Top Spender Saujana gagal:', err.message)
    if (row.status === 'resolve') await updateSaujana(row.id, { status: 'draft', error: `Gagal mencari data akun: ${err.message}` }, 'resolving').catch(() => {})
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
  console.log('🏆 Top Spender Saujana dari website aktif (#top-spender-saujana)')
}
