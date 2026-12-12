// Papan peringkat Top Spender Robux di Discord.
// Satu pesan (Components V2) di channel TOP_SPENDER_CHANNEL_ID yang diedit otomatis setiap ada transaksi
// baru / diubah / dihapus (realtime Supabase), plus refresh berkala sebagai cadangan.
import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, MessageFlags, SectionBuilder,
  SeparatorBuilder, SeparatorSpacingSize, TextDisplayBuilder, ThumbnailBuilder,
} from 'discord.js'
import { dashboardEnabled, getSetting, listSpenderRows, setBuyerDiscordId, setSetting, watchAllTransactions } from './dashboard.js'
import { headshots } from './roblox.js'
import { ensureTrendEmojis } from './trend-emoji.js'

const CHANNEL_ID = process.env.TOP_SPENDER_CHANNEL_ID || '1578681616153452595'
const STATE_KEY = 'top_spender'
const LIMIT = 20
const GOLD = 0xf5c542
const DEBOUNCE_MS = 3000
const SAFETY_REFRESH_MS = 10 * 60_000

const PODIUM = [{ medal: '🥇' }, { medal: '🥈' }, { medal: '🥉' }]
let trend = { up: '▲', down: '▼' } // diganti emoji segitiga hijau / merah saat bot siap

let client
let guildId
let ticketUrl
let state = null // { channelId, messageId, ranks, prevRanks, orderSig, sig }
let latest = null // { ranking, at } hasil hitung terakhir, untuk tombol "Cek peringkat saya"
const triedUsernames = new Set() // username Discord dari catatan tiket yang sudah dicari (cocok / tidak)

const rp = (n) => 'Rp' + Math.round(n).toLocaleString('id-ID')
const pad = (n) => String(n).padStart(2, '0')
const robloxKey = (r) => (r.buyer_user_id ? `id:${r.buyer_user_id}` : `u:${String(r.buyer_username).toLowerCase()}`)
const escapeMd = (s) => String(s ?? '').replace(/([\\*_`~|>#\-\[\]()])/g, '\\$1')

// ---------- Hitung peringkat ----------

/**
 * Kelompokkan per orang: per akun Discord kalau diketahui, kalau tidak per akun Roblox.
 * Transaksi lama tanpa ID Discord ikut ke pemilik akun Roblox yang sama (kalau pernah tercatat).
 */
function rank(rows) {
  const robloxToDiscord = new Map()
  for (const r of rows) if (r.buyer_discord_id) robloxToDiscord.set(robloxKey(r), r.buyer_discord_id)

  const groups = new Map()
  for (const r of rows) {
    const discordId = r.buyer_discord_id || robloxToDiscord.get(robloxKey(r)) || null
    const key = discordId ? `d:${discordId}` : `r:${robloxKey(r)}`
    const g = groups.get(key) || { key, discordId, amount: 0, robux: 0, count: 0, last: null, accounts: new Map() }
    g.amount += Number(r.amount) || 0
    g.robux += Number(r.robux) || 0
    g.count += 1
    if (!g.last || r.created_at > g.last) g.last = r.created_at
    const rk = robloxKey(r)
    const a = g.accounts.get(rk) || { id: r.buyer_user_id, name: r.buyer_username, display: r.buyer_display_name, robux: 0 }
    a.robux += Number(r.robux) || 0
    if (r.buyer_display_name) a.display = r.buyer_display_name
    a.name = r.buyer_username
    g.accounts.set(rk, a)
    groups.set(key, g)
  }
  const list = [...groups.values()].map((g) => {
    const main = [...g.accounts.values()].sort((a, b) => b.robux - a.robux)[0]
    return { ...g, main, extraAccounts: g.accounts.size - 1 }
  })
  // Urut total belanja (Rupiah), lalu Robux, lalu yang lebih dulu mencapai (transaksi terakhir lebih awal)
  list.sort((a, b) => b.amount - a.amount || b.robux - a.robux || String(a.last).localeCompare(String(b.last)))
  list.forEach((g, i) => { g.rank = i + 1 })
  return list
}

/** Cocokkan transaksi lama (sebelum ada kolom buyer_discord_id) ke member Discord lewat username di catatan tiket */
async function backfillDiscordIds(rows) {
  const guild = client.guilds.cache.get(guildId)
  if (!guild) return
  const known = new Set(rows.filter((r) => r.buyer_discord_id).map(robloxKey))
  const pending = new Map() // username → [txId]
  for (const r of rows) {
    if (r.buyer_discord_id || known.has(robloxKey(r)) || !r.source_ref?.startsWith('discord:')) continue
    const m = /Tiket Discord #\S+ · ([a-z0-9_.]{2,32})\s*$/i.exec(r.notes || '')
    if (!m || triedUsernames.has(m[1].toLowerCase())) continue
    const list = pending.get(m[1].toLowerCase()) || []
    list.push(r)
    pending.set(m[1].toLowerCase(), list)
  }
  for (const [username, txs] of pending) {
    triedUsernames.add(username)
    try {
      const found = await guild.members.search({ query: username, limit: 10 })
      const member = found.find((m) => m.user.username.toLowerCase() === username)
      if (!member) continue
      await setBuyerDiscordId(txs.map((t) => t.id), member.id)
      for (const t of txs) t.buyer_discord_id = member.id
      console.log(`🏆 Top Spender: transaksi lama ${username} → ${member.user.tag}`)
    } catch (e) {
      console.warn(`Top Spender: gagal mencocokkan ${username}:`, e.message)
    }
  }
}

// Pencocokan transaksi lama jalan di belakang (bisa lama karena rate limit Discord), papan tidak menunggu
let backfilling = false
function backfillInBackground(rows) {
  if (backfilling) return
  backfilling = true
  const before = rows.filter((r) => r.buyer_discord_id).length
  backfillDiscordIds(rows)
    .then(() => { if (rows.filter((r) => r.buyer_discord_id).length > before) refreshTopSpender() })
    .catch((e) => console.warn('Top Spender: pencocokan transaksi lama gagal:', e.message))
    .finally(() => { backfilling = false })
}

async function computeRanking() {
  const { rows, hasDiscord } = await listSpenderRows()
  if (hasDiscord) backfillInBackground(structuredClone(rows))
  const ranking = rank(rows)
  latest = { ranking, at: Date.now() }
  return latest
}

// ---------- Tampilan ----------

function movement(g) {
  const prev = state?.prevRanks
  if (!prev || !Object.keys(prev).length) return ''
  const before = prev[g.key]
  if (!before || before > LIMIT) return ' 🆕'
  if (before > g.rank) return ` ${trend.up}${before - g.rank}`
  if (before < g.rank) return ` ${trend.down}${g.rank - before}`
  return ''
}

const who = (g) => (g.discordId ? `<@${g.discordId}>` : `**${escapeMd(g.main.display || g.main.name)}**`)

function podiumBlock(g, i, avatar) {
  const p = PODIUM[i]
  const name = escapeMd(g.main.display || g.main.name)
  const lines = [
    `## ${p.medal} ${name}${movement(g)}`,
    `${g.discordId ? `<@${g.discordId}> · ` : ''}🎮 \`@${g.main.name}\`${g.extraAccounts ? ` +${g.extraAccounts} akun` : ''}`,
    `💰 **${rp(g.amount)}**`,
  ]
  const text = new TextDisplayBuilder().setContent(lines.join('\n'))
  if (!avatar) return { text }
  return {
    section: new SectionBuilder()
      .addTextDisplayComponents(text)
      .setThumbnailAccessory(new ThumbnailBuilder().setURL(avatar).setDescription(`Avatar Roblox ${g.main.name}`)),
  }
}

function emptyPodium(i) {
  const p = PODIUM[i]
  return new TextDisplayBuilder().setContent(`## ${p.medal} Kursi masih kosong\nSiapa cepat dia dapat! Topup sekarang dan amankan posisi ini. 👀`)
}

const listLine = (g) =>
  `\`#${pad(g.rank)}\` ${who(g)} ─ **${rp(g.amount)}**${movement(g)}`

async function avatarsFor(top3) {
  const map = await headshots(top3.map((g) => g.main.id))
  const out = []
  for (const g of top3) {
    let url = g.main.id ? map.get(String(g.main.id)) : null
    if (!url && g.discordId) {
      const u = await client.users.fetch(g.discordId).catch(() => null)
      url = u?.displayAvatarURL({ size: 256, extension: 'png' }) || null
    }
    out.push(url)
  }
  return out
}

const totalTx = (ranking) => ranking.reduce((n, g) => n + g.count, 0)

/** Bagian tampilan yang menentukan apakah pesan perlu diedit (tanpa jam update) */
function signature(top, buyers) {
  return JSON.stringify([top.map((g) => [g.key, g.amount, g.main.name, g.main.display, movement(g)]), buyers])
}

async function buildMessage({ ranking }) {
  const guild = client.guilds.cache.get(guildId)
  const top = ranking.slice(0, LIMIT)
  const top3 = top.slice(0, 3)
  const avatars = await avatarsFor(top3)

  const c = new ContainerBuilder().setAccentColor(GOLD)

  // Header
  const header = new TextDisplayBuilder().setContent([
    '# 🏆 TOP SPENDER ROBUX @everyone',
    `-# ${escapeMd(guild?.name || 'Community 2Kuli')} · Hall of Fame pembeli dengan total topup terbesar`,
    '',
    `🛒 **${totalTx(ranking).toLocaleString('id-ID')}** total transaksi`,
  ].join('\n'))
  const icon = guild?.iconURL({ size: 256, extension: 'png' })
  if (icon) c.addSectionComponents(new SectionBuilder().addTextDisplayComponents(header).setThumbnailAccessory(new ThumbnailBuilder().setURL(icon)))
  else c.addTextDisplayComponents(header)
  c.addSeparatorComponents(new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Large))

  // Podium 1-3, satu label besar di atasnya
  c.addTextDisplayComponents(new TextDisplayBuilder().setContent('# 👑 SULTAN 2KULI'))
  for (let i = 0; i < 3; i++) {
    if (i) c.addSeparatorComponents(new SeparatorBuilder().setDivider(false).setSpacing(SeparatorSpacingSize.Small))
    const g = top3[i]
    if (!g) { c.addTextDisplayComponents(emptyPodium(i)); continue }
    const b = podiumBlock(g, i, avatars[i])
    if (b.section) c.addSectionComponents(b.section)
    else c.addTextDisplayComponents(b.text)
  }

  // Peringkat 4-10 dan 11-20
  const mid = top.slice(3, 10)
  const low = top.slice(10, LIMIT)
  if (mid.length) {
    c.addSeparatorComponents(new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Large))
    c.addTextDisplayComponents(new TextDisplayBuilder().setContent(['### 🏅 Elite 4 – 10', ...mid.map(listLine)].join('\n')))
  }
  if (low.length) {
    c.addSeparatorComponents(new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small))
    c.addTextDisplayComponents(new TextDisplayBuilder().setContent(['### ✨ Rising Star 11 – 20', ...low.map(listLine)].join('\n')))
  }

  // Footer
  c.addSeparatorComponents(new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Large))
  const unix = Math.floor(Date.now() / 1000)
  c.addTextDisplayComponents(new TextDisplayBuilder().setContent(
    `-# 🔄 Diperbarui otomatis setiap ada topup · terakhir <t:${unix}:R> · peringkat dari total belanja sepanjang masa`,
  ))
  const buttons = [
    new ButtonBuilder().setCustomId('top:me').setLabel('Cek peringkat saya').setStyle(ButtonStyle.Secondary).setEmoji('🔍'),
  ]
  if (ticketUrl) buttons.push(new ButtonBuilder().setURL(ticketUrl).setLabel('Topup sekarang').setStyle(ButtonStyle.Link).setEmoji('🛒'))
  c.addActionRowComponents(new ActionRowBuilder().addComponents(buttons))

  return {
    components: [c],
    flags: MessageFlags.IsComponentsV2,
    // Tag pembeli harus diizinkan supaya Discord menyertakan data akunnya di pesan; tanpa ini Discord mobile
    // menampilkan "@unknown-user". Ping hanya terjadi saat pesan pertama dikirim (/topspender), edit tidak pernah ping.
    allowedMentions: { parse: ['everyone', 'users'] },
  }
}

// ---------- Kirim / edit pesan ----------

async function targetChannel() {
  const ch = await client.channels.fetch(CHANNEL_ID).catch(() => null)
  if (!ch?.isTextBased()) throw new Error(`Channel Top Spender ${CHANNEL_ID} tidak ditemukan / bot tidak punya akses`)
  return ch
}

async function existingMessage(channel) {
  if (state?.channelId === channel.id && state.messageId) {
    const m = await channel.messages.fetch(state.messageId).catch(() => null)
    if (m) return m
  }
  // Cadangan: cari pesan Top Spender milik bot di channel
  const recent = await channel.messages.fetch({ limit: 30 }).catch(() => null)
  return recent?.find((m) => m.author.id === client.user.id && m.flags.has(MessageFlags.IsComponentsV2)) || null
}

async function render({ force = false, repost = false } = {}) {
  const data = await computeRanking()
  const top = data.ranking.slice(0, LIMIT)

  // Panah naik/turun dibanding susunan peringkat sebelumnya (berubah hanya kalau urutan berubah)
  const orderSig = top.map((g) => g.key).join(',')
  const ranks = Object.fromEntries(data.ranking.slice(0, 50).map((g) => [g.key, g.rank]))
  if (state && state.orderSig !== undefined && state.orderSig !== orderSig) state.prevRanks = state.ranks
  state = { ...(state || {}), ranks, orderSig }

  const sig = signature(top, totalTx(data.ranking))
  const channel = await targetChannel()
  let msg = repost ? null : await existingMessage(channel)
  if (repost && state.messageId && state.channelId === channel.id) {
    await channel.messages.fetch(state.messageId).then((m) => m.delete()).catch(() => {})
  }
  if (msg && !force && state.sig === sig && state.messageId === msg.id) return { changed: false, msg }

  const payload = await buildMessage(data)
  if (msg) await msg.edit(payload)
  else msg = await channel.send(payload)

  state = { ...state, channelId: channel.id, messageId: msg.id, sig }
  await setSetting(STATE_KEY, state)
  return { changed: true, msg }
}

// Antrian: refresh berjalan satu per satu, event beruntun digabung (debounce)
let queue = Promise.resolve()
let timer = null
function enqueue(opts) {
  const run = queue.then(() => render(opts))
  queue = run.catch((e) => console.error('Top Spender gagal diperbarui:', e.message))
  return run
}

/** Minta refresh (digabung kalau ada beberapa transaksi beruntun) */
/**
 * Peringkat Top Spender (total semua transaksi) untuk buyer ini, dicocokkan lewat akun Discord atau akun Roblox.
 * return nomor peringkat (1 = teratas) atau null kalau belum pernah belanja / data belum siap.
 */
export async function spenderRank(discordId, robloxId) {
  const data = latest && Date.now() - latest.at < 5 * 60_000 ? latest : await computeRanking().catch(() => latest)
  if (!data) return null
  const rk = robloxId ? `id:${robloxId}` : null
  const g = data.ranking.find((x) => (discordId && x.discordId === discordId) || (rk && x.accounts?.has(rk)))
  return g?.rank ?? null
}

export function refreshTopSpender() {
  if (!client) return
  clearTimeout(timer)
  timer = setTimeout(() => enqueue({}).catch(() => {}), DEBOUNCE_MS)
}

/** Dipanggil saat bot siap */
export async function initTopSpender(c, opts) {
  client = c
  guildId = opts.guildId
  ticketUrl = opts.ticketUrl
  if (!dashboardEnabled) return console.warn('⚠️  Top Spender nonaktif: Supabase belum terhubung.')
  state = await getSetting(STATE_KEY, null)
  trend = await ensureTrendEmojis(client)
  watchAllTransactions(refreshTopSpender)
  setInterval(() => enqueue({}).catch(() => {}), SAFETY_REFRESH_MS)
  // Tidak di-await: start bot (auto close tiket, dll.) tidak ikut menunggu
  enqueue({ force: true })
    .then(() => console.log(`🏆 Top Spender siap di channel ${CHANNEL_ID}.`))
    .catch(() => {})
}

/** /topspender: kirim ulang pesan (pesan lama dihapus) */
export async function repostTopSpender() {
  clearTimeout(timer)
  return enqueue({ force: true, repost: true })
}

// ---------- Tombol "Cek peringkat saya" ----------

export async function handleTopSpenderInteraction(interaction) {
  if (interaction.customId !== 'top:me') return
  await interaction.deferReply({ flags: MessageFlags.Ephemeral })
  const data = latest && Date.now() - latest.at < 60_000 ? latest : await computeRanking()
  const me = data.ranking.find((g) => g.discordId === interaction.user.id)
  if (!me) {
    return interaction.editReply('🔍 Kamu belum masuk daftar Top Spender.\nYuk topup Robux pertamamu dan mulai naik peringkat! 🚀')
  }
  const above = data.ranking[me.rank - 2]
  const lines = [
    `## ${me.rank <= 3 ? PODIUM[me.rank - 1].medal : '🏅'} Kamu peringkat #${me.rank} dari ${data.ranking.length} pembeli`,
    `💰 Total belanja: **${rp(me.amount)}**`,
  ]
  if (above) lines.push('', `📈 Butuh **${rp(above.amount - me.amount + 1)}** lagi untuk menyalip peringkat **#${above.rank}**.`)
  else lines.push('', '👑 Kamu **Sultan 2Kuli**! Pertahankan posisimu.')
  if (me.rank > LIMIT) lines.push(`-# Masuk 20 besar butuh **${rp(data.ranking[LIMIT - 1].amount - me.amount + 1)}** lagi.`)
  return interaction.editReply(lines.join('\n'))
}
