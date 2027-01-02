import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, Client, DefaultRestOptions, EmbedBuilder, Events,
  StringSelectMenuBuilder, LabelBuilder, TextDisplayBuilder,
  GatewayIntentBits, MessageFlags, SnowflakeUtil, ModalBuilder, OAuth2Scopes, PermissionFlagsBits,
  SlashCommandBuilder, TextInputBuilder, TextInputStyle,
} from 'discord.js'
import {
  GROUP_URL, findUserById, payoutEligibility, findUserByName, groupInfo, groupMembership, headshot, isValidUsername, profileUrl,
} from './roblox.js'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { extname } from 'node:path'
import { AsyncLocalStorage } from 'node:async_hooks'
import { CURRENCIES, convertIdr, formatMoney } from './currency.js'
import { announcement } from './announce.js'
import { initBroadcast } from './broadcast.js'
import { initSaujana } from './saujana.js'
import { handleTopSpenderInteraction, initTopSpender, refreshTopSpender, repostTopSpender, spenderRank } from './topspender.js'
import {
  dashboardEnabled, dashboardNameById, getSetting, getTransactionByRef, markProcessed, recordTransaction, setSetting, watchSettings, watchTransactions,
  checkPromo, confirmPromo, deleteTicketTransaction, listReservedPromoRefs, redeemPromo, releasePromo,
} from './dashboard.js'

// ---------- Konfigurasi ----------
const { DISCORD_TOKEN, GUILD_ID, TICKET_CATEGORY_ID } = process.env
// Owner yang di-tag di tiket (_justaxe_, thalviorr)
// Yang boleh mengonfirmasi pembayaran (thalviorr)
const PAYMENT_VERIFIER_IDS = (process.env.PAYMENT_VERIFIER_IDS || '').split(',').map((s) => s.trim()).filter(Boolean)
const QRIS_FILE = fileURLToPath(new URL(`../assets/${process.env.QRIS_FILE || 'qris.png'}`, import.meta.url))
const OWNER_IDS = (process.env.OWNER_USER_IDS || '').split(',').map((s) => s.trim()).filter(Boolean)
const STAFF_ROLES = (process.env.STAFF_ROLE_ID || '').split(',').map((s) => s.trim()).filter(Boolean)
if (!DISCORD_TOKEN || !GUILD_ID) {
  console.error('DISCORD_TOKEN dan GUILD_ID wajib diisi di file .env (lihat .env.example).')
  process.exit(1)
}

const GOLD = 0xc9a24a
const GREEN = 0x3fb950
const GREY = 0x6e7681
const RED = 0xe5534b
const TOPIC_PREFIX = 'Tiket topup · uid:'
const VIA_LABEL = { payout: 'Via Payouts', username: 'Via Username' }
const VIA_EMOJI = { payout: '🏛️', username: '👤' }
// Via Username bisa dibuka/tutup lewat /bukausn dan /tutupusn (disimpan di app_settings 'topup_username_open').
// VIA_USERNAME_ENABLED di .env hanya nilai awal kalau pengaturan belum pernah disimpan.
let usernameOpen = !/^(0|false|no|tidak)$/i.test(process.env.VIA_USERNAME_ENABLED || 'true')

// Diskon pricelist (%) lewat /diskon <persen> atau /diskon10, reset lewat /stopdiskon (app_settings 'topup_discount').
// Diskon dikunci per tiket saat buyer klik Payment (disimpan di topic: disc:<persen>),
// jadi nominal yang dibayar & dicatat tidak berubah walau diskon diganti/dihentikan di tengah jalan.
const MAX_DISCOUNT = 90
let discountPct = 0
const cleanDiscount = (v) => { const n = Math.floor(Number(v) || 0); return n >= 1 && n <= MAX_DISCOUNT ? n : 0 }
/** Diskon yang terkunci di tiket (0 kalau pesanan belum/tidak dikunci dengan diskon) */
const lockedDiscount = (channel) => cleanDiscount(/disc:(\d+)/.exec(channel?.topic || '')?.[1])

const BOT_PERMISSIONS = [
  PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks,
  PermissionFlagsBits.AttachFiles, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.ManageChannels,
  PermissionFlagsBits.ManageRoles,
]
const MEMBER_PERMISSIONS = [
  PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.AttachFiles,
  PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.ReadMessageHistory,
]

// ---------- Slash command ----------
const commands = [
  new SlashCommandBuilder()
    .setName('setup-tiket')
    .setDescription('Pasang panel tiket topup di channel ini')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false),
  new SlashCommandBuilder()
    .setName('testi')
    .setDescription('Minta buyer di tiket ini memberi rating & testimoni')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false),
  new SlashCommandBuilder()
    .setName('bukausn')
    .setDescription('Buka topup Via Username')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false),
  new SlashCommandBuilder()
    .setName('tutupusn')
    .setDescription('Tutup topup Via Username (mis. stock username habis)')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false),
  new SlashCommandBuilder()
    .setName('diskon')
    .setDescription('Pasang diskon untuk semua pricelist (bisa juga ketik /diskon10 untuk 10%)')
    .addIntegerOption((o) => o.setName('persen').setDescription('Besar diskon dalam persen, mis. 10').setRequired(true).setMinValue(1).setMaxValue(MAX_DISCOUNT))
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false),
  new SlashCommandBuilder()
    .setName('opentopup')
    .setDescription('Buka topup Robux + kirim pengumuman ke #indo-chat & #cek-topup')
    .addBooleanOption((o) => o.setName('umumkan').setDescription('Kirim pengumuman? (default: ya)'))
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false),
  new SlashCommandBuilder()
    .setName('closetopup')
    .setDescription('Tutup topup Robux + kirim pengumuman ke #indo-chat & #cek-topup')
    .addBooleanOption((o) => o.setName('umumkan').setDescription('Kirim pengumuman? (default: ya)'))
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false),
  new SlashCommandBuilder()
    .setName('topspender')
    .setDescription('Kirim ulang / perbarui papan Top Spender Robux')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false),
  new SlashCommandBuilder()
    .setName('stopdiskon')
    .setDescription('Hentikan diskon, pricelist kembali normal')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false),
]

// GuildMessages + MessageContent: supaya bot bisa melihat screenshot bukti transfer yang dikirim buyer
// enforceNonce: setiap pesan bot diberi nonce unik, jadi kalau discord.js mengirim ulang karena Discord lambat (>15 dtk),
// pesan yang sama tidak terkirim dua kali
//
// Koneksi VPS ke Discord kadang putus sesaat ("Connect Timeout Error"). discord.js tidak mengulang error ini,
// jadi semua request ke Discord dibungkus: kalau koneksinya GAGAL TERSAMBUNG (request belum terkirim sama sekali,
// jadi aman dari pesan dobel), dicoba lagi sampai 3x dengan jeda 1, 2, 4 detik.
const CONNECT_ERRORS = new Set(['UND_ERR_CONNECT_TIMEOUT', 'ECONNREFUSED', 'ENETUNREACH', 'EHOSTUNREACH', 'EAI_AGAIN', 'ENOTFOUND'])
async function makeRequestWithRetry(url, init) {
  for (let i = 1; ; i++) {
    try {
      return await DefaultRestOptions.makeRequest(url, init)
    } catch (err) {
      const code = err?.code || err?.cause?.code
      if (!CONNECT_ERRORS.has(code) || i > 3 || init.signal?.aborted) throw err
      console.warn(`Koneksi ke Discord gagal (${code}), coba lagi ke-${i}…`)
      await new Promise((r) => setTimeout(r, 1000 * 2 ** (i - 1)))
    }
  }
}
const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
  enforceNonce: true,
  // 30 dtk per request (default 15) supaya masih ada waktu untuk coba ulang koneksi
  rest: { makeRequest: makeRequestWithRetry, timeout: 30_000 },
})

async function registerCommands(guild) {
  await guild.commands.set(commands.map((cmd) => cmd.toJSON()))
  console.log(`✅ ${client.user.tag} online di server "${guild.name}". Command /setup-tiket siap.`)
}

// Begitu bot diundang ke server, command langsung didaftarkan (tanpa restart)
client.on(Events.GuildCreate, (guild) => {
  if (guild.id === GUILD_ID) registerCommands(guild).catch(console.error)
})

client.once(Events.ClientReady, async (c) => {
  const guild = await c.guilds.fetch(GUILD_ID).catch(() => null)
  if (!guild) console.error(`Bot belum ada di server ${GUILD_ID}. Undang dulu lewat link ini:`)
  else await registerCommands(guild)
  watchTransactions(syncProcessButton)
  recoverTickets().catch((e) => console.error('Pemulihan tiket gagal:', e.message))
  releaseOrphanPromos().catch((e) => console.error('Pembersihan kode promo gagal:', e.message))
  topupOpen = (await getSetting('topup_open', true)) !== false
  usernameOpen = (await getSetting('topup_username_open', usernameOpen)) !== false
  console.log(usernameOpen ? '👤 Via Username: BUKA' : '👤 Via Username: TUTUP')
  discountPct = cleanDiscount(await getSetting('topup_discount', 0))
  console.log(discountPct ? `🏷️  Diskon aktif: ${discountPct}%` : '🏷️  Diskon: tidak ada')
  console.log(topupOpen ? '🟢 Tiket topup: BUKA' : '🔴 Tiket topup: TUTUP')
  watchSettings(async (key, value) => {
    if (key === 'topup_username_open') {
      usernameOpen = value !== false
      return refreshPanel()
    }
    if (key === 'topup_discount') {
      discountPct = cleanDiscount(value)
      return refreshPanel()
    }
    if (key !== 'topup_open') return
    const open = value !== false
    if (open === topupOpen) return // tidak berubah (mis. gema dari /opentopup /closetopup)
    // Tombol buka/tutup di website = /opentopup /closetopup: ubah panel + kirim pengumuman
    topupOpen = open
    console.log(open ? '🟢 Tiket topup dibuka dari website' : '🔴 Tiket topup ditutup dari website')
    // Panel gagal diperbarui tidak boleh menggagalkan pengumuman
    await refreshPanel().catch((e) => console.error('Panel topup gagal diperbarui:', e.message))
    const sent = await announceTopup(open)
    console.log(`📣 Pengumuman ${open ? 'buka' : 'tutup'} dari website:`, sent.join(' · '))
  })
  await refreshPanel()
  console.log(dashboardEnabled ? '🔗 Terhubung ke dashboard website (Supabase).' : '⚠️  SUPABASE_SECRET_KEY belum diisi: transaksi belum tercatat otomatis ke dashboard.')
  console.log(existsSync(QRIS_FILE) ? '🧾 QRIS siap.' : `⚠️  QRIS belum ada: taruh gambar di ${QRIS_FILE}`)
  initBroadcast(c, ANNOUNCE_CHANNEL_IDS).catch((e) => console.error('Announce gagal dimulai:', e.message))
  initSaujana(c, GUILD_ID).catch((e) => console.error('Top Spender Saujana gagal dimulai:', e.message))
  await initTopSpender(c, { guildId: GUILD_ID, ticketUrl: `https://discord.com/channels/${GUILD_ID}/${TICKET_TOPUP_CHANNEL_ID}` })
  setInterval(() => sweepIdleTickets().catch((e) => console.error('Auto close gagal:', e.message)), 60_000)
  console.log(`⏰ Auto close tiket aktif: ${Math.round(IDLE_CLOSE_MS / 60_000)} menit tanpa aktivitas.`)
  console.log('Link undang bot:', c.generateInvite({ scopes: [OAuth2Scopes.Bot, OAuth2Scopes.ApplicationsCommands], permissions: BOT_PERMISSIONS }))
})

// ---------- Helper ----------
/** Metode topup tiket ini (dari topic channel): 'payout' | 'username' */
const ticketVia = (channel) => (/via:(payout|username)/.exec(channel?.topic || '')?.[1]) || 'payout'
const ticketOwnerId = (channel) => channel?.topic?.startsWith(TOPIC_PREFIX) ? channel.topic.slice(TOPIC_PREFIX.length).split(' ')[0] : null
const isStaff = (member) => member?.permissions?.has(PermissionFlagsBits.ManageGuild) || STAFF_ROLES.some((r) => member?.roles?.cache?.has(r))
const canUseTicket = (interaction) => ticketOwnerId(interaction.channel) === interaction.user.id || isStaff(interaction.member)
const ephemeral = (content) => ({ content, flags: MessageFlags.Ephemeral })
// ---------- Bahasa layanan ----------
// Buyer memilih bahasa setelah mengisi username; disimpan di topic tiket (lang:id / lang:en).
// Semua teks memakai bahasa tiket yang sedang ditangani (AsyncLocalStorage).
// Di luar tiket (panel, #testimoni, sebelum memilih bahasa) teks tampil dua bahasa.
const langStore = new AsyncLocalStorage()
const ticketLang = (channel) => (/lang:(id|en)/.exec(channel?.topic || '')?.[1]) || (ticketOwnerId(channel) ? 'id' : null)
const withLang = (lang, fn) => langStore.run(lang || 'both', fn)
const curLang = () => langStore.getStore() || 'both'
/** Kalimat: sesuai bahasa tiket; kalau belum ada bahasa → Indonesia, lalu Inggris (miring) di bawahnya */
const bi = (id, en) => ({ id, en }[curLang()] ?? `${id}\n*${en}*`)
/** Beberapa baris: sesuai bahasa tiket; kalau belum ada bahasa → blok Indonesia, lalu blok Inggris (miring) */
const biLines = (idLines, enLines) => {
  const l = curLang()
  if (l === 'id') return idLines.join('\n')
  if (l === 'en') return enLines.join('\n')
  return [...idLines, '', ...enLines.map((x) => (x ? `*${x}*` : ''))].join('\n')
}
/** Label pendek (tombol, judul, nama kolom): sesuai bahasa tiket; kalau belum ada bahasa → "Indonesia / English" */
const L = (id, en) => ({ id, en }[curLang()] ?? `${id} / ${en}`)

/** Hapus channel tiket setelah jeda; aman kalau channel sudah terhapus duluan */
function deleteChannelLater(channel, ms, reason) {
  if (!channel) return
  closingTickets.add(channel.id)
  setTimeout(() => {
    channel.delete(reason).catch((e) => { if (e.code !== 10003) console.error('Hapus channel gagal:', e.message) })
  }, ms)
}

// ---------- Auto close tiket yang tidak ada aktivitas ----------
// Aktivitas = pesan dari manusia atau klik tombol/menu di tiket (pesan bot tidak dihitung).
// Tiket yang buyer-nya sudah kirim bukti bayar tidak pernah ditutup otomatis.
const IDLE_CLOSE_MS = Number(process.env.IDLE_CLOSE_MINUTES || 15) * 60_000
const IDLE_WARN_BEFORE_MS = 3 * 60_000
const lastActivity = new Map() // channelId -> timestamp
const idleWarnings = new Map() // channelId -> pesan peringatan
const paidTickets = new Set()
const closingTickets = new Set()
const PAID_MARKERS = [
  'Menunggu konfirmasi pembayaran', 'Pembayaran dikonfirmasi ✅', 'Pembayaran tidak valid ❌',
  'Langkah 4 · Pesanan diterima', 'Untuk owner · Proses pesanan', 'Langkah terakhir · Testimoni',
  'Waiting for payment confirmation', 'Payment confirmed ✅', 'Invalid payment ❌',
  'Step 4 · Order received', 'For owners · Process order', 'Final step · Testimonial',
]
const ORDER_LOCKED_MARKERS = ['Pesanan dikonfirmasi ✅', 'Order confirmed ✅']
const isPaidMarker = (name) => !!name && PAID_MARKERS.some((m) => name.startsWith(m))

function touchTicket(channel) {
  if (!ticketOwnerId(channel)) return
  lastActivity.set(channel.id, Date.now())
  const warning = idleWarnings.get(channel.id)
  if (warning) {
    idleWarnings.delete(channel.id)
    warning.delete().catch(() => {})
  }
}

async function ticketIsPaid(channel) {
  if (paidTickets.has(channel.id)) return true
  const msgs = await channel.messages.fetch({ limit: 100 }).catch(() => null)
  const paid = !!msgs?.some((m) => m.author.id === client.user.id && m.embeds?.some((e) => isPaidMarker(e.author?.name)))
  if (paid) paidTickets.add(channel.id)
  return paid
}

async function sweepIdleTickets() {
  const guild = client.guilds.cache.get(GUILD_ID)
  if (!guild) return
  const now = Date.now()
  for (const channel of guild.channels.cache.values()) {
    if (channel.type !== ChannelType.GuildText || !ticketOwnerId(channel)) continue
    if (closingTickets.has(channel.id) || paidTickets.has(channel.id)) continue
    if (!lastActivity.has(channel.id)) {
      // Tiket yang sudah ada saat bot (re)start: kalau sudah lama diam, beri peringatan + waktu penuh
      const last = channel.lastMessageId ? SnowflakeUtil.timestampFrom(channel.lastMessageId) : channel.createdTimestamp
      if (now - (last || now) < IDLE_CLOSE_MS - IDLE_WARN_BEFORE_MS) {
        lastActivity.set(channel.id, last || now)
      } else {
        lastActivity.set(channel.id, now)
        if (!(await ticketIsPaid(channel))) await warnIdle(channel, IDLE_CLOSE_MS)
        continue
      }
    }
    const idle = now - lastActivity.get(channel.id)
    if (idle < IDLE_CLOSE_MS - IDLE_WARN_BEFORE_MS) continue
    if (await ticketIsPaid(channel)) continue

    if (idle >= IDLE_CLOSE_MS) {
      idleWarnings.delete(channel.id)
      await withLang(ticketLang(channel), () => channel.send(bi(
        `⏰ Tiket ditutup otomatis karena tidak ada aktivitas selama ${Math.round(IDLE_CLOSE_MS / 60_000)} menit. Kalau masih mau order, silakan buka tiket baru ya 🙏`,
        `This ticket was closed automatically after ${Math.round(IDLE_CLOSE_MS / 60_000)} minutes of inactivity. Feel free to open a new ticket if you still want to order 🙏`,
      ))).catch(() => {})
      deleteChannelLater(channel, 10_000, 'Auto close: tidak ada aktivitas')
    } else if (!idleWarnings.has(channel.id)) {
      await warnIdle(channel, IDLE_CLOSE_MS - idle)
    }
  }
}

async function warnIdle(channel, remainingMs) {
  const buyer = ticketOwnerId(channel)
  const minutes = Math.max(1, Math.round(remainingMs / 60_000))
  const warning = await withLang(ticketLang(channel), () => channel.send({
    content: `<@${buyer}> ` + bi(
      `⏳ Tiket ini akan **ditutup otomatis dalam ${minutes} menit** kalau tidak ada aktivitas. Lanjutkan pesanan atau kirim pesan apa saja untuk menahannya.`,
      `This ticket will be **closed automatically in ${minutes} minute${minutes === 1 ? '' : 's'}** if there is no activity. Continue your order or send any message to keep it open.`,
    ),
    allowedMentions: { users: [buyer] },
  })).catch(() => null)
  if (warning) idleWarnings.set(channel.id, warning)
}

client.on(Events.MessageCreate, (message) => {
  if (message.author.bot) return
  touchTicket(message.channel)
  if (message.attachments.size) autoSubmitProof(message).catch((e) => console.error('Bukti bayar otomatis gagal:', e.message))
  const m = /^\/(?:diskon\s*(\d{1,3})\s*%?|(stopdiskon))$/i.exec(message.content.trim())
  if (m && message.inGuild()) textDiscountCommand(message, m[2] ? 0 : Number(m[1])).catch((e) => console.error('Perintah diskon gagal:', e.message))
})

/** Pasang / hentikan diskon, lalu perbarui panel. pct 0 = stop. */
async function setDiscount(pct) {
  discountPct = pct
  await setSetting('topup_discount', pct)
  await refreshPanel()
}
const discountReply = (pct) => (pct
  ? `🏷️ Diskon **${pct}%** aktif untuk semua pricelist. Panel sudah diperbarui. Ketik **/stopdiskon** untuk kembali normal.`
  : '✅ Diskon dihentikan, pricelist kembali normal. Panel sudah diperbarui.')

// Versi ketik biasa: "/diskon10" → diskon 10% (Discord tidak bisa membuat slash command dengan angka bebas)
async function textDiscountCommand(message, pct) {
  const member = message.member || await message.guild.members.fetch(message.author.id).catch(() => null)
  if (!isStaff(member) && !OWNER_IDS.includes(message.author.id)) return
  await message.delete().catch(() => {})
  const reply = pct > MAX_DISCOUNT || (pct !== 0 && pct < 1)
    ? `⚠️ Diskon harus antara 1% dan ${MAX_DISCOUNT}%.`
    : (await setDiscount(pct), discountReply(pct))
  const sent = await message.channel.send(reply).catch(() => null)
  if (sent) setTimeout(() => sent.delete().catch(() => {}), 8000)
}

// Hapus otomatis balasan "Only you can see this" supaya tidak menumpuk
const AUTO_DISMISS_MS = 10_000
const autoDismiss = (interaction, ms = AUTO_DISMISS_MS) =>
  setTimeout(() => interaction.deleteReply().catch(() => {}), ms)

let topupOpen = true

function panelMessage(open = topupOpen) {
  if (!open) {
    const embed = new EmbedBuilder()
      .setColor(RED)
      .setTitle('Topup Robux · 2Kuli — TUTUP / CLOSED')
      .setDescription(biLines([
        '🔴 Layanan topup sedang **tutup** untuk sementara.',
        'Panel ini akan **otomatis buka kembali** saat layanan sudah tersedia. Terima kasih sudah menunggu!',
      ], [
        '🔴 Topup service is temporarily **closed**.',
        'This panel will **reopen automatically** once the service is available again. Thank you for waiting!',
      ]))
      .setFooter({ text: 'Tiket yang sudah terbuka tetap diproses seperti biasa. · Open tickets are still processed as usual.' })
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('ticket:open:closed').setLabel('Topup tutup / Closed').setEmoji('🔒').setStyle(ButtonStyle.Secondary).setDisabled(true),
    )
    return { embeds: [embed], components: [row] }
  }
  const list = (via) => PRICES[via].map(([r, p]) => `\`${r.toLocaleString('id-ID').padStart(6)}R\` ${priceText(p, discountPct, false)}`).join('\n')
  const embed = new EmbedBuilder()
    .setColor(GOLD)
    .setTitle(discountPct ? `Topup Robux · 2Kuli — 🏷️ DISKON ${discountPct}%` : 'Topup Robux · 2Kuli')
    .setDescription(biLines([
      ...(discountPct ? [`🏷️ **DISKON ${discountPct}%** untuk semua jumlah & metode! Harga di bawah sudah termasuk diskon.`] : []),
      '🟢 Layanan topup sedang **buka**. Pilih metode di bawah, lalu masukkan username Roblox kamu.',
      `${VIA_EMOJI.payout} **Via Payouts**: Robux dikirim lewat payout community **2Kuli Project** (wajib join min. 14 hari).`,
      usernameOpen
        ? `${VIA_EMOJI.username} **Via Username**: Robux dikirim langsung ke akunmu, cukup username Roblox (tanpa syarat community).`
        : `${VIA_EMOJI.username} **Via Username**: 🔴 **sementara tutup** (stock terbatas). Silakan pakai Via Payouts dulu.`,
    ], [
      ...(discountPct ? [`🏷️ **${discountPct}% OFF** on every amount & method! Prices below already include the discount.`] : []),
      '🟢 Topup service is **open**. Choose a method below, then enter your Roblox username.',
      `${VIA_EMOJI.payout} **Via Payouts**: Robux is sent through the **2Kuli Project** community payout (must be a member for at least 14 days).`,
      usernameOpen
        ? `${VIA_EMOJI.username} **Via Username**: Robux is sent directly to your account, just your Roblox username (no community requirement).`
        : `${VIA_EMOJI.username} **Via Username**: 🔴 **temporarily closed** (limited stock). Please use Via Payouts for now.`,
    ]))
    .addFields(
      { name: `${VIA_EMOJI.payout} Via Payouts`, value: list('payout'), inline: true },
      { name: `${VIA_EMOJI.username} Via Username${usernameOpen ? '' : ' (tutup / closed)'}`, value: list('username'), inline: true },
    )
    .setFooter({ text: 'Hanya kamu dan admin yang bisa melihat channel tiket. · Only you and the admins can see your ticket channel.' })
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('ticket:open:username').setEmoji(VIA_EMOJI.username)
      .setLabel(usernameOpen ? 'Topup Via Username' : 'Via Username (tutup / closed)')
      .setStyle(usernameOpen ? ButtonStyle.Primary : ButtonStyle.Secondary)
      .setDisabled(!usernameOpen),
    new ButtonBuilder().setCustomId('ticket:open:payout').setLabel('Topup Via Username Payouts').setEmoji(VIA_EMOJI.payout).setStyle(ButtonStyle.Success),
  )
  return { embeds: [embed], components: [row] }
}

// ---------- Buka / tutup topup + pengumuman ----------
const channelIds = (v) => v.split(',').map((s) => s.trim()).filter(Boolean)
const ANNOUNCE_CHANNEL_IDS = channelIds(process.env.ANNOUNCE_CHANNEL_IDS ?? '1422033268169113631,1443289465031233709') // #indo-chat, #cek-topup
const TICKET_TOPUP_CHANNEL_ID = process.env.TICKET_TOPUP_CHANNEL_ID || '1438996808381628617'
const TESTIMONIAL_CHANNEL_ID = process.env.TESTIMONIAL_CHANNEL_ID || '1456448582076076274'
const PRICELIST_FILE = fileURLToPath(new URL('../assets/pricelist.png', import.meta.url)) // 1 gambar: Via Username + Via Payouts

async function toggleTopup(interaction, open) {
  const announce = interaction.options.getBoolean('umumkan') ?? true
  await interaction.deferReply({ flags: MessageFlags.Ephemeral })
  // Kalau statusnya sudah sama (mis. /opentopup saat sudah buka), cukup kirim pengumuman saja
  const already = topupOpen === open
  if (!already) {
    topupOpen = open // diubah dulu, supaya event realtime dari setSetting tidak dianggap klik tombol website
    await setSetting('topup_open', open)
    await refreshPanel()
  }
  const lines = [already
    ? (open ? '🟢 Topup **sudah buka**, status tidak diubah.' : '🔴 Topup **sudah tutup**, status tidak diubah.')
    : (open ? '🟢 Topup **dibuka**, panel sudah diperbarui (tombol di website ikut berubah).' : '🔴 Topup **ditutup**, panel sudah diperbarui (tombol di website ikut berubah).')]
  if (announce) lines.push(...await announceTopup(open))
  await interaction.editReply(lines.join('\n'))
  return autoDismiss(interaction, 15_000)
}

/** Kirim pengumuman buka/tutup ke ANNOUNCE_CHANNEL_IDS (#indo-chat, #cek-topup) */
async function announceTopup(open) {
  const kind = open ? 'open' : 'close'
  const lastAll = await getSetting('topup_announce_last', {}) || {}
  const files = !open ? [] : [
    [PRICELIST_FILE, 'pricelist-robux-2kuli.png'],
  ].filter(([f]) => existsSync(f)).map(([attachment, name]) => ({ attachment, name }))
  const lines = []
  const next = { ...lastAll }
  const { content, used } = announcement(kind, {
    ticket: `<#${TICKET_TOPUP_CHANNEL_ID}>`, testi: `<#${TESTIMONIAL_CHANNEL_ID}>`, discount: discountPct, username: usernameOpen, last: lastAll[kind],
  })
  next[kind] = used
  for (const id of ANNOUNCE_CHANNEL_IDS) {
    try {
      const ch = await discordRetry(() => client.channels.fetch(id), 'Ambil channel pengumuman')
      await discordRetry(() => ch.send({ content, files, allowedMentions: { parse: ['everyone'] } }), `Pengumuman topup ke ${id}`, { safe: false })
      lines.push(`✅ Pengumuman terkirim ke <#${id}>`)
    } catch (err) {
      lines.push(`⚠️ Gagal kirim ke <#${id}>: ${err.message}`)
      console.error(`Pengumuman topup gagal ke ${id}:`, err.message)
    }
  }
  await setSetting('topup_announce_last', next)
  return lines
}

/**
 * Coba ulang kalau koneksi ke Discord sempat putus / timeout (bukan error dari Discord seperti 403/404).
 * Coba sampai 4x dengan jeda 2, 4, 8 detik.
 * safe=false (kirim pesan baru): hanya diulang kalau koneksinya belum tersambung sama sekali, supaya tidak dobel.
 */
const CONNECT_FAIL = /Connect Timeout|UND_ERR_CONNECT|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH/i
async function discordRetry(fn, label, { safe = true } = {}) {
  for (let i = 1; ; i++) {
    try {
      return await fn()
    } catch (err) {
      const fromDiscord = (err?.status >= 400 && err?.status < 500) || /^\d{5}$/.test(String(err?.code ?? ''))
      const notConnected = CONNECT_FAIL.test(`${err?.message} ${err?.code} ${err?.cause?.code} ${err?.cause?.message}`)
      if (fromDiscord || (!safe && !notConnected) || i >= 4) throw err
      console.warn(`${label} gagal (${err.message}), coba lagi ke-${i + 1}…`)
      await new Promise((r) => setTimeout(r, 2000 * 2 ** (i - 1)))
    }
  }
}

/** Perbarui panel di #ticket-topup sesuai status buka/tutup */
async function refreshPanel() {
  const loc = await getSetting('topup_panel', null)
  if (!loc?.channelId || !loc?.messageId) return
  const notFound = (e) => (e?.status === 404 || e?.code === 10003 || e?.code === 10008 ? null : Promise.reject(e))
  const channel = await discordRetry(() => client.channels.fetch(loc.channelId).catch(notFound), 'Ambil channel panel')
  const msg = await (channel ? discordRetry(() => channel.messages.fetch(loc.messageId).catch(notFound), 'Ambil pesan panel') : null)
  if (!msg) return console.warn('Panel topup tidak ditemukan. Jalankan /setup-tiket lagi.')
  await discordRetry(() => msg.edit(withLang(null, () => panelMessage())), 'Update panel topup')
}

function usernameButtons({ change = false } = {}) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('ticket:username').setLabel(change ? L('Ganti username', 'Change username') : L('Masukkan username', 'Enter username'))
      .setStyle(change ? ButtonStyle.Secondary : ButtonStyle.Primary).setEmoji(change ? '✏️' : '🎮'),
    new ButtonBuilder().setCustomId('ticket:close').setLabel(L('Tutup tiket', 'Close ticket')).setStyle(ButtonStyle.Danger).setEmoji('🔒'),
  )
}

const fmtDate = (d) => d.toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }) + ' WIB'

const payoutLabel = (status) => ({
  eligible: '✅ Eligible payout',
  ineligible: `❌ ${L('Belum eligible payout', 'Not eligible for payout yet')}`,
  unchecked: `⚠️ ${L('Belum bisa dicek otomatis', 'Cannot be checked automatically')}`,
})[status]
const checkedFooter = () => `${L('Dicek', 'Checked')} ${new Date().toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' })} WIB`
const fmtDateEn = (d) => d.toLocaleString('en-GB', { timeZone: 'Asia/Jakarta', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }) + ' WIB'
const AUTO_CLOSE_SECONDS = 60

/**
 * Cek username → member grup → eligible payout.
 * outcome: 'not-member' | 'eligible' | 'ineligible' | 'unchecked'
 */
async function verificationMessage(user, via = 'payout') {
  if (via === 'username') {
    const avatar = await headshot(user.id)
    const embed = new EmbedBuilder()
      .setColor(GREEN)
      .setAuthor({ name: `${L('Cek akun Roblox', 'Roblox account check')} · Via Username` })
      .setTitle(`${user.displayName} (@${user.name})`)
      .setURL(profileUrl(user.id))
      .addFields({ name: 'User ID', value: String(user.id), inline: true }, { name: L('Metode', 'Method'), value: VIA_LABEL.username, inline: true })
      .setDescription(biLines(
        ['✅ Akun ditemukan. Robux akan dikirim **langsung ke akun ini**, tanpa syarat join community.', 'Silakan lanjut pilih jumlah Robux di bawah 👇'],
        ['✅ Account found. Robux will be sent **directly to this account**, no community membership required.', 'Please choose the Robux amount below 👇'],
      ))
      .setFooter({ text: checkedFooter() })
    if (avatar) embed.setThumbnail(avatar)
    return { embeds: [embed], components: [usernameButtons({ change: true })], outcome: 'eligible', payout: null }
  }
  const [membership, avatar, group] = await Promise.all([groupMembership(user.id), headshot(user.id), groupInfo()])
  const payout = membership ? await payoutEligibility(user.id) : null
  const outcome = !membership ? 'not-member' : payout.status

  const embed = new EmbedBuilder()
    .setColor(outcome === 'eligible' ? GREEN : outcome === 'unchecked' ? GOLD : RED)
    .setAuthor({ name: `${L('Cek akun Roblox', 'Roblox account check')} · Via Payouts` })
    .setTitle(`${user.displayName} (@${user.name})`)
    .setURL(profileUrl(user.id))
    .addFields(
      { name: 'User ID', value: String(user.id), inline: true },
      { name: 'Community', value: group.name, inline: true },
      { name: 'Member', value: membership ? `✅ ${L('Sudah member', 'Member')} · role **${membership.role}**` : `❌ ${L('Belum join community', 'Not a community member yet')}`, inline: false },
    )
    .setFooter({ text: checkedFooter() })
  if (membership) embed.addFields({ name: 'Payout', value: payoutLabel(payout.status), inline: false })
  if (avatar) embed.setThumbnail(avatar)

  const rows = []
  if (outcome === 'not-member') {
    embed.setDescription(biLines([
      `Akun ini **belum join** community **${group.name}**.`,
      '1. Buka community lewat tombol **Join community** di bawah lalu klik **Join**',
      '2. Setelah join, klik **Cek ulang**',
    ], [
      `This account has **not joined** the **${group.name}** community yet.`,
      '1. Open the community with the **Join community** button below, then click **Join**',
      '2. After joining, click **Recheck**',
    ]))
    rows.push(new ActionRowBuilder().addComponents(
      new ButtonBuilder().setLabel('Join community').setStyle(ButtonStyle.Link).setURL(GROUP_URL).setEmoji('🔗'),
      new ButtonBuilder().setCustomId(`ticket:recheck:${user.id}`).setLabel(L('Cek ulang', 'Recheck')).setStyle(ButtonStyle.Primary).setEmoji('🔄'),
    ))
    rows.push(usernameButtons({ change: true }))
  } else if (outcome === 'eligible') {
    embed.setDescription(bi(
      'Akun kamu **eligible** untuk menerima payout dari community. Silakan lanjut pilih jumlah Robux di bawah 👇',
      'Your account is **eligible** to receive a community payout. Please choose the Robux amount below 👇',
    ))
    rows.push(usernameButtons({ change: true }))
  } else if (outcome === 'ineligible') {
    embed.setDescription(biLines([
      'Mohon maaf 🙏 akun kamu **belum memenuhi syarat** untuk menerima payout Robux dari community.',
      'Roblox mewajibkan akun sudah menjadi member community **minimal 14 hari** sebelum bisa menerima payout.',
      payout.eligibleAt
        ? `Kamu join pada **${fmtDate(payout.joinedAt)}**, jadi bisa topup mulai **${fmtDate(payout.eligibleAt)}**. Silakan buka tiket baru di tanggal itu ya!`
        : 'Silakan buka tiket baru setelah 14 hari sejak kamu join. Terima kasih atas pengertiannya!',
      `Tiket ini akan ditutup otomatis dalam **${AUTO_CLOSE_SECONDS} detik**.`,
    ], [
      'Sorry 🙏 your account is **not eligible yet** to receive a Robux payout from the community.',
      'Roblox requires an account to be a community member for **at least 14 days** before it can receive payouts.',
      payout.eligibleAt
        ? `You joined on **${fmtDateEn(payout.joinedAt)}**, so you can top up starting **${fmtDateEn(payout.eligibleAt)}**. Please open a new ticket on that date!`
        : 'Please open a new ticket 14 days after you joined. Thank you for understanding!',
      `This ticket will be closed automatically in **${AUTO_CLOSE_SECONDS} seconds**.`,
    ]))
  } else {
    embed.setDescription(bi(
      'Akun kamu sudah member. Owner akan mengecek kelayakan payout secara manual, mohon tunggu ya.',
      'Your account is a member. The owner will check payout eligibility manually, please wait.',
    ))
    rows.push(usernameButtons({ change: true }))
  }
  return { embeds: [embed], components: rows, outcome, payout }
}

const ownerMentions = () => OWNER_IDS.map((id) => `<@${id}>`).join(' ')

/** Lanjutan setelah cek: tag owner, atau tutup tiket kalau tidak eligible */
async function afterCheck(channel, user, outcome, payout, promo = null) {
  if (outcome === 'eligible') {
    await channel.send(orderSelectMessage(user.id, user.name, null, ticketVia(channel), promo))
  } else if (outcome === 'unchecked') {
    console.warn(`Cek payout gagal untuk ${user.name}:`, payout.reason)
    await channel.send({
      content: `${ownerMentions()} ` + bi(
        `buyer **${user.name}** sudah member. Cek eligible payout otomatis tidak tersedia, mohon **cek manual** di Roblox lalu pilih:`,
        `buyer **${user.name}** is a member. Automatic payout check is unavailable, please **check manually** on Roblox and choose:`,
      ),
      allowedMentions: { users: OWNER_IDS },
      components: [new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`order:approve:${user.id}:${user.name}:${promo?.ok ? promo.code : ''}`).setLabel(L('Eligible, lanjut', 'Eligible, continue')).setStyle(ButtonStyle.Success).setEmoji('✅'),
        new ButtonBuilder().setCustomId('order:reject').setLabel(L('Tidak eligible, tutup', 'Not eligible, close')).setStyle(ButtonStyle.Danger),
      )],
    })
  } else if (outcome === 'ineligible') {
    console.log(`Tiket ${channel.name}: ${user.name} tidak eligible (${payout.raw}), ditutup otomatis.`)
    deleteChannelLater(channel, AUTO_CLOSE_SECONDS * 1000, `Buyer ${user.name} belum eligible payout`)
  }
}

// ---------- Handler ----------
client.on(Events.InteractionCreate, (interaction) => withLang(ticketLang(interaction.channel), () => handleInteraction(interaction)))

async function handleInteraction(interaction) {
  try {
    touchTicket(interaction.channel)
    if (interaction.isChatInputCommand() && interaction.commandName === 'testi') return await startTesti(interaction)
    if (interaction.customId?.startsWith('testi:')) return await handleTesti(interaction)

    if (interaction.isChatInputCommand() && ['bukausn', 'tutupusn'].includes(interaction.commandName)) {
      if (!isStaff(interaction.member) && !OWNER_IDS.includes(interaction.user.id)) return interaction.reply(ephemeral(bi('Hanya owner/admin yang bisa memakai perintah ini.', 'Only owners/admins can use this command.')))
      usernameOpen = interaction.commandName === 'bukausn'
      await setSetting('topup_username_open', usernameOpen)
      await refreshPanel()
      await interaction.reply(ephemeral(usernameOpen ? '🟢 Topup **Via Username** dibuka. Panel sudah diperbarui.' : '🔴 Topup **Via Username** ditutup. Panel sudah diperbarui.'))
      return autoDismiss(interaction, 8000)
    }

    if (interaction.isChatInputCommand() && ['opentopup', 'closetopup'].includes(interaction.commandName)) {
      if (!isStaff(interaction.member) && !OWNER_IDS.includes(interaction.user.id)) return interaction.reply(ephemeral('Hanya owner/admin yang bisa memakai perintah ini.'))
      return await toggleTopup(interaction, interaction.commandName === 'opentopup')
    }

    if (interaction.isChatInputCommand() && ['diskon', 'stopdiskon'].includes(interaction.commandName)) {
      if (!isStaff(interaction.member) && !OWNER_IDS.includes(interaction.user.id)) return interaction.reply(ephemeral(bi('Hanya owner/admin yang bisa memakai perintah ini.', 'Only owners/admins can use this command.')))
      const pct = interaction.commandName === 'diskon' ? cleanDiscount(interaction.options.getInteger('persen')) : 0
      await setDiscount(pct)
      await interaction.reply(ephemeral(discountReply(pct)))
      return autoDismiss(interaction, 8000)
    }

    if (interaction.isChatInputCommand() && interaction.commandName === 'setup-tiket') {
      const panel = await interaction.channel.send(withLang(null, () => panelMessage()))
      await setSetting('topup_panel', { channelId: panel.channelId, messageId: panel.id })
      await interaction.reply(ephemeral(bi(`Panel tiket topup sudah dipasang (status: ${topupOpen ? 'BUKA' : 'TUTUP'}).`, `Topup ticket panel installed (status: ${topupOpen ? 'OPEN' : 'CLOSED'}).`)))
      return autoDismiss(interaction, 5000)
    }

    if (interaction.isChatInputCommand() && interaction.commandName === 'topspender') {
      if (!isStaff(interaction.member) && !OWNER_IDS.includes(interaction.user.id)) return interaction.reply(ephemeral('Hanya owner/admin yang bisa memakai perintah ini.'))
      await interaction.deferReply({ flags: MessageFlags.Ephemeral })
      const { msg } = await repostTopSpender()
      await interaction.editReply(`🏆 Papan Top Spender sudah diperbarui: ${msg.url}`)
      return autoDismiss(interaction, 8000)
    }
    if (interaction.customId?.startsWith('top:')) return await handleTopSpenderInteraction(interaction)

    if (interaction.customId?.startsWith('order:')) return await handleOrder(interaction)
    if (interaction.customId?.startsWith('pay:')) return await handlePayment(interaction)
    if (interaction.customId?.startsWith('proc:')) return await handleProcess(interaction)
    if (interaction.customId?.startsWith('copyname:')) {
      if (!OWNER_IDS.includes(interaction.user.id)) return await interaction.reply(ephemeral(bi('🔒 Tombol ini khusus owner.', '🔒 This button is for owners only.')))
      return await interaction.reply({ content: interaction.customId.slice('copyname:'.length), flags: MessageFlags.Ephemeral })
    }
    if (interaction.customId?.startsWith('fx:')) return await handleCurrency(interaction)

    if (interaction.isButton()) {
      const [, action, arg] = interaction.customId.split(':')
      if (action === 'open') return await startTicket(interaction, arg === 'username' ? 'username' : 'payout')
      if (action === 'retry') {
        const [, , , lang, username, reason, code] = interaction.customId.split(':')
        return await startTicket(interaction, arg === 'username' ? 'username' : 'payout', { lang, username, reason, code })
      }
      if (action === 'username') return await askUsername(interaction)
      if (action === 'recheck') return await recheck(interaction, arg)
      if (action === 'close') return await confirmClose(interaction)
      if (action === 'close-yes') return await closeTicket(interaction)
      if (action === 'close-no') return interaction.update({ content: bi('Batal menutup tiket.', 'Ticket closing cancelled.'), components: [] })
    }

    if (interaction.isModalSubmit() && interaction.customId.startsWith('ticket:start:')) {
      return await createTicket(interaction, interaction.customId.split(':')[2] === 'username' ? 'username' : 'payout')
    }
    if (interaction.isModalSubmit() && interaction.customId === 'ticket:username-modal') {
      return await submitUsername(interaction)
    }
  } catch (err) {
    console.error(err)
    const text = err.code === 50013
      ? bi('Bot tidak punya izin yang cukup. Admin: pastikan role bot punya izin **Manage Channels** & **Manage Roles**, dan posisinya di atas role staff.',
        'The bot is missing permissions. Admin: make sure the bot role has **Manage Channels** & **Manage Roles** and is above the staff role.')
      : bi(`Terjadi kesalahan: ${err.message || err}`, 'Something went wrong, please try again.')
    const msg = ephemeral(text)
    if (interaction.deferred && !interaction.replied) await interaction.editReply(text).catch(() => {})
    else if (interaction.replied) await interaction.followUp(msg).catch(() => {})
    else if (interaction.isRepliable()) await interaction.reply(msg).catch(() => {})
  }
}

const findOpenTicket = (guild, userId) =>
  guild.channels.cache.find((ch) => ch?.type === ChannelType.GuildText && ticketOwnerId(ch) === userId)

const usernameInput = () => new ActionRowBuilder().addComponents(
  new TextInputBuilder()
    .setCustomId('username')
    .setLabel('Username Roblox (bukan display name)')
    .setPlaceholder('contoh / e.g. lauserkd')
    .setStyle(TextInputStyle.Short)
    .setMinLength(3)
    .setMaxLength(20)
    .setRequired(true),
)

/** Klik tombol topup di panel → langsung popup username (harus < 3 detik, jadi tanpa request lain) */
async function startTicket(interaction, via, prefill = {}) {
  if (via === 'username' && !usernameOpen) {
    await interaction.reply(ephemeral(bi('👤 Topup **Via Username** sedang **tutup** (stock terbatas). Untuk sementara silakan pakai **Via Payouts**.',
      '👤 Topup **Via Username** is **closed** (limited stock). Please use **Via Payouts** for now.')))
    return autoDismiss(interaction, 15_000)
  }
  if (!topupOpen) {
    await interaction.reply(ephemeral(bi('🔴 Maaf, layanan topup sedang **tutup**. Silakan coba lagi nanti ya.', '🔴 Sorry, the topup service is **closed** right now. Please try again later.')))
    return autoDismiss(interaction, 15_000)
  }
  const existing = findOpenTicket(interaction.guild, interaction.user.id)
  if (existing) {
    await interaction.reply(ephemeral(bi(`Kamu masih punya tiket yang terbuka: ${existing}`, `You still have an open ticket: ${existing}`)))
    return autoDismiss(interaction, 15_000)
  }
  const usernameField = new TextInputBuilder().setCustomId('username').setPlaceholder('contoh / e.g. lauserkd')
    .setStyle(TextInputStyle.Short).setMinLength(3).setMaxLength(20).setRequired(true)
  if (prefill.username) usernameField.setValue(prefill.username)
  const modal = new ModalBuilder().setCustomId(`ticket:start:${via}`).setTitle(`Topup ${VIA_LABEL[via]}`)
    .addLabelComponents(
      new LabelBuilder()
        .setLabel('Username Roblox')
        .setDescription('Bukan display name / Not your display name')
        .setTextInputComponent(usernameField),
      new LabelBuilder()
        .setLabel('Bahasa layanan / Service language')
        .setDescription('Bahasa yang dipakai di tiket / Language used in your ticket')
        .setStringSelectMenuComponent(new StringSelectMenuBuilder().setCustomId('lang').setPlaceholder('Pilih bahasa / Choose language')
          .setRequired(true).setMinValues(1).setMaxValues(1)
          .addOptions(
            { label: 'Bahasa Indonesia', value: 'id', emoji: '🇮🇩', default: prefill.lang === 'id' },
            { label: 'English', value: 'en', emoji: '🇬🇧', default: prefill.lang === 'en' },
          )),
      promoLabel(),
    )
  // Dibuka ulang setelah kode salah: alert merah di bawah kolom kode (kolom kode sudah dikosongkan)
  if (prefill.code) {
    const reason = (PROMO_REASON[prefill.reason] || PROMO_REASON.not_found)[prefill.lang === 'en' ? 1 : 0]
    modal.addTextDisplayComponents(new TextDisplayBuilder().setContent('```diff\n- ' +
      (prefill.lang === 'en' ? `❌ Code ${prefill.code}: ${reason} Leave it empty or enter a valid code.` : `❌ Kode ${prefill.code}: ${reason} Kosongkan atau isi kode yang benar.`) + '\n```'))
  }
  return interaction.showModal(modal)
}

/** Popup dikirim (username + bahasa) → cek username → buat tiket → hasil cek muncul di tiket */
function createTicket(interaction, via) {
  let picked = null
  try { picked = interaction.fields.getStringSelectValues('lang')?.[0] } catch { /* popup lama tanpa pilihan bahasa */ }
  const lang = picked === 'en' ? 'en' : 'id'
  let promoCode = ''
  try { promoCode = interaction.fields.getTextInputValue('promo')?.trim() || '' } catch { /* popup lama tanpa kolom kode */ }
  return withLang(lang, () => createTicketIn(interaction, via, lang, promoCode))
}

async function createTicketIn(interaction, via, lang, promoCode = '') {
  if (via === 'username' && !usernameOpen) { // ditutup saat buyer masih mengisi popup
    await interaction.reply(ephemeral(bi('👤 Maaf, topup **Via Username** baru saja **ditutup** (stock terbatas). Silakan pakai **Via Payouts**.',
      '👤 Sorry, topup **Via Username** was just **closed** (limited stock). Please use **Via Payouts**.')))
    return autoDismiss(interaction, 15_000)
  }
  const { guild, user } = interaction
  const username = interaction.fields.getTextInputValue('username').trim().replace(/^@/, '')
  await interaction.deferReply({ flags: MessageFlags.Ephemeral })
  if (!isValidUsername(username)) {
    await interaction.editReply(bi('Username tidak valid. Gunakan 3–20 karakter: huruf, angka, atau garis bawah (_). Klik tombol topup lagi untuk mencoba.',
      'Invalid username. Use 3–20 characters: letters, numbers, or underscore (_). Click the topup button again to retry.'))
    return autoDismiss(interaction, 20_000)
  }
  const roblox = await findUserByName(username)
  if (!roblox) {
    await interaction.editReply({
      embeds: [new EmbedBuilder().setColor(RED).setTitle(L('Username tidak ditemukan', 'Username not found'))
        .setDescription(biLines([
          `Akun Roblox **${username}** tidak ditemukan. Pastikan yang dimasukkan adalah **username**, bukan display name.`,
          via === 'payout'
            ? 'Klik tombol topup lagi untuk mencoba. Belum join community **2Kuli Project**? Join lewat tombol di bawah.'
            : 'Klik tombol topup lagi untuk mencoba.',
        ], [
          `Roblox account **${username}** was not found. Make sure you entered the **username**, not the display name.`,
          via === 'payout'
            ? 'Click the topup button again to retry. Not in the **2Kuli Project** community yet? Join with the button below.'
            : 'Click the topup button again to retry.',
        ]))],
      // Tombol join community hanya relevan untuk Via Payouts
      components: via === 'payout' ? [new ActionRowBuilder().addComponents(
        new ButtonBuilder().setLabel('Join community 2Kuli Project').setStyle(ButtonStyle.Link).setURL(GROUP_URL).setEmoji('🔗'),
      )] : [],
    })
    return autoDismiss(interaction, 60_000)
  }
  const existing = findOpenTicket(guild, user.id)
  if (existing) {
    await interaction.editReply(bi(`Kamu masih punya tiket yang terbuka: ${existing}`, `You still have an open ticket: ${existing}`))
    return autoDismiss(interaction, 15_000)
  }

  // Kode hanya bisa dipakai di popup ini. Kode salah / tidak bisa dipakai → tiket TIDAK dibuat;
  // buyer klik "Coba lagi" → popup terbuka lagi dengan username & bahasa terisi, kode dikosongkan.
  const promo = promoCode ? await checkPromo(promoCode, user.id, null, roblox.id, await promoLimit(user.id)) : null
  if (promo && !promo.ok) {
    await interaction.editReply({
      embeds: [new EmbedBuilder().setColor(RED).setTitle(L('❌ Kode tidak bisa dipakai', '❌ Code cannot be used'))
        .setDescription(biLines([
          `Kode **${promo.code || promoCode}**: ${promoReason(promo.reason)}`,
          'Tiket **belum dibuat**. Klik **Coba lagi**: username & bahasa sudah terisi, kolom kode sudah dikosongkan. Isi kode yang benar, atau biarkan kosong untuk beli tanpa kode.',
        ], [
          `Code **${promo.code || promoCode}**: ${promoReason(promo.reason)}`,
          'Your ticket was **not created**. Click **Try again**: your username & language are filled in and the code field is cleared. Enter a valid code, or leave it empty to buy without one.',
        ]))],
      components: [new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`ticket:retry:${via}:${lang}:${roblox.name}:${promo.reason || 'not_found'}:${(promo.code || promoCode).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 20) || '?'}`).setLabel(L('Coba lagi', 'Try again')).setStyle(ButtonStyle.Primary).setEmoji('🔁'),
      )],
    })
    return autoDismiss(interaction, 120_000)
  }
  await openTicketChannel(interaction, roblox, via, lang, promo)
}

async function openTicketChannel(interaction, roblox, via, lang, promo = null) {
  const { guild, user } = interaction
  const parent = await ticketParent(guild)
  const name = `topup-${user.username}`.toLowerCase().replace(/[^a-z0-9-_]/g, '').slice(0, 90) || `topup-${user.id}`
  const channel = await guild.channels.create({
    name,
    type: ChannelType.GuildText,
    parent,
    topic: `${TOPIC_PREFIX}${user.id} · via:${via} · lang:${lang}`,
    permissionOverwrites: [
      { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
      { id: user.id, allow: MEMBER_PERMISSIONS },
      { id: client.user.id, allow: [...MEMBER_PERMISSIONS, PermissionFlagsBits.ManageChannels] },
      ...STAFF_ROLES.map((id) => ({ id, allow: MEMBER_PERMISSIONS })),
    ],
  })
  await interaction.editReply(bi(`Tiket kamu sudah dibuat: ${channel} (pesan ini hilang otomatis)`, `Your ticket has been created: ${channel} (this message disappears automatically)`))
  autoDismiss(interaction, 15_000)

  await channel.send({
    content: `${user}`,
    embeds: [new EmbedBuilder().setColor(GOLD).setTitle(`${L('Tiket topup Robux', 'Robux topup ticket')} · ${VIA_EMOJI[via]} ${VIA_LABEL[via]}`)
      .setDescription(bi(`Halo ${user}, terima kasih sudah order di **2Kuli**! Berikut hasil pengecekan akun Roblox kamu 👇`,
        `Hi ${user}, thank you for ordering at **2Kuli**! Here is your Roblox account check 👇`))],
    components: [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('ticket:close').setLabel(L('Tutup tiket', 'Close ticket')).setStyle(ButtonStyle.Danger).setEmoji('🔒'))],
  })
  let check
  try {
    check = await verificationMessage(roblox, via)
  } catch (e) {
    // Pengecekan gagal (mis. Roblox tidak bisa dihubungi): tiket jangan buntu, buyer bisa cek ulang
    console.error(`Cek akun Roblox gagal di #${channel.name}:`, e.message)
    return channel.send({
      content: `${user}`,
      embeds: [new EmbedBuilder().setColor(RED).setTitle(L('Pengecekan akun gagal', 'Account check failed'))
        .setDescription(bi('Server Roblox sedang tidak bisa dihubungi. Klik **Masukkan username** untuk mencoba lagi.',
          'Roblox could not be reached right now. Click **Enter username** to try again.'))],
      components: [usernameButtons()],
    })
  }
  const { outcome, payout, ...msg } = check
  await channel.send(msg)
  await afterCheck(channel, roblox, outcome, payout, promo)
}

// TICKET_CATEGORY_ID boleh berisi ID kategori ATAU ID channel (dipakai kategori induknya)
async function ticketParent(guild) {
  if (!TICKET_CATEGORY_ID) return null
  const ch = await guild.channels.fetch(TICKET_CATEGORY_ID).catch(() => null)
  if (!ch) return null
  if (ch.type === ChannelType.GuildCategory) return ch.id
  return ch.parentId || null
}

/** Pesanan di tiket ini sudah dikunci (buyer sudah klik Payment)? */
async function orderLocked(channel) {
  const msgs = await channel.messages.fetch({ limit: 50 }).catch(() => null)
  return !!msgs?.some((m) => m.author.id === client.user.id && ORDER_LOCKED_MARKERS.some((x) => m.embeds?.[0]?.author?.name?.startsWith(x)))
}

/** Hapus tombol "Ganti username" dari pesan-pesan bot di tiket (dipanggil saat pesanan dikunci) */
const lockUsernameButtons = (channel) =>
  removeTicketButtons(channel, (id) => id === 'ticket:username' || id?.startsWith('ticket:recheck'))

/** Hapus tombol "Tutup tiket" setelah buyer bayar, supaya tiket yang sudah dibayar tidak ditutup */
const removeCloseButtons = (channel) => removeTicketButtons(channel, (id) => id === 'ticket:close')

async function removeTicketButtons(channel, shouldRemove) {
  const msgs = await channel.messages.fetch({ limit: 50 }).catch(() => null)
  if (!msgs) return
  for (const m of msgs.values()) {
    if (m.author.id !== client.user.id) continue
    const rows = m.components || []
    if (!rows.some((r) => r.components?.some((c) => shouldRemove(c.customId)))) continue
    const kept = rows
      .map((r) => r.components.filter((c) => !shouldRemove(c.customId)))
      .filter((cs) => cs.length)
      .map((cs) => new ActionRowBuilder().addComponents(cs.map((c) => ButtonBuilder.from(c))))
    await m.edit({ components: kept }).catch(() => {})
  }
}

async function askUsername(interaction) {
  if (await orderLocked(interaction.channel)) {
    return interaction.reply(ephemeral(bi('Pesanan di tiket ini sudah dikunci, username tidak bisa diganti lagi.', 'The order in this ticket is locked, the username can no longer be changed.')))
  }
  if (!canUseTicket(interaction)) return interaction.reply(ephemeral(bi('Hanya pembuat tiket atau admin yang bisa melakukan ini.', 'Only the ticket creator or an admin can do this.')))
  const modal = new ModalBuilder().setCustomId('ticket:username-modal').setTitle(L('Username Roblox', 'Roblox username'))
  modal.addComponents(usernameInput())
  return interaction.showModal(modal)
}

async function submitUsername(interaction) {
  const username = interaction.fields.getTextInputValue('username').trim().replace(/^@/, '')
  if (!isValidUsername(username)) {
    return interaction.reply(ephemeral(bi('Username tidak valid. Gunakan 3–20 karakter: huruf, angka, atau garis bawah (_).', 'Invalid username. Use 3–20 characters: letters, numbers, or underscore (_).')))
  }
  await interaction.deferReply()
  const user = await findUserByName(username)
  if (!user) {
    return interaction.editReply({
      embeds: [new EmbedBuilder().setColor(RED).setTitle(L('Username tidak ditemukan', 'Username not found'))
        .setDescription(biLines([
          `Akun Roblox **${username}** tidak ditemukan. Pastikan yang dimasukkan adalah **username**, bukan display name.`,
          'Belum join community **2Kuli Project**? Join dulu lewat tombol di bawah, lalu klik **Ganti username** untuk mencoba lagi.',
        ], [
          `Roblox account **${username}** was not found. Make sure you entered the **username**, not the display name.`,
          'Not in the **2Kuli Project** community yet? Join with the button below, then click **Change username** to try again.',
        ]))],
      components: [
        new ActionRowBuilder().addComponents(
          new ButtonBuilder().setLabel('Join community 2Kuli Project').setStyle(ButtonStyle.Link).setURL(GROUP_URL).setEmoji('🔗'),
        ),
        usernameButtons({ change: true }),
      ],
    })
  }
  const { outcome, payout, ...msg } = await verificationMessage(user, ticketVia(interaction.channel))
  await interaction.editReply(msg)
  await afterCheck(interaction.channel, user, outcome, payout)
}

async function recheck(interaction, robloxId) {
  if (!canUseTicket(interaction)) return interaction.reply(ephemeral(bi('Hanya pembuat tiket atau admin yang bisa melakukan ini.', 'Only the ticket creator or an admin can do this.')))
  await interaction.deferUpdate()
  const user = await findUserById(robloxId)
  const { outcome, payout, ...msg } = await verificationMessage(user, ticketVia(interaction.channel))
  await interaction.editReply(msg)
  if (outcome === 'not-member') {
    await interaction.followUp(ephemeral(bi('Masih belum terdeteksi sebagai member. Pastikan sudah klik **Join** di halaman community, lalu cek ulang beberapa detik lagi.',
      'Still not detected as a member. Make sure you clicked **Join** on the community page, then recheck in a few seconds.')))
  } else {
    await afterCheck(interaction.channel, user, outcome, payout)
  }
}

async function confirmClose(interaction) {
  if (!canUseTicket(interaction)) return interaction.reply(ephemeral(bi('Hanya pembuat tiket atau admin yang bisa menutup tiket ini.', 'Only the ticket creator or an admin can close this ticket.')))
  if (await ticketIsPaid(interaction.channel)) {
    removeCloseButtons(interaction.channel).catch(() => {})
    return interaction.reply(ephemeral(bi('🔒 Pembayaran sudah dikirim, tiket tidak bisa ditutup. Tiket akan tertutup otomatis setelah pesanan selesai.',
      '🔒 Payment has been submitted, so this ticket cannot be closed. It will close automatically once the order is complete.')))
  }
  return interaction.reply({
    content: bi('Yakin mau menutup tiket ini? Channel akan dihapus.', 'Are you sure you want to close this ticket? The channel will be deleted.'),
    components: [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('ticket:close-yes').setLabel(L('Ya, tutup', 'Yes, close')).setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId('ticket:close-no').setLabel(L('Batal', 'Cancel')).setStyle(ButtonStyle.Secondary),
    )],
    flags: MessageFlags.Ephemeral,
  })
}

async function closeTicket(interaction) {
  if (!canUseTicket(interaction) || !ticketOwnerId(interaction.channel)) return interaction.update({ content: bi('Tidak bisa menutup channel ini.', 'This channel cannot be closed.'), components: [] })
  await interaction.update({ content: bi('Menutup tiket…', 'Closing ticket…'), components: [] })
  await interaction.channel.send(bi(`🔒 Tiket ditutup oleh ${interaction.user}. Channel dihapus dalam 5 detik.`, `Ticket closed by ${interaction.user}. The channel will be deleted in 5 seconds.`))
  deleteChannelLater(interaction.channel, 5000, `Tiket ditutup oleh ${interaction.user.tag}`)
}

// ---------- Pesanan ----------
// Pricelist per metode: [jumlah Robux, harga Rp]
const ROBUX_AMOUNTS = [50, 100, 150, 200, 250, 300, 350, 400, 450, 500, 1000, 1500, 2000, 3000, 4000, 5000, 7500, 10000, 20000, 30000, 40000, 50000]
const PRICES = {
  // Via Payouts: Rp13.500 per 100 Robux, Via Username: Rp14.250 per 100 Robux (semua jumlah kelipatan 50 jadi hasilnya bulat)
  payout: ROBUX_AMOUNTS.map((r) => [r, (r * 13500) / 100]),
  username: ROBUX_AMOUNTS.map((r) => [r, (r * 14250) / 100]),
}
const basePrice = (robux, via = 'payout') => (PRICES[via] || PRICES.payout).find(([r]) => r === Number(robux))?.[1] ?? null
const discounted = (price, pct) => (price == null || !pct ? price : Math.round((price * (100 - pct)) / 100))
/** "~~Rp13.500~~ **Rp12.150**" kalau ada diskon */
const priceText = (price, pct, bold = true) => (pct
  ? `~~${rupiah(price)}~~ **${rupiah(discounted(price, pct))}**`
  : bold ? `**${rupiah(price)}**` : rupiah(price))
const rupiah = (n) => 'Rp' + n.toLocaleString('id-ID')

// ---------- Kode diskon / voucher ----------
// Buyer hanya bisa mengisi kode di popup buat tiket (di bawah pilihan bahasa). Kode salah → tiket tidak dibuat.
// Kode yang dimasukkan dibawa di customId tombol (tahan restart), kuota baru diambil saat klik Payment,
// lalu kode + nilainya dikunci di topic tiket: "promo:KODE:p:10" (persen) / "promo:KODE:a:5000" (Rupiah).
// Tidak digabung dengan diskon pricelist: otomatis dipakai yang paling hemat.
const PROMO_REASON = {
  invalid: ['Format kode tidak valid (3–20 huruf / angka).', 'Invalid code format (3–20 letters / numbers).'],
  not_found: ['Kode tidak ditemukan.', 'Code not found.'],
  inactive: ['Kode sedang tidak aktif.', 'This code is not active.'],
  not_started: ['Kode belum mulai berlaku.', 'This code is not valid yet.'],
  expired: ['Masa berlaku kode sudah habis.', 'This code has expired.'],
  limit: ['Kuota pemakaian kode sudah habis.', 'This code has reached its usage limit.'],
  used: ['Kode ini sudah dipakai untuk akun kamu.', 'This code has already been used on your account.'],
  used_roblox: ['Kode ini sudah dipakai untuk akun Roblox kamu.', 'This code has already been used on your Roblox account.'],
  unavailable: ['Kode sedang tidak bisa dicek, coba lagi sebentar.', 'Codes cannot be checked right now, please try again shortly.'],
}
const promoReason = (r) => L(...(PROMO_REASON[r] || PROMO_REASON.not_found))
const promoValueText = (p) => (p.kind === 'percent' ? `${p.value}%` : rupiah(p.value))

// Benefit: akun Discord yang masuk Top 3 Spender (total semua transaksi) boleh memakai setiap kode 2x,
// untuk username Roblox mana pun. Buyer lain 1x per akun Discord & per akun Roblox.
const TOP_PROMO_RANKS = 3
const TOP_PROMO_LIMIT = 2
async function promoLimit(discordId) {
  const r = await spenderRank(discordId).catch(() => null)
  return r && r <= TOP_PROMO_RANKS ? TOP_PROMO_LIMIT : 1
}

/** Popup (pesan ephemeral, hanya terlihat buyer) kalau kode sudah pernah dipakai akun Discord / Roblox ini */
async function alertUsedPromo(interaction, promo) {
  if (!promo || promo.ok || !['used', 'used_roblox'].includes(promo.reason)) return
  const embed = new EmbedBuilder().setColor(RED)
    .setTitle(`🚫 ${L('Kode sudah dipakai', 'Code already used')}`)
    .setDescription(biLines([
      `Kode **${promo.code}** sudah dipakai untuk akun kamu${promo.reason === 'used_roblox' ? ' (akun Roblox ini)' : ''}.`,
      (promo.limit || 1) > 1
        ? `Sebagai **Top ${TOP_PROMO_RANKS} Spender** kamu sudah memakai jatah **${promo.limit}x** untuk kode ini. Pesanan tetap bisa lanjut dengan harga normal.`
        : 'Setiap kode hanya bisa dipakai **1x per akun**. Pesanan tetap bisa lanjut dengan harga normal.',
    ], [
      `Code **${promo.code}** has already been used on your account${promo.reason === 'used_roblox' ? ' (this Roblox account)' : ''}.`,
      (promo.limit || 1) > 1
        ? `As a **Top ${TOP_PROMO_RANKS} Spender** you have used your **${promo.limit}x** allowance for this code. You can still continue your order at the normal price.`
        : 'Each code can only be used **once per account**. You can still continue your order at the normal price.',
    ]))
  await interaction.followUp({ embeds: [embed], flags: MessageFlags.Ephemeral }).catch(() => {})
}
const lockedPromo = (channel) => {
  const m = /promo:([A-Z0-9_-]{3,20}):(p|a):(\d+)(?::m(\d+))?/.exec(channel?.topic || '')
  return m ? { code: m[1], kind: m[2] === 'p' ? 'percent' : 'amount', value: Number(m[3]), min_robux: m[4] ? Number(m[4]) : null } : null
}
const promoToken = (p) => `promo:${p.code}:${p.kind === 'percent' ? 'p' : 'a'}:${p.value}${p.min_robux ? `:m${p.min_robux}` : ''}`

/** Harga akhir. deal = { pct, promo }. Diskon pricelist & kode tidak digabung: dipakai yang paling hemat.
 *  Kode dengan minimal pembelian (promo.min_robux) tidak berlaku kalau jumlah Robux di bawahnya (belowMin). */
function quote(robux, via, { pct = 0, promo = null } = {}) {
  const base = basePrice(robux, via)
  const byPct = discounted(base, pct)
  const belowMin = !!(promo?.min_robux && robux < promo.min_robux)
  if (belowMin) return { base, price: byPct, pct: byPct < base ? pct : 0, promo: null, belowMin }
  const byPromo = !promo || base == null ? null
    : promo.kind === 'percent' ? discounted(base, Math.min(100, promo.value)) : Math.max(0, base - promo.value)
  if (byPromo != null && byPromo < byPct) return { base, price: byPromo, pct: 0, promo }
  return { base, price: byPct, pct: byPct < base ? pct : 0, promo: null }
}
const totalText = (q) => (q.price < q.base ? `~~${rupiah(q.base)}~~ **${rupiah(q.price)}**` : `**${rupiah(q.price)}**`)
const dealSuffix = (q) => (q.promo ? ` (${L('kode', 'code')} ${q.promo.code})` : q.pct ? ` (${L('diskon', 'discount')} ${q.pct}%)` : '')
const dealField = (q) => (q.promo
  ? [{ name: L('Kode', 'Code'), value: `🎟️ ${q.promo.code} (-${promoValueText(q.promo)})`, inline: true }]
  : q.pct ? [{ name: L('Diskon', 'Discount'), value: `🏷️ ${q.pct}%`, inline: true }] : [])
const okPromo = (promo) => (promo?.ok ? promo : null)

/** Baris info kode di langkah 1 / 2 */
function promoLines(promo, q) {
  if (!promo) return []
  if (!promo.ok) return [`⚠️ ${L(`Kode **${promo.code}** tidak bisa dipakai: ${promoReason(promo.reason)}`, `Code **${promo.code}** cannot be used: ${promoReason(promo.reason)}`)}`]
  const min = promo.min_robux ? robuxText(promo.min_robux) : ''
  let line = `🎟️ ${L(`Kode **${promo.code}** terpasang: potongan **${promoValueText(promo)}**${min ? ` untuk pembelian minimal **${min}**` : ''}.`,
    `Code **${promo.code}** applied: **${promoValueText(promo)}** off${min ? ` on purchases of at least **${min}**` : ''}.`)}`
  if ((promo.limit || 1) > 1) line += `\n👑 ${L(`Top ${TOP_PROMO_RANKS} Spender: kamu bisa pakai kode ini **${promo.limit}x** (sisa **${promo.limit - (promo.used || 0)}x**).`, `Top ${TOP_PROMO_RANKS} Spender: you can use this code **${promo.limit}x** (**${promo.limit - (promo.used || 0)}x** left).`)}`
  if (q?.belowMin) return [line, `⚠️ ${L(`Pesanan ini di bawah ${min}, jadi kode **tidak berlaku** dan harga normal. Tambah jumlah Robux supaya kode terpakai.`, `This order is below ${min}, so the code **does not apply** and the normal price is used. Increase the Robux amount to use the code.`)}`]
  if (q && !q.promo) return [line, `-# ${L('Diskon pricelist lebih hemat untuk jumlah ini, jadi kode tidak dipakai (tidak digabung).', 'The pricelist discount is cheaper for this amount, so the code is not used (not combined).')}`]
  return [line]
}

function promoLabel(value = '') {
  const input = new TextInputBuilder().setCustomId('promo').setPlaceholder('contoh / e.g. HEMAT10')
    .setStyle(TextInputStyle.Short).setMaxLength(20).setRequired(false)
  if (value) input.setValue(value)
  return new LabelBuilder()
    .setLabel('Kode diskon / voucher (opsional)')
    .setDescription('Kosongkan kalau tidak punya / Leave empty if you have none')
    .setTextInputComponent(input)
}

const robuxText = (n) => `R$ ${n.toLocaleString('id-ID')}`

/** Step 1: pilih jumlah Robux */
function orderSelectMessage(robloxId, robloxName, selected, via = 'payout', promo = null) {
  const deal = { pct: discountPct, promo: okPromo(promo) }
  const code = deal.promo?.code || ''
  // Kode dengan minimal pembelian: menu hanya berisi jumlah yang dapat potongan (tanpa kode = semua jumlah)
  const min = deal.promo?.min_robux || 0
  const eligible = PRICES[via].filter(([n]) => n >= min)
  const options = min && eligible.length ? eligible : PRICES[via]
  const filtered = options.length < PRICES[via].length
  const embed = new EmbedBuilder()
    .setColor(GOLD)
    .setAuthor({ name: L('Langkah 1 · Pilih jumlah', 'Step 1 · Choose amount') })
    .setTitle(L('Mau topup berapa Robux?', 'How much Robux would you like?'))
    .setDescription([
      `${L('Akun tujuan', 'Account')}: **${robloxName}**`,
      `${L('Metode', 'Method')}: **${VIA_EMOJI[via]} ${VIA_LABEL[via]}**`,
      ...(selected ? [`${L('Pilihan sebelumnya', 'Previous choice')}: **${robuxText(selected)}**`] : []),
      ...(discountPct ? [`🏷️ ${L(`Sedang diskon **${discountPct}%**, harga di menu sudah termasuk diskon.`, `**${discountPct}% OFF** right now, menu prices already include the discount.`)}`] : []),
      ...promoLines(promo),
      ...(filtered ? [`-# ${L(`Menu hanya menampilkan jumlah yang dapat potongan kode **${code}** (mulai ${robuxText(min)}). Mau jumlah lain? Tutup tiket ini lalu buka tiket baru tanpa kode.`, `The menu only shows amounts that get the **${code}** discount (from ${robuxText(min)}). Want another amount? Close this ticket and open a new one without a code.`)}`] : []),
      '',
      bi('Pilih jumlah Robux dari menu di bawah.', 'Choose the Robux amount from the menu below.'),
    ].join('\n'))
  const menu = new StringSelectMenuBuilder()
    .setCustomId(`order:select:${robloxId}:${robloxName}:${code}`)
    .setPlaceholder(L('Pilih jumlah Robux…', 'Choose Robux amount…'))
    .addOptions(options.map(([n, price]) => {
      const q = quote(n, via, deal)
      return {
        label: `${robuxText(n)} · ${rupiah(q.price)}`,
        ...(q.price < price ? { description: `${L('Normal', 'Normally')} ${rupiah(price)} · ${q.promo ? `${L('kode', 'code')} ${q.promo.code}` : `-${q.pct}%`}` } : {}),
        value: String(n),
        emoji: '💎',
      }
    }))
  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(menu)] }
}

/** Step 2: konfirmasi pesanan */
function orderConfirmMessage(robloxId, robloxName, robux, via = 'payout', promo = null, pct = discountPct) {
  const q = quote(robux, via, { pct, promo: okPromo(promo) })
  const code = okPromo(promo)?.code || ''
  const embed = new EmbedBuilder()
    .setColor(GOLD)
    .setAuthor({ name: L('Langkah 2 · Konfirmasi pesanan', 'Step 2 · Confirm order') })
    .setTitle(L('Pastikan pesanan kamu sudah benar', 'Make sure your order is correct'))
    .addFields(
      { name: L('Akun Roblox', 'Roblox account'), value: robloxName, inline: true },
      { name: L('Jumlah', 'Amount'), value: `**${robuxText(robux)}**`, inline: true },
      { name: L('Total bayar', 'Total'), value: totalText(q), inline: true },
      { name: L('Metode', 'Method'), value: `${VIA_EMOJI[via]} ${VIA_LABEL[via]}`, inline: true },
      ...dealField(q),
    )
    .setDescription([
      ...promoLines(promo, q),
      bi('Cek lagi jumlah Robux dan totalnya. Kalau sudah benar, klik **Payment** untuk lanjut ke pembayaran.',
        'Double-check the Robux amount and total. If everything is correct, click **Payment** to continue.'),
    ].join('\n'))
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`order:edit:${robloxId}:${robloxName}:${robux}:${code}`).setLabel(L('Edit pesanan', 'Edit order')).setStyle(ButtonStyle.Primary).setEmoji('✏️'),
    new ButtonBuilder().setCustomId(`order:pay:${robloxId}:${robloxName}:${robux}:${code}`).setLabel('Payment').setStyle(ButtonStyle.Success).setEmoji('💳'),
    new ButtonBuilder().setCustomId('order:cancel').setLabel(L('Cancel pesanan', 'Cancel order')).setStyle(ButtonStyle.Danger).setEmoji('✖️'),
  )
  return { embeds: [embed], components: [row] }
}

async function handleOrder(interaction) {
  const [, action, robloxId, robloxName, robuxStr, codeArg] = interaction.customId.split(':')
  const ownerOnly = ['approve', 'reject'].includes(action)
  if (ownerOnly ? !isStaff(interaction.member) && !OWNER_IDS.includes(interaction.user.id) : !canUseTicket(interaction)) {
    return interaction.reply(ephemeral(ownerOnly
      ? bi('Hanya owner yang bisa memilih ini.', 'Only owners can choose this.')
      : bi('Hanya pembuat tiket yang bisa mengatur pesanan ini.', 'Only the ticket creator can manage this order.')))
  }

  const via = ticketVia(interaction.channel)
  const buyerId = ticketOwnerId(interaction.channel) || interaction.user.id
  // Kode yang dibawa di customId dicek ulang (bisa saja sudah habis / dinonaktifkan di website)
  const ref = `discord:${interaction.channel.id}`
  const promoOf = async (code) => (code ? checkPromo(code, buyerId, ref, robloxId, await promoLimit(buyerId)) : null)
  if (action === 'select') {
    const robux = Number(interaction.values[0])
    const code = robuxStr // select: order:select:id:name:KODE
    if (!code) return interaction.update(orderConfirmMessage(robloxId, robloxName, robux, via))
    await interaction.deferUpdate()
    const promo = await promoOf(code)
    await interaction.editReply(orderConfirmMessage(robloxId, robloxName, robux, via, promo))
    return alertUsedPromo(interaction, promo)
  }
  if (action === 'edit') {
    if (!codeArg) return interaction.update(orderSelectMessage(robloxId, robloxName, Number(robuxStr), via))
    await interaction.deferUpdate()
    const promo = await promoOf(codeArg)
    await interaction.editReply(orderSelectMessage(robloxId, robloxName, Number(robuxStr), via, promo))
    return alertUsedPromo(interaction, promo)
  }
  if (action === 'promo' || action === 'pcode') {
    // Tombol 🎟️ dari pesan lama: kode sekarang hanya bisa diisi saat membuat tiket
    await interaction.reply(ephemeral(bi('🎟️ Kode diskon hanya bisa diisi **saat membuat tiket**. Kalau mau pakai kode, tutup tiket ini lalu buka tiket baru dan isi kodenya di popup.',
      '🎟️ Promo codes can only be entered **when creating a ticket**. To use a code, close this ticket and open a new one, then enter the code in the popup.')))
    return autoDismiss(interaction, 20_000)
  }
  if (action === 'pay') {
    const robux = Number(robuxStr)
    const pct = discountPct // diskon pricelist dikunci saat ini
    await interaction.deferUpdate()
    let promo = codeArg ? await promoOf(codeArg) : null
    if (promo && !promo.ok) {
      // Kode jadi tidak berlaku sejak dipasang (mis. akun ini sudah memakainya di tiket lain): tampilkan dulu, buyer klik Payment lagi
      await interaction.editReply(orderConfirmMessage(robloxId, robloxName, robux, via, promo))
      return alertUsedPromo(interaction, promo)
    }
    let q = quote(robux, via, { pct, promo: okPromo(promo) })
    if (q.promo) {
      // Ambil kuota kode secara atomik. Gagal (mis. kuota baru saja habis) → harga kembali, buyer klik Payment lagi
      const claimed = await redeemPromo(q.promo.code, buyerId, ref, { id: robloxId, name: robloxName }, promo?.limit || 1)
      if (!claimed?.ok) {
        promo = { ok: false, code: q.promo.code, reason: claimed?.reason || 'unavailable' }
        await interaction.editReply(orderConfirmMessage(robloxId, robloxName, robux, via, promo))
        return alertUsedPromo(interaction, promo)
      }
      q = quote(robux, via, { pct, promo: { code: claimed.code, kind: claimed.kind, value: claimed.value, min_robux: promo.min_robux ?? null } })
      if (!q.promo) await releasePromo(ref) // nilai kode berubah & ternyata tidak lebih hemat
    }
    const done = orderConfirmMessage(robloxId, robloxName, robux, via, q.promo ? { ok: true, ...q.promo } : null, q.pct)
    done.embeds[0].setColor(GREEN).setAuthor({ name: L('Pesanan dikonfirmasi ✅', 'Order confirmed ✅') }).setTitle(`${robuxText(robux)} · ${rupiah(q.price)}`)
      .setDescription(bi('Pesanan sudah dikunci.', 'The order is locked.'))
    await interaction.editReply({ embeds: done.embeds, components: [] })
    const topic = (interaction.channel.topic || '').replace(/ · disc:\d+/, '').replace(/ · promo:\S+/, '')
    await interaction.channel.setTopic(`${topic} · disc:${q.pct}${q.promo ? ` · ${promoToken(q.promo)}` : ''}`)
      .catch((e) => console.error('Gagal mengunci diskon di topic:', e.message))
    await lockUsernameButtons(interaction.channel)
    return interaction.channel.send(paymentDetailMessage('qris', robloxId, robloxName, robux, via, q)) // pembayaran hanya via QRIS
  }
  if (action === 'cancel') {
    return interaction.reply({
      content: bi('Yakin mau membatalkan pesanan? Tiket akan ditutup.', 'Are you sure you want to cancel the order? The ticket will be closed.'),
      components: [new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('ticket:close-yes').setLabel(L('Ya, batalkan', 'Yes, cancel')).setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId('ticket:close-no').setLabel(L('Tidak jadi', 'Keep order')).setStyle(ButtonStyle.Secondary),
      )],
      flags: MessageFlags.Ephemeral,
    })
  }
  if (action === 'approve') {
    await interaction.update({ content: bi(`✅ Dicek manual oleh ${interaction.user}: eligible.`, `✅ Checked manually by ${interaction.user}: eligible.`), components: [] })
    return interaction.channel.send(orderSelectMessage(robloxId, robloxName, null, via, robuxStr ? await checkPromo(robuxStr, buyerId, null, robloxId, await promoLimit(buyerId)) : null))
  }
  if (action === 'reject') {
    await interaction.update({ content: bi(`❌ Dicek manual oleh ${interaction.user}: tidak eligible.`, `❌ Checked manually by ${interaction.user}: not eligible.`), components: [] })
    await interaction.channel.send(bi('Mohon maaf 🙏 akun kamu **belum memenuhi syarat** menerima payout dari community (minimal 14 hari menjadi member). Silakan buka tiket baru nanti. Tiket ditutup dalam 60 detik.',
      'Sorry 🙏 your account is **not eligible yet** to receive a community payout (must be a member for at least 14 days). Please open a new ticket later. This ticket closes in 60 seconds.'))
    deleteChannelLater(interaction.channel, AUTO_CLOSE_SECONDS * 1000, 'Buyer tidak eligible (cek manual)')
  }
}

// ---------- Pembayaran ----------
const verifierMentions = () => PAYMENT_VERIFIER_IDS.map((id) => `<@${id}>`).join(' ')

// Metode pembayaran
const BANK = {
  name: process.env.BANK_NAME || '',
  number: process.env.BANK_ACCOUNT_NUMBER || '',
  holder: process.env.BANK_ACCOUNT_NAME || '',
}
const METHOD_LABEL = { bank: 'Transfer bank', qris: 'QRIS' } // dipakai juga di catatan dashboard
const methodLabel = (method) => (method === 'bank' ? L('Transfer bank', 'Bank transfer') : METHOD_LABEL[method] || method)

/** Step 3: detail pembayaran (sekarang selalu QRIS; cabang bank disimpan kalau nanti dibuka lagi) */
function paymentDetailMessage(method, robloxId, robloxName, robux, via = 'payout', q = quote(robux, via)) {
  const ids = `${robloxId}:${robloxName}:${robux}`
  const total = rupiah(q.price)
  const embed = new EmbedBuilder()
    .setColor(GOLD)
    .setAuthor({ name: `${L('Langkah 3 · Pembayaran', 'Step 3 · Payment')} · ${methodLabel(method)}` })
    .setTitle(`${L('Total bayar', 'Total')}: ${total}${dealSuffix(q)}`)
  let files = []

  if (method === 'bank') {
    const ready = BANK.name && BANK.number && BANK.holder
    if (!ready) console.warn('Detail rekening bank belum diisi di .env (BANK_NAME, BANK_ACCOUNT_NUMBER, BANK_ACCOUNT_NAME)')
    if (ready) {
      embed.addFields(
        { name: 'Bank', value: BANK.name, inline: true },
        { name: L('No. rekening', 'Account number'), value: `\`${BANK.number}\``, inline: true },
        { name: L('Atas nama', 'Account name'), value: BANK.holder, inline: true },
      )
    }
    embed.setDescription(biLines([
      `Pesanan: **${robuxText(robux)}** untuk akun **${robloxName}**`,
      ready ? `1. Transfer **tepat ${total}** ke rekening di bawah` : '1. Owner akan mengirim detail rekening di channel ini',
      '2. **Kirim screenshot bukti transfer** di channel ini, otomatis diteruskan ke owner untuk dicek',
    ], [
      `Order: **${robuxText(robux)}** for account **${robloxName}**`,
      ready ? `1. Transfer **exactly ${total}** to the account below` : '1. The owner will send the bank details in this channel',
      '2. **Send a screenshot of your transfer receipt** in this channel, it is forwarded to the owner automatically',
    ]))
  } else {
    const hasQris = existsSync(QRIS_FILE)
    embed.setDescription(biLines([
      `Pesanan: **${robuxText(robux)}** untuk akun **${robloxName}**`,
      hasQris ? `1. Scan **QRIS** di bawah dan bayar **tepat ${total}**` : '1. Owner akan mengirim QRIS di channel ini',
      '2. **Kirim screenshot bukti pembayaran** di channel ini, otomatis diteruskan ke owner untuk dicek',
    ], [
      `Order: **${robuxText(robux)}** for account **${robloxName}**`,
      hasQris ? `1. Scan the **QRIS** below and pay **exactly ${total}**` : '1. The owner will send the QRIS in this channel',
      '2. **Send a screenshot of your payment receipt** in this channel, it is forwarded to the owner automatically',
    ]))
    if (hasQris) {
      const qrisName = `qris${extname(QRIS_FILE) || '.png'}`
      embed.setImage(`attachment://${qrisName}`)
      files = [{ attachment: QRIS_FILE, name: qrisName }]
    }
  }

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`pay:change:${ids}:${method}`).setLabel(L('Ubah jumlah Robux', 'Change Robux amount')).setStyle(ButtonStyle.Primary).setEmoji('✏️'),
    cancelPayButton(`${ids}:${method}`),
  )
  return { embeds: [embed], components: [row, currencyRow(q.price)], files, attachments: [] }
}

/** Tombol konversi harga ke 5 mata uang (kurs live) */
function currencyRow(idr) {
  return new ActionRowBuilder().addComponents(Object.entries(CURRENCIES).map(([code, c]) =>
    new ButtonBuilder().setCustomId(`fx:${code}:${idr}`).setLabel(code).setEmoji(c.flag).setStyle(ButtonStyle.Secondary)))
}

async function handleCurrency(interaction) {
  const [, code, idrStr] = interaction.customId.split(':')
  const idr = Number(idrStr)
  const c = CURRENCIES[code]
  if (!c || !idr) return interaction.reply(ephemeral(bi('Mata uang tidak dikenal.', 'Unknown currency.')))
  await interaction.deferReply({ flags: MessageFlags.Ephemeral })
  try {
    const fx = await convertIdr(idr, code)
    const embed = new EmbedBuilder()
      .setColor(GOLD)
      .setAuthor({ name: `${c.flag} ${L(`Konversi ke ${c.name}`, `Converted to ${c.nameEn}`)}` })
      .setTitle(`${rupiah(idr)} ≈ ${formatMoney(fx.amount, code)}`)
      .addFields(
        { name: L('Kurs', 'Rate'), value: `1 ${code} = ${rupiah(Math.round(fx.idrPerUnit))}`, inline: true },
        { name: L('Negara', 'Country'), value: curLang() === 'both' && c.country !== c.countryEn ? `${c.country} / ${c.countryEn}` : L(c.country, c.countryEn), inline: true },
      )
      .setDescription(bi('Pembayaran tetap dalam **Rupiah** sesuai total di atas. Angka ini hanya perkiraan, bisa beda sedikit dengan kurs bank / e-wallet kamu.',
        'Payment is still made in **Rupiah (IDR)** as shown in the total above. This is only an estimate and may differ slightly from your bank / e-wallet rate.'))
      .setFooter({ text: `${L('Kurs live', 'Live rate')} · ${fx.source}` })
      .setTimestamp(fx.updatedAt)
    await interaction.editReply({ embeds: [embed] })
  } catch (err) {
    await interaction.editReply(`⚠️ ${err.message}`)
  }
  return autoDismiss(interaction, 60_000)
}

/** Screenshot bukti terbaru yang dikirim buyer di channel tiket */
async function findProof(channel, buyerId, messageId) {
  const isImage = (a) => (a.contentType || '').startsWith('image/')
  if (messageId) {
    const m = await channel.messages.fetch(messageId).catch(() => null)
    const a = m?.attachments.find(isImage)
    return a ? { message: m, attachment: a } : null
  }
  const msgs = await channel.messages.fetch({ limit: 50 })
  for (const m of msgs.values()) { // terbaru dulu
    if (m.author.id !== buyerId) continue
    const a = m.attachments.find(isImage)
    if (a) return { message: m, attachment: a }
  }
  return null
}

/** Tombol cancel di pesan pembayaran; data pesanan ikut disimpan supaya bukti yang diupload bisa langsung diproses */
function cancelPayButton(data) {
  return new ButtonBuilder().setCustomId(`order:cancel:${data}`).setLabel(L('Cancel pesanan', 'Cancel order')).setStyle(ButtonStyle.Danger).setEmoji('✖️')
}

/** Jumlah diubah: perbarui pesan "Pesanan dikonfirmasi ✅" sesuai jumlah & total baru */
async function updateLockedOrder(channel, robloxId, robloxName, robux, via, q) {
  const msgs = await channel.messages.fetch({ limit: 50 })
  const locked = msgs.find((m) => m.author.id === client.user.id && ORDER_LOCKED_MARKERS.some((t) => m.embeds?.[0]?.author?.name?.startsWith(t)))
  if (!locked) return
  const done = orderConfirmMessage(robloxId, robloxName, robux, via, q.promo ? { ok: true, ...q.promo } : null, q.pct)
  done.embeds[0].setColor(GREEN).setAuthor({ name: L('Pesanan dikonfirmasi ✅', 'Order confirmed ✅') }).setTitle(`${robuxText(robux)} · ${rupiah(q.price)}`)
    .setDescription(bi('Pesanan sudah dikunci. Jumlah Robux masih bisa diubah sebelum kirim bukti bayar.', 'The order is locked. The Robux amount can still be changed before sending the payment proof.'))
  await locked.edit({ embeds: done.embeds })
}

/** Tombol owner: tutup tiket + hapus transaksinya dari data */
const ownerCloseButton = () => new ButtonBuilder().setCustomId('pay:close').setLabel(L('Close ticket', 'Close ticket')).setStyle(ButtonStyle.Secondary).setEmoji('🔒')

/** Teruskan bukti bayar ke owner (pesan "Menunggu konfirmasi pembayaran" + tombol konfirmasi) */
async function submitPayment(channel, { robloxId, robloxName, robux, method }, proof) {
  const via = ticketVia(channel)
  const q = quote(robux, via, { pct: lockedDiscount(channel), promo: lockedPromo(channel) })
  const amount = q.price
  const buyerId = ticketOwnerId(channel)
  paidTickets.add(channel.id)
  removeCloseButtons(channel).catch(() => {})
  const embed = new EmbedBuilder()
    .setColor(GOLD)
    .setAuthor({ name: L('Menunggu konfirmasi pembayaran', 'Waiting for payment confirmation') })
    .setTitle(`${robuxText(robux)} · ${rupiah(amount)}`)
    .addFields(
      { name: L('Akun Roblox', 'Roblox account'), value: robloxName, inline: true },
      { name: 'Buyer', value: `<@${buyerId}>`, inline: true },
      { name: L('Metode', 'Method'), value: methodLabel(method), inline: true },
      { name: L('Bukti', 'Proof'), value: `[${L('Lihat screenshot', 'View screenshot')}](${proof.message.url})`, inline: true },
    )
    .setImage(proof.attachment.url)
    .setDescription(biLines(
      ['Buyer sudah melakukan pembayaran. Cek mutasi rekening, lalu konfirmasi.', 'Hanya Thalvior yang bisa mengonfirmasi.'],
      ['The buyer has made the payment. Check the account statement, then confirm.', 'Only Thalvior can confirm.'],
    ))
  const ids = `${robloxId}:${robloxName}:${robux}:${proof.message.id}:${method}`
  return channel.send({
    content: `${ownerMentions()} ` + bi(`buyer **${robloxName}** sudah bayar **${rupiah(amount)}**. Mohon dicek ya.`, `buyer **${robloxName}** has paid **${rupiah(amount)}**. Please check.`),
    allowedMentions: { users: OWNER_IDS },
    embeds: [embed],
    components: [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`pay:confirm:${ids}`).setLabel(L('Konfirmasi pembayaran', 'Confirm payment')).setStyle(ButtonStyle.Success).setEmoji('💰'),
      new ButtonBuilder().setCustomId(`pay:reject:${ids}`).setLabel(L('Pembayaran tidak valid', 'Invalid payment')).setStyle(ButtonStyle.Danger),
      ownerCloseButton(),
    )],
  })
}

const proofLocks = new Set()
/** Buyer upload gambar di tiket yang sedang menunggu bukti bayar → langsung diteruskan ke owner (tanpa klik "Sudah bayar") */
async function autoSubmitProof(message) {
  const channel = message.channel
  if (!message.inGuild() || ticketOwnerId(channel) !== message.author.id) return
  const attachment = message.attachments.find((a) => (a.contentType || '').startsWith('image/'))
  if (!attachment || proofLocks.has(channel.id)) return
  proofLocks.add(channel.id)
  try {
    const msgs = await channel.messages.fetch({ limit: 50 })
    // Pesan pembayaran terbaru yang masih menunggu bukti: tombol cancel berisi data pesanan, atau tombol lama "Sudah bayar"
    let pending = null
    for (const m of msgs.values()) {
      if (m.author.id !== client.user.id) continue
      const id = m.components.flatMap((r) => r.components).map((c) => c.customId).find((c) => /^(order:cancel|pay:done|pay:confirm):[^:]+:/.test(c || ''))
      if (id) { pending = { message: m, id }; break }
    }
    if (!pending) return
    const parts = pending.id.split(':')
    if (parts[1] === 'confirm') {
      // Bukti baru saat masih menunggu konfirmasi → pesan lama ditandai diganti, kirim ulang dengan gambar baru
      parts.splice(5, 1) // buang ID pesan bukti lama
      const old = pending.message.embeds[0]
      await pending.message.edit({
        content: '',
        embeds: old ? [EmbedBuilder.from(old).setColor(GREY).setAuthor({ name: L('Bukti diganti dengan yang baru ⤵️', 'Proof replaced with a newer one ⤵️') })] : [],
        components: [],
      })
    } else {
      await pending.message.edit({ components: [] })
    }
    const [, , robloxId, robloxName, robuxStr, method = 'qris'] = parts
    await withLang(ticketLang(channel), () => submitPayment(channel, { robloxId, robloxName, robux: Number(robuxStr), method }, { message, attachment }))
  } finally {
    proofLocks.delete(channel.id)
  }
}

async function handlePayment(interaction) {
  const [, action, robloxId, robloxName, robuxStr, p5, p6] = interaction.customId.split(':')
  // done: p5 = metode · confirm/reject: p5 = ID pesan bukti, p6 = metode
  const proofMsgId = action === 'done' ? null : p5
  const method = (action === 'done' ? p5 : p6) || 'bank'
  const robux = Number(robuxStr)
  const via = ticketVia(interaction.channel)
  const q = quote(robux, via, { pct: lockedDiscount(interaction.channel), promo: lockedPromo(interaction.channel) })
  const amount = q.price
  const buyerId = ticketOwnerId(interaction.channel)

  // Buyer memilih / mengganti metode pembayaran
  if (['bank', 'qris', 'choose'].includes(action)) {
    if (!canUseTicket(interaction)) return interaction.reply(ephemeral(bi('Hanya pembuat tiket yang bisa memilih metode pembayaran.', 'Only the ticket creator can choose the payment method.')))
    // Tombol lama (Transfer bank / Ganti metode) dari pesan sebelum perubahan → langsung QRIS
    return interaction.update(paymentDetailMessage('qris', robloxId, robloxName, robux, via, q))
  }

  // Buyer klik "Sudah bayar"
  if (action === 'done') {
    if (!canUseTicket(interaction)) return interaction.reply(ephemeral(bi('Hanya pembuat tiket yang bisa melakukan ini.', 'Only the ticket creator can do this.')))
    const proof = await findProof(interaction.channel, buyerId)
    if (!proof) {
      await interaction.reply(ephemeral(bi('📸 Kirim dulu **screenshot bukti transfer** di channel ini (upload gambar), lalu klik **Sudah bayar** lagi.',
        '📸 Please send a **screenshot of your payment receipt** in this channel first (upload an image), then click **I have paid** again.')))
      return autoDismiss(interaction, 20_000)
    }
    await interaction.update({ components: [] })
    return submitPayment(interaction.channel, { robloxId, robloxName, robux, method }, proof)
  }

  // Buyer mengubah jumlah Robux sebelum kirim bukti bayar → pilih jumlah baru → QRIS dengan nominal baru
  if (action === 'change' || action === 'amount' || action === 'back') {
    if (!canUseTicket(interaction)) return interaction.reply(ephemeral(bi('Hanya pembuat tiket yang bisa mengubah pesanan.', 'Only the ticket creator can change the order.')))
    const deal = { pct: lockedDiscount(interaction.channel), promo: lockedPromo(interaction.channel) }
    const m = action === 'change' ? p5 : robuxStr // change: ...:robux:metode · amount/back: ...:metode
    if (action === 'change') {
      const current = robux
      const embed = EmbedBuilder.from(interaction.message.embeds[0])
        .setAuthor({ name: L('Ubah jumlah Robux', 'Change Robux amount') })
        .setDescription(bi(`Pesanan sekarang: **${robuxText(current)}**. Pilih jumlah baru dari menu di bawah, QRIS dengan nominal baru akan muncul.`,
          `Current order: **${robuxText(current)}**. Choose a new amount below and a QRIS with the new total will appear.`))
        .setImage(null)
      const menu = new StringSelectMenuBuilder().setCustomId(`pay:amount:${robloxId}:${robloxName}:${m}`)
        .setPlaceholder(L('Pilih jumlah Robux…', 'Choose Robux amount…'))
        .addOptions(PRICES[via].map(([n, price]) => {
          const qq = quote(n, via, deal)
          return {
            label: `${robuxText(n)} · ${rupiah(qq.price)}`,
            ...(qq.price < price ? { description: `${L('Normal', 'Normally')} ${rupiah(price)} · ${qq.promo ? `${L('kode', 'code')} ${qq.promo.code}` : `-${qq.pct}%`}` } : {}),
            value: String(n), emoji: '💎', default: n === current,
          }
        }))
      return interaction.update({
        embeds: [embed], files: [], attachments: [],
        components: [new ActionRowBuilder().addComponents(menu), new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId(`pay:back:${robloxId}:${robloxName}:${m}:${current}`).setLabel(L('Batal ubah', 'Keep current amount')).setStyle(ButtonStyle.Secondary),
          cancelPayButton(`${robloxId}:${robloxName}:${current}:${m}`),
        )],
      })
    }
    const newRobux = action === 'back' ? Number(p5) : Number(interaction.values[0])
    const nq = quote(newRobux, via, deal)
    await interaction.update(paymentDetailMessage(m, robloxId, robloxName, newRobux, via, nq))
    if (action === 'amount') await updateLockedOrder(interaction.channel, robloxId, robloxName, newRobux, via, nq).catch((e) => console.error('Update pesanan terkunci gagal:', e.message))
    return
  }

  // Owner: tutup tiket + hapus transaksi tiket ini dari data
  if (action === 'close' || action === 'closeyes') {
    if (!OWNER_IDS.includes(interaction.user.id) && !PAYMENT_VERIFIER_IDS.includes(interaction.user.id)) {
      return interaction.reply(ephemeral(bi('🔒 Hanya owner yang bisa menutup tiket ini.', '🔒 Only owners can close this ticket.')))
    }
    if (action === 'close') {
      return interaction.reply({
        content: bi('Tutup tiket ini? Transaksinya (kalau sudah tercatat) **dihapus dari data** dan kode promo yang dipakai dikembalikan.',
          'Close this ticket? Its transaction (if recorded) is **deleted from the data** and any promo code used is released.'),
        components: [new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId('pay:closeyes').setLabel(L('Ya, tutup & hapus', 'Yes, close & delete')).setStyle(ButtonStyle.Danger),
          new ButtonBuilder().setCustomId('ticket:close-no').setLabel(L('Batal', 'Cancel')).setStyle(ButtonStyle.Secondary),
        )],
        flags: MessageFlags.Ephemeral,
      })
    }
    await interaction.update({ content: bi('Menutup tiket…', 'Closing ticket…'), components: [] })
    let deleted = false
    try {
      deleted = await deleteTicketTransaction(`discord:${interaction.channel.id}`)
    } catch (e) {
      console.error('Hapus transaksi tiket gagal:', e.message)
      return interaction.editReply(`❌ Gagal menghapus transaksi: ${e.message}
Tiket TIDAK ditutup, coba lagi.`)
    }
    if (deleted) refreshTopSpender()
    await interaction.channel.send(bi(`🔒 Tiket ditutup oleh ${interaction.user}${deleted ? ', transaksinya sudah dihapus dari data' : ''}. Channel dihapus dalam 5 detik.`,
      `Ticket closed by ${interaction.user}${deleted ? ', its transaction was deleted from the data' : ''}. The channel will be deleted in 5 seconds.`))
    return deleteChannelLater(interaction.channel, 5000, `Tiket ditutup owner ${interaction.user.tag}`)
  }

  // Konfirmasi / tolak: hanya thalviorr
  if (!PAYMENT_VERIFIER_IDS.includes(interaction.user.id)) {
    return interaction.reply(ephemeral(bi('🔒 Hanya Thalvior yang bisa mengonfirmasi pembayaran.', '🔒 Only Thalvior can confirm payments.')))
  }

  if (action === 'confirm') {
    await interaction.deferUpdate()
    const proof = await findProof(interaction.channel, buyerId, proofMsgId)
    const buyer = await interaction.client.users.fetch(buyerId).catch(() => null)
    const roblox = await findUserById(robloxId).catch(() => ({ displayName: robloxName }))
    let result
    try {
      result = await recordTransaction({
        ref: `discord:${interaction.channel.id}`,
        discordId: buyerId,
        robloxId: Number(robloxId),
        robloxName,
        displayName: roblox.displayName,
        robux,
        amount,
        via,
        promoCode: q.promo?.code || null,
        notes: `${VIA_LABEL[via]} · ${METHOD_LABEL[method] || 'Transfer'}${q.promo ? ` · Kode ${q.promo.code} (-${promoValueText(q.promo)}, normal ${rupiah(q.base)})` : q.pct ? ` · Diskon ${q.pct}% (normal ${rupiah(q.base)})` : ''} · Tiket Discord #${interaction.channel.name}${buyer ? ` · ${buyer.username}` : ''}`,
        proof: proof ? { url: proof.attachment.url, contentType: proof.attachment.contentType } : null,
      })
    } catch (e) {
      console.error('Gagal mencatat transaksi:', e)
      return interaction.followUp(ephemeral(bi(`❌ Gagal mencatat ke dashboard: ${e.message}\nPembayaran BELUM dikonfirmasi, coba klik lagi.`, 'Failed to record on the dashboard. The payment is NOT confirmed yet, please click again.')))
    }

    const done = EmbedBuilder.from(interaction.message.embeds[0])
      .setColor(GREEN)
      .setAuthor({ name: L('Pembayaran dikonfirmasi ✅', 'Payment confirmed ✅') })
      .setDescription(`${L('Dikonfirmasi oleh', 'Confirmed by')} ${interaction.user} · ${new Date().toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' })} WIB\n` +
        (result.duplicate
          ? bi('Transaksi ini sudah tercatat sebelumnya di dashboard.', 'This transaction was already recorded on the dashboard.')
          : bi(`Tercatat otomatis di dashboard website${result.proofSaved ? ' (dengan foto bukti)' : ' (foto bukti gagal disimpan)'}.`,
            `Recorded automatically on the website dashboard${result.proofSaved ? ' (with proof image)' : ' (proof image failed to save)'}.`)))
    await interaction.editReply({ embeds: [done], components: [new ActionRowBuilder().addComponents(ownerCloseButton())], content: '' })
    if (!result.duplicate) refreshTopSpender()
    if (q.promo) await confirmPromo(`discord:${interaction.channel.id}`, result.row.id)

    // Untuk buyer
    await interaction.channel.send({
      content: `<@${buyerId}>`,
      embeds: [new EmbedBuilder().setColor(GREEN).setAuthor({ name: L('Langkah 4 · Pesanan diterima', 'Step 4 · Order received') })
        .setTitle(L('Pesanan kamu sudah diterima 🎉', 'Your order has been received 🎉'))
        .setDescription(biLines([
          `Pesanan **${robuxText(robux)}** untuk akun **${robloxName}** sudah diterima dan akan segera diproses oleh ${ownerMentions()}.`,
          'Terima kasih atas pembeliannya, mohon ditunggu prosesnya ya!',
        ], [
          `Your order of **${robuxText(robux)}** for account **${robloxName}** has been received and will be processed shortly by ${ownerMentions()}.`,
          'Thank you for your purchase, please wait while we process it!',
        ]))],
    })

    // Untuk owner: tombol Proses (terhubung ke ceklis "Diproses" di dashboard)
    const tx = result.row
    const by = tx.processed ? await dashboardNameById(tx.processed_by) : null
    return interaction.channel.send({
      ...processMessage(tx, robloxName, robux, tx.processed ? { name: by || 'owner', at: tx.processed_at } : null, via),
      content: tx.processed ? '' : ownerMentions(),
      allowedMentions: { users: OWNER_IDS },
    })
  }

  if (action === 'reject') {
    const rejected = EmbedBuilder.from(interaction.message.embeds[0])
      .setColor(RED)
      .setAuthor({ name: L('Pembayaran tidak valid ❌', 'Invalid payment ❌') })
      .setDescription(`${L('Ditolak oleh', 'Rejected by')} ${interaction.user} · ${new Date().toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' })} WIB`)
    await interaction.update({ embeds: [rejected], components: [new ActionRowBuilder().addComponents(ownerCloseButton())], content: '' })
    return interaction.channel.send({
      content: `<@${buyerId}>`,
      embeds: [new EmbedBuilder().setColor(RED).setTitle(L('Pembayaran belum terverifikasi', 'Payment not verified'))
        .setDescription(bi(`Mohon maaf, pembayaran kamu belum bisa kami verifikasi. Pastikan nominal transfer **${rupiah(amount)}** sudah benar, lalu kirim ulang screenshot bukti yang jelas di channel ini. Bukti baru otomatis diteruskan ke owner.`,
          `Sorry, we could not verify your payment yet. Make sure the amount paid is exactly **${rupiah(amount)}**, then send a clear screenshot of your receipt again in this channel. It is forwarded to the owner automatically.`))],
      components: [new ActionRowBuilder().addComponents(cancelPayButton(`${robloxId}:${robloxName}:${robux}:${method}`))],
    })
  }
}

// ---------- Proses pesanan (owner) ----------
const fmtTime = (iso) => new Date(iso).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + ' WIB'

const processedLabel = (name) => L(`Diproses oleh ${name}`, `Processed by ${name}`).slice(0, 80)

/** Pesan untuk owner. processed: null | { name, at, discordId? } */
function processMessage(tx, robloxName, robux, processed, via = 'payout') {
  const embed = new EmbedBuilder()
    .setColor(processed ? GREEN : GOLD)
    .setAuthor({ name: L('Untuk owner · Proses pesanan', 'For owners · Process order') })
    .setTitle(`${robuxText(robux)} → ${robloxName}`)
    .setDescription(processed
      ? `✅ **${L('Diproses oleh', 'Processed by')} ${processed.name}**${processed.discordId ? ` (<@${processed.discordId}>)` : ''}${processed.at ? ` · ${fmtTime(processed.at)}` : ''}\n` +
        bi('Ceklis Diproses di dashboard sudah tercentang.', 'The Processed checkbox on the dashboard is ticked.')
      : biLines([
        `Kirim Robux ${via === 'username' ? 'langsung ke akun buyer (via username, akun Premium)' : 'lewat payout community'}, lalu klik **Proses**.`,
        'Yang pertama klik akan tercatat sebagai pemroses di dashboard (ceklis Diproses).',
      ], [
        `Send the Robux ${via === 'username' ? 'directly to the buyer account (via username, Premium account)' : 'through the community payout'}, then click **Process**.`,
        'Whoever clicks first is recorded as the processor on the dashboard (Processed checkbox).',
      ]) + `\n\n${ownerMentions()}`)
  const button = new ButtonBuilder()
    .setCustomId(`proc:${tx.id}:${robloxName}:${robux}`)
    .setStyle(processed ? ButtonStyle.Secondary : ButtonStyle.Success)
    .setLabel(processed ? processedLabel(processed.name) : L('Proses', 'Process'))
    .setEmoji(processed ? '🔒' : '⚙️')
    .setDisabled(!!processed)
  // Tombol kedua: username Roblox untuk disalin owner (balasan hanya terlihat oleh owner yang klik)
  const copy = new ButtonBuilder()
    .setCustomId(`copyname:${robloxName}`.slice(0, 100))
    .setStyle(ButtonStyle.Secondary)
    .setLabel('Copy username')
    .setEmoji('📋')
  return {
    embeds: [embed],
    components: [new ActionRowBuilder().addComponents(button, copy)],
    allowedMentions: { users: [] },
  }
}

/**
 * Dipanggil saat transaksi berubah di dashboard (realtime).
 * Cari pesan tombol Proses di channel tiketnya, lalu samakan tampilannya.
 */
async function syncProcessButton(tx) {
  if (!tx?.source_ref?.startsWith('discord:')) return
  const channel = await client.channels.fetch(tx.source_ref.slice('discord:'.length)).catch(() => null)
  if (!channel?.isTextBased()) return // tiket sudah ditutup
  const msgs = await channel.messages.fetch({ limit: 50 })
  const msg = msgs.find((m) => m.author.id === client.user.id &&
    m.components?.[0]?.components?.[0]?.customId?.startsWith(`proc:${tx.id}:`))
  if (!msg) return

  return withLang(ticketLang(channel), () => applyProcessSync(tx, channel, msg))
}

async function applyProcessSync(tx, channel, msg) {
  const button = msg.components[0].components[0]
  const [, , robloxName, robuxStr] = button.customId.split(':')
  const name = tx.processed ? (await dashboardNameById(tx.processed_by)) || 'owner' : null
  const wanted = tx.processed ? processedLabel(name) : L('Proses', 'Process')
  if (button.label === wanted && button.disabled === !!tx.processed) return // sudah sesuai

  await msg.edit(processMessage({ id: tx.id }, robloxName, Number(robuxStr), tx.processed ? { name, at: tx.processed_at } : null, ticketVia(channel)))
  console.log(`Sync tiket #${channel.name}: ${wanted}`)
}

async function handleProcess(interaction) {
  const [, txId, robloxName, robuxStr] = interaction.customId.split(':')
  const robux = Number(robuxStr)
  if (!OWNER_IDS.includes(interaction.user.id)) {
    return interaction.reply(ephemeral(bi('🔒 Hanya owner (JustAxe / Thalvior) yang bisa memproses pesanan.', '🔒 Only the owners (JustAxe / Thalvior) can process orders.')))
  }
  await interaction.deferUpdate()
  const r = await markProcessed(txId, interaction.user.id)

  if (r.ok) {
    await interaction.editReply(processMessage({ id: txId }, robloxName, robux, { name: r.name, at: new Date().toISOString(), discordId: interaction.user.id }, ticketVia(interaction.channel)))
    return
  }
  if (r.reason === 'already') {
    // Sudah diproses (dari Discord atau dari website) → kunci tombolnya
    await interaction.editReply(processMessage({ id: txId }, robloxName, robux, { name: r.name, at: r.at }, ticketVia(interaction.channel)))
    return interaction.followUp(ephemeral(bi(`Pesanan ini sudah diproses oleh **${r.name}**.`, `This order has already been processed by **${r.name}**.`)))
  }
  const why = {
    unmapped: 'Akun Discord kamu belum dihubungkan ke akun dashboard (OWNER_ACCOUNTS di .env bot).',
    'no-account': 'Akun dashboard kamu tidak ditemukan di Supabase.',
    'not-found': 'Transaksi ini tidak ditemukan di dashboard (mungkin sudah dihapus).',
  }[r.reason]
  const whyEn = {
    unmapped: 'Your Discord account is not linked to a dashboard account yet.',
    'no-account': 'Your dashboard account was not found.',
    'not-found': 'This transaction was not found on the dashboard (it may have been deleted).',
  }[r.reason]
  return interaction.followUp(ephemeral(bi(`❌ ${why}`, whyEn)))
}

// ---------- Testimoni ----------
const TESTI_TIMEOUT_MS = 10 * 60 * 1000
const TESTI_DEFAULT_STARS = 5
const TICKET_CLOSE_AFTER_TESTI_S = 30
const stars = (n) => '⭐'.repeat(n)
const pendingTesti = new Map() // channelId → { buyerId, robux, rating, timer, messageId, done, nonce }
const testiPosted = new Set() // channel yang testimoninya sudah terkirim (cegah /testi ulang sebelum tiket terhapus)

/** Jumlah Robux pesanan di tiket ini: dari dashboard, kalau tidak ada dari tombol Proses */
async function ticketRobux(channel) {
  const tx = await getTransactionByRef(`discord:${channel.id}`).catch(() => null)
  if (tx) return Number(tx.robux)
  const msgs = await channel.messages.fetch({ limit: 50 })
  for (const m of msgs.values()) {
    const id = m.components?.[0]?.components?.[0]?.customId || ''
    if (m.author.id === client.user.id && id.startsWith('proc:')) return Number(id.split(':')[3])
  }
  return null
}

/** Channel #testimoni: dari TESTIMONI_CHANNEL_ID, dicari dari nama, atau dibuat otomatis (read-only) */
async function testimoniChannel(guild) {
  if (process.env.TESTIMONI_CHANNEL_ID) {
    const ch = await guild.channels.fetch(process.env.TESTIMONI_CHANNEL_ID).catch(() => null)
    if (ch) return ch
  }
  const all = await guild.channels.fetch()
  const found = all.find((c) => c?.type === ChannelType.GuildText && c.name === 'testimoni')
  if (found) return found
  return guild.channels.create({
    name: 'testimoni',
    type: ChannelType.GuildText,
    topic: 'Testimoni pembeli Robux 2Kuli ⭐',
    permissionOverwrites: [
      { id: guild.roles.everyone.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory], deny: [PermissionFlagsBits.SendMessages] },
      { id: client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks] },
    ],
  })
}

async function startTesti(interaction) {
  if (!OWNER_IDS.includes(interaction.user.id)) return interaction.reply(ephemeral(bi('🔒 Hanya owner yang bisa memakai /testi.', '🔒 Only owners can use /testi.')))
  const buyerId = ticketOwnerId(interaction.channel)
  if (!buyerId) return interaction.reply(ephemeral(bi('Pakai /testi di dalam channel tiket buyer.', 'Use /testi inside a buyer ticket channel.')))
  // Pesan /testi sebelumnya dihapus → batalkan permintaan lama supaya /testi bisa dikirim ulang
  const old = pendingTesti.get(interaction.channel.id)
  if (old && old.messageId && !old.done) {
    const still = await interaction.channel.messages.fetch(old.messageId).catch((e) => (e.code === 10008 ? null : true))
    if (still === null) {
      clearTimeout(old.timer)
      old.done = true
      pendingTesti.delete(interaction.channel.id)
    }
  }
  if (pendingTesti.has(interaction.channel.id)) return interaction.reply(ephemeral(bi('Permintaan testimoni di tiket ini masih berjalan.', 'A testimonial request is already running in this ticket.')))
  if (testiPosted.has(interaction.channel.id)) return interaction.reply(ephemeral(bi('Testimoni tiket ini sudah terkirim.', 'This ticket\'s testimonial was already posted.')))

  // Kunci dulu sebelum proses yang lama, supaya /testi yang diklik dua kali tidak membuat dua permintaan
  const channel = interaction.channel
  const state = { buyerId, robux: null, rating: null, messageId: null, done: false, nonce: SnowflakeUtil.generate().toString() }
  pendingTesti.set(channel.id, state)
  try {
    await interaction.deferReply() // ambil data bisa >3 detik
    state.robux = await ticketRobux(channel)
  } catch (err) {
    pendingTesti.delete(channel.id)
    throw err
  }
  const row = new ActionRowBuilder().addComponents(
    [1, 2, 3, 4, 5].map((n) => new ButtonBuilder().setCustomId(`testi:rate:${n}`).setLabel(String(n)).setEmoji('⭐')
      .setStyle(n === 5 ? ButtonStyle.Success : ButtonStyle.Secondary)),
  )
  const embed = new EmbedBuilder()
    .setColor(GOLD)
    .setAuthor({ name: L('Langkah terakhir · Testimoni', 'Final step · Testimonial') })
    .setTitle(L('Robux sudah dikirim! Bagaimana pelayanan kami?', 'Your Robux has been sent! How was our service?'))
    .setDescription(biLines([
      'Pilih **bintang 1–5**, lalu tulis pesan singkat (opsional).',
      'Testimoni kamu akan tampil di **#testimoni**.',
      `Kalau belum memberi rating dalam ${TESTI_TIMEOUT_MS / 60_000} menit, otomatis terisi ${stars(TESTI_DEFAULT_STARS)}.`,
    ], [
      'Choose **1–5 stars**, then write a short message (optional).',
      'Your testimonial will be shown in **#testimoni**.',
      `If you don't rate within ${TESTI_TIMEOUT_MS / 60_000} minutes, it will be set to ${stars(TESTI_DEFAULT_STARS)} automatically.`,
    ]))
  const msg = await interaction.editReply({ content: `<@${buyerId}>`, embeds: [embed], components: [row], allowedMentions: { users: [buyerId] } })
    .catch((err) => { pendingTesti.delete(channel.id); throw err })
  state.messageId = msg.id
  state.timer = setTimeout(() => finishTesti(channel, state.rating ?? TESTI_DEFAULT_STARS, '', true).catch(console.error), TESTI_TIMEOUT_MS)
}

// Timer testi & jeda tutup tiket hanya ada di memori. Setelah bot restart (deploy / crash),
// lanjutkan dari pesan di channel tiket supaya tiket tidak menggantung.
const CLOSE_AFTER_TESTI_MARKERS = ['Tiket ini akan ditutup otomatis dalam', 'This ticket will close automatically in']
const isTestiPrompt = (m) => m.author.id === client.user.id && m.components?.[0]?.components?.[0]?.customId?.startsWith('testi:rate:')

async function recoverTickets() {
  const guild = client.guilds.cache.get(GUILD_ID)
  if (!guild) return
  for (const channel of guild.channels.cache.values()) {
    if (channel.type !== ChannelType.GuildText || !ticketOwnerId(channel) || closingTickets.has(channel.id)) continue
    const msgs = await channel.messages.fetch({ limit: 30 }).catch(() => null)
    if (!msgs) continue
    const sorted = [...msgs.values()].sort((a, b) => b.createdTimestamp - a.createdTimestamp) // terbaru dulu

    // Testimoni sudah terkirim tapi tiket belum terhapus
    const closing = sorted.find((m) => m.author.id === client.user.id && CLOSE_AFTER_TESTI_MARKERS.some((t) => m.content?.includes(t)))
    if (closing) {
      testiPosted.add(channel.id)
      const left = TICKET_CLOSE_AFTER_TESTI_S * 1000 - (Date.now() - closing.createdTimestamp)
      deleteChannelLater(channel, Math.max(5000, left), 'Pesanan selesai (testimoni terkirim)')
      console.log(`♻️  Tiket #${channel.name}: testimoni sudah terkirim, tiket ditutup.`)
      continue
    }

    // Permintaan testimoni yang belum dijawab
    const prompts = sorted.filter(isTestiPrompt)
    if (!prompts.length || pendingTesti.has(channel.id)) continue
    const [prompt, ...older] = prompts
    for (const m of older) await m.edit({ components: [] }).catch(() => {}) // tombol dari /testi lama
    const state = { buyerId: ticketOwnerId(channel), robux: await ticketRobux(channel).catch(() => null), rating: null, messageId: prompt.id, done: false, nonce: prompt.id }
    pendingTesti.set(channel.id, state)
    const left = TESTI_TIMEOUT_MS - (Date.now() - prompt.createdTimestamp)
    state.timer = setTimeout(() => withLang(ticketLang(channel), () => finishTesti(channel, state.rating ?? TESTI_DEFAULT_STARS, '', true)).catch(console.error), Math.max(5000, left))
    console.log(`♻️  Tiket #${channel.name}: testimoni dilanjutkan, otomatis terisi dalam ${Math.max(5, Math.round(left / 1000))} detik.`)
  }
}

async function handleTesti(interaction) {
  const [, action, n] = interaction.customId.split(':')
  const state = pendingTesti.get(interaction.channel.id)
  if (!state) return interaction.reply(ephemeral(bi('Permintaan testimoni ini sudah selesai.', 'This testimonial request is already finished.')))
  if (interaction.user.id !== state.buyerId) return interaction.reply(ephemeral(bi('Hanya buyer yang bisa memberi rating.', 'Only the buyer can give a rating.')))
  const rating = Math.min(5, Math.max(1, Number(n)))

  if (action === 'rate') {
    state.rating = rating // tersimpan walau buyer menutup form pesan
    const modal = new ModalBuilder().setCustomId(`testi:submit:${rating}`).setTitle(`Rating ${stars(rating)}`)
    modal.addComponents(new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId('message').setLabel(L('Pesan (opsional)', 'Message (optional)')).setStyle(TextInputStyle.Paragraph)
        .setPlaceholder(L('Contoh: Prosesnya cepat, adminnya ramah!', 'e.g. Fast process, friendly admin!')).setRequired(false).setMaxLength(300),
    ))
    return interaction.showModal(modal)
  }
  if (action === 'submit' && interaction.isModalSubmit()) {
    // Discord hanya memberi 3 detik; kalau koneksi lambat interaksinya kedaluwarsa, testimoni tetap diproses
    await interaction.deferUpdate().catch((e) => { if (e.code !== 10062) console.warn('Testi deferUpdate gagal:', e.message) })
    // finishTesti mengulang sendiri kalau gagal; error tidak dilempar supaya pesan rating tidak tertimpa pesan error
    return finishTesti(interaction.channel, rating, interaction.fields.getTextInputValue('message').trim(), false)
  }
}

const TESTI_RETRY_S = [15, 30, 60, 120, 300] // jeda coba ulang kalau kirim testimoni gagal (koneksi putus, dll)

async function finishTesti(channel, rating, message, auto) {
  const state = pendingTesti.get(channel.id)
  if (!state || state.done || state.finishing) return
  state.finishing = true
  clearTimeout(state.timer)
  try {
    await completeTesti(channel, state, rating, message, auto)
    state.done = true
    pendingTesti.delete(channel.id)
  } catch (err) {
    // Gagal di tengah jalan: coba lagi otomatis (testimoni yang sudah terkirim tidak dikirim ulang)
    const wait = TESTI_RETRY_S[state.retries || 0]
    state.retries = (state.retries || 0) + 1
    console.error(`Testimoni #${channel.name} gagal (${err.message}).`, wait ? `Coba lagi dalam ${wait} detik.` : 'Berhenti mencoba.')
    if (wait) {
      const lang = ticketLang(channel)
      state.timer = setTimeout(() => withLang(lang, () => finishTesti(channel, rating, message, auto)).catch(console.error), wait * 1000)
    }
  } finally {
    state.finishing = false
  }
}

/** Langkah-langkah testimoni; tiap langkah yang sudah berhasil dicatat di state supaya coba ulang tidak mengulanginya */
async function completeTesti(channel, state, rating, message, auto) {
  const buyer = await client.users.fetch(state.buyerId).catch(() => null)
  const name = buyer?.globalName || buyer?.username || 'Buyer'

  // Kirim ke #testimoni (publik): username Discord, bintang, jumlah Robux
  const target = await testimoniChannel(channel.guild)
  if (!state.posted) {
    // Testimoni memakai bahasa yang dipilih buyer di tiketnya (bukan dua bahasa sekaligus)
    await withLang(ticketLang(channel), () => postTestimonial(target, buyer, name, state, rating, message, auto))
    state.posted = true
    testiPosted.add(channel.id)
  }

  // Tutup tombol rating di tiket
  if (!state.promptClosed) {
    const prompt = await channel.messages.fetch(state.messageId).catch((e) => (e.code === 10008 ? null : Promise.reject(e)))
    if (prompt) {
      await prompt.edit({
        content: `<@${state.buyerId}>`,
        embeds: [EmbedBuilder.from(prompt.embeds[0]).setColor(GREEN).setTitle(`${L('Terima kasih!', 'Thank you!')} Rating ${stars(rating)}`)
          .setDescription(biLines([
            ...(auto ? [`Rating otomatis terisi karena tidak ada respon dalam ${TESTI_TIMEOUT_MS / 60_000} menit.`] : []),
            `Testimoni sudah tampil di ${target}. Sampai jumpa lagi 💛`,
          ], [
            ...(auto ? [`The rating was set automatically because there was no response within ${TESTI_TIMEOUT_MS / 60_000} minutes.`] : []),
            `Your testimonial is now shown in ${target}. See you again 💛`,
          ]))],
        components: [],
        allowedMentions: { parse: [] },
      })
    }
    state.promptClosed = true
  }

  // Selesai → tutup tiket otomatis
  await channel.send(bi(`🔒 Pesanan selesai. Tiket ini akan ditutup otomatis dalam ${TICKET_CLOSE_AFTER_TESTI_S} detik. Terima kasih sudah belanja di 2Kuli!`,
    `Order complete. This ticket will close automatically in ${TICKET_CLOSE_AFTER_TESTI_S} seconds. Thank you for shopping at 2Kuli!`))
  deleteChannelLater(channel, TICKET_CLOSE_AFTER_TESTI_S * 1000, 'Pesanan selesai (testimoni terkirim)')
}

// Pesan testimoni otomatis (buyer tidak mengisi rating dalam batas waktu): dipilih acak
const AUTO_TESTI = {
  id: [
    'Cepet banget, Robux langsung masuk!',
    'Fast dan terpercaya, mantap!',
    'Bakal repeat order lagi nih.',
    'Pelayanannya oke, admin ramah.',
    'Proses cepat, harga bersahabat 👍',
    'Amanah, recommended banget!',
    'Gak pake lama, langsung beres.',
    'Trusted seller, aman banget.',
    'Mantap, udah langganan di sini.',
    'Robux masuk dengan aman, makasih min!',
    'Adminnya fast respon, puas!',
    'Murah, cepat, dan aman. Top!',
    'Recommended buat yang mau topup Robux.',
    'Prosesnya gampang, gak ribet.',
    'Pokoknya the best, next order lagi!',
  ],
  en: [
    'Super fast, Robux arrived right away!',
    'Fast and trustworthy, great service!',
    'Will definitely order again.',
    'Great service, friendly admin.',
    'Quick process and fair price 👍',
    'Legit and highly recommended!',
    'Smooth and hassle-free.',
    'Trusted seller, very safe.',
    'Robux delivered safely, thanks!',
    'Fast response from the admin, satisfied!',
    'Cheap, fast and safe. Top!',
    'The best, will come back for more!',
  ],
}

async function postTestimonial(target, buyer, name, state, rating, message, auto) {
  const embed = new EmbedBuilder()
    .setColor(GOLD)
    .setAuthor({ name, iconURL: buyer?.displayAvatarURL() })
    .setTitle(`${stars(rating)}  ${rating}/5`)
    .addFields({ name: L('Membeli', 'Purchased'), value: state.robux ? `**${robuxText(state.robux)}**` : '–', inline: true })
    .setTimestamp(new Date())
  if (message) embed.setDescription(`“${message}”`)
  else if (auto) {
    const list = curLang() === 'en' ? AUTO_TESTI.en : AUTO_TESTI.id
    embed.setDescription(`“${list[Math.floor(Math.random() * list.length)]}”`)
  }
  // nonce + enforceNonce: kalau Discord lambat (>15 dtk) dan discord.js mengirim ulang, Discord mengembalikan pesan
  // yang sudah ada, bukan membuat testimoni baru (dulu ini penyebab testimoni dobel berjarak 15 detik)
  await target.send({ content: '@everyone', embeds: [embed], allowedMentions: { parse: ['everyone'] }, nonce: state.nonce, enforceNonce: true })
}

// Tiket dihapus (batal / auto close / selesai) → kuota kode yang belum dibayar dikembalikan
client.on(Events.ChannelDelete, (channel) => {
  if (!ticketOwnerId(channel)) return
  releasePromo(`discord:${channel.id}`)
    .then((n) => { if (n) console.log(`🎟️  Kuota kode promo dari #${channel.name} dikembalikan.`) })
    .catch(() => {})
})

/** Saat bot menyala: kembalikan kuota kode dari tiket yang terhapus waktu bot mati */
async function releaseOrphanPromos() {
  for (const ref of await listReservedPromoRefs()) {
    const id = ref.startsWith('discord:') ? ref.slice(8) : null
    if (!id) continue
    const ch = await client.channels.fetch(id).catch((e) => (e.code === 10003 ? null : undefined))
    if (ch === null && await releasePromo(ref)) console.log(`🎟️  Kuota kode promo dari tiket lama (${id}) dikembalikan.`)
  }
}

// Jangan sampai bot mati karena satu error
client.on(Events.Error, (e) => console.error('Discord error:', e))
process.on('unhandledRejection', (e) => console.error('Unhandled:', e))
process.on('uncaughtException', (e) => console.error('Uncaught:', e))

client.login(DISCORD_TOKEN)
