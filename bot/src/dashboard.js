// Simpan transaksi ke dashboard website (Supabase) dari bot.
// Memakai SECRET key (service_role) — hanya untuk server/bot, jangan pernah dipakai di website.
import { randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'

const { SUPABASE_URL, SUPABASE_SECRET_KEY, DASHBOARD_RECORDER_EMAIL } = process.env
const BUCKET = 'bukti'
const MAX_PROOF_BYTES = 5 * 1024 * 1024
const MIME_EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'image/heif': 'heif' }

export const dashboardEnabled = Boolean(SUPABASE_URL && SUPABASE_SECRET_KEY)

const supabase = dashboardEnabled
  ? createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
  : null

// Akun dashboard (Thalvior) yang tercatat sebagai pencatat & validator uang masuk
let recorder
async function getRecorder() {
  if (recorder !== undefined) return recorder
  recorder = null
  if (!DASHBOARD_RECORDER_EMAIL) return recorder
  for (let page = 1; page <= 10; page++) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 100 })
    if (error) throw error
    const u = data.users.find((x) => x.email?.toLowerCase() === DASHBOARD_RECORDER_EMAIL.toLowerCase())
    if (u) return (recorder = { id: u.id, email: u.email })
    if (data.users.length < 100) break
  }
  return recorder
}

/** Unduh foto bukti dari Discord lalu upload ke bucket private "bukti". null kalau gagal. */
async function uploadProof(url, contentType) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(15000) })
    if (!res.ok) return null
    const type = (contentType || res.headers.get('content-type') || '').split(';')[0]
    const ext = MIME_EXT[type]
    if (!ext) return null
    const buf = Buffer.from(await res.arrayBuffer())
    if (buf.length > MAX_PROOF_BYTES) return null
    const d = new Date()
    const path = `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${randomUUID()}.${ext}`
    const { error } = await supabase.storage.from(BUCKET).upload(path, buf, { contentType: type, upsert: false })
    if (error) throw error
    return path
  } catch (e) {
    console.error('Upload bukti gagal:', e.message)
    return null
  }
}

const todayWIB = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' }) // YYYY-MM-DD

/**
 * Catat transaksi yang sudah dikonfirmasi Thalvior.
 * order: { ref, robloxId, robloxName, displayName, robux, amount, notes, proof?: { url, contentType } }
 * return: { row, duplicate, proofSaved }
 */
export async function recordTransaction(order) {
  if (!dashboardEnabled) throw new Error('SUPABASE_URL / SUPABASE_SECRET_KEY belum diisi di .env bot')

  // Jangan catat dua kali untuk tiket yang sama
  const { data: existing } = await supabase.from('robux_transactions').select('*').eq('source_ref', order.ref).maybeSingle()
  if (existing) return { row: existing, duplicate: true, proofSaved: !!existing.proof_path }

  const who = await getRecorder()
  const proof_path = order.proof ? await uploadProof(order.proof.url, order.proof.contentType) : null
  const now = new Date().toISOString()
  const row = {
    purchase_date: todayWIB(),
    buyer_username: order.robloxName,
    buyer_user_id: order.robloxId,
    buyer_display_name: order.displayName,
    amount: order.amount,
    robux: order.robux,
    notes: order.notes,
    proof_path,
    source_ref: order.ref,
    created_by: who?.id ?? null,
    created_by_email: who?.email ?? null,
    payment_verified: true,
    payment_verified_at: now,
    payment_verified_by: who?.id ?? null,
    processed: false,
    via: order.via || 'payout',
    buyer_discord_id: order.discordId || null,
    promo_code: order.promoCode || null,
  }
  let { data, error } = await supabase.from('robux_transactions').insert(row).select().single()
  // Migrasi 016 belum dijalankan (kolom promo_code belum ada) → simpan tanpa kolom itu (kode tetap ada di catatan)
  if (error && /promo_code/.test(error.message)) {
    delete row.promo_code
    ;({ data, error } = await supabase.from('robux_transactions').insert(row).select().single())
  }
  // Migrasi 015 belum dijalankan (kolom buyer_discord_id belum ada) → simpan tanpa kolom itu
  if (error && /buyer_discord_id/.test(error.message)) {
    console.warn('⚠️  Kolom buyer_discord_id belum ada. Jalankan supabase/migration-015-top-spender.sql supaya pembeli bisa di-tag di Top Spender.')
    delete row.buyer_discord_id
    ;({ data, error } = await supabase.from('robux_transactions').insert(row).select().single())
  }
  // Migrasi 012 belum dijalankan (kolom via belum ada) → simpan tanpa kolom via
  if (error && /\bvia\b/.test(error.message)) {
    delete row.via
    ;({ data, error } = await supabase.from('robux_transactions').insert(row).select().single())
  }

  if (error) {
    if (proof_path) await supabase.storage.from(BUCKET).remove([proof_path]).catch(() => {})
    if (/source_ref|is_service_role/.test(error.message)) {
      throw new Error('Database belum di-update. Jalankan supabase/migration-007-bot-discord.sql di Supabase SQL Editor.')
    }
    throw error
  }
  return { row: data, duplicate: false, proofSaved: !!proof_path }
}

// ---------- Ceklis "Diproses" dari Discord ----------

// Discord user ID → email akun dashboard. Format env: OWNER_ACCOUNTS=discordId=email,discordId=email
const OWNER_ACCOUNTS = Object.fromEntries(
  (process.env.OWNER_ACCOUNTS || '').split(',').map((p) => p.split('=').map((s) => s.trim())).filter(([d, e]) => d && e),
)

const userCache = new Map() // email (lowercase) → { id, email, name }
async function dashboardUser(email) {
  const key = email.toLowerCase()
  if (userCache.has(key)) return userCache.get(key)
  let found = null
  for (let page = 1; page <= 10 && !found; page++) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 100 })
    if (error) throw error
    found = data.users.find((x) => x.email?.toLowerCase() === key) || null
    if (data.users.length < 100) break
  }
  if (!found) return null
  const { data: owner } = await supabase.from('owners').select('name').ilike('email', key).maybeSingle()
  const u = { id: found.id, email: found.email, name: owner?.name || found.email.split('@')[0] }
  userCache.set(key, u)
  return u
}

/** Nama owner (JustAxe/Thalvior) dari ID akun dashboard */
export async function dashboardNameById(uid) {
  if (!uid) return null
  for (const u of userCache.values()) if (u.id === uid) return u.name
  const { data } = await supabase.auth.admin.getUserById(uid)
  return data?.user?.email ? (await dashboardUser(data.user.email))?.name : null
}

export async function getTransaction(id) {
  const { data, error } = await supabase.from('robux_transactions').select('*').eq('id', id).maybeSingle()
  if (error) throw error
  return data
}

/**
 * Tandai transaksi "Diproses" oleh owner yang klik di Discord.
 * Hanya berhasil kalau belum diproses siapa pun (yang pertama klik yang tercatat).
 * return: { ok: true, name } | { ok: false, reason, name? }
 */
export async function markProcessed(txId, discordUserId) {
  const email = OWNER_ACCOUNTS[discordUserId]
  if (!email) return { ok: false, reason: 'unmapped' }
  const me = await dashboardUser(email)
  if (!me) return { ok: false, reason: 'no-account' }

  const { data, error } = await supabase
    .from('robux_transactions')
    .update({ processed: true, processed_at: new Date().toISOString(), processed_by: me.id })
    .eq('id', txId)
    .eq('processed', false) // kunci: hanya kalau belum diproses
    .select()
  if (error) throw error
  if (data.length) return { ok: true, name: me.name }

  const tx = await getTransaction(txId)
  if (!tx) return { ok: false, reason: 'not-found' }
  return { ok: false, reason: 'already', name: (await dashboardNameById(tx.processed_by)) || 'owner lain', at: tx.processed_at }
}

// ---------- Realtime: perubahan dari website ----------

/** Panggil onUpdate(tx) setiap ada transaksi yang berubah (mis. ceklis Diproses di website). */
export function watchTransactions(onUpdate) {
  if (!dashboardEnabled) return
  supabase
    .channel('bot-robux-transactions')
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'robux_transactions' }, (payload) => {
      Promise.resolve(onUpdate(payload.new)).catch((e) => console.error('Sync dashboard → Discord gagal:', e.message))
    })
    .subscribe((status, err) => {
      if (status === 'SUBSCRIBED') console.log('📡 Realtime dashboard aktif: tombol Proses ikut berubah dari website.')
      else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') console.warn('⚠️  Realtime dashboard gagal:', status, err?.message || '')
    })
}

/** Transaksi dari tiket Discord tertentu (source_ref = discord:<channelId>) */
export async function getTransactionByRef(ref) {
  if (!dashboardEnabled) return null
  const { data } = await supabase.from('robux_transactions').select('*').eq('source_ref', ref).maybeSingle()
  return data
}

// ---------- Top Spender ----------

/** Semua transaksi (kolom secukupnya) untuk menghitung peringkat. hasDiscord=false kalau migrasi 015 belum jalan. */
export async function listSpenderRows() {
  if (!dashboardEnabled) return { rows: [], hasDiscord: false }
  const base = 'id, buyer_user_id, buyer_username, buyer_display_name, amount, robux, notes, source_ref, purchase_date, created_at'
  const rows = []
  let hasDiscord = true
  for (let from = 0; ; from += 1000) {
    let { data, error } = await supabase.from('robux_transactions').select(`${base}, buyer_discord_id`)
      .order('created_at', { ascending: true }).range(from, from + 999)
    if (error && /buyer_discord_id/.test(error.message)) {
      hasDiscord = false
      ;({ data, error } = await supabase.from('robux_transactions').select(base)
        .order('created_at', { ascending: true }).range(from, from + 999))
    }
    if (error) throw error
    rows.push(...data)
    if (data.length < 1000) break
  }
  return { rows, hasDiscord }
}

/** Isi buyer_discord_id untuk transaksi lama yang berhasil dicocokkan */
export async function setBuyerDiscordId(txIds, discordId) {
  if (!dashboardEnabled || !txIds.length) return
  const { error } = await supabase.from('robux_transactions').update({ buyer_discord_id: discordId })
    .in('id', txIds).is('buyer_discord_id', null)
  if (error) throw error
}

/** onChange() setiap ada transaksi baru / diubah / dihapus (dari bot maupun website) */
export function watchAllTransactions(onChange) {
  if (!dashboardEnabled) return
  supabase
    .channel('bot-top-spender')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'robux_transactions' }, () => {
      Promise.resolve(onChange()).catch((e) => console.error('Refresh Top Spender gagal:', e.message))
    })
    .subscribe((status, err) => {
      if (status === 'SUBSCRIBED') console.log('🏆 Realtime Top Spender aktif.')
      else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') console.warn('⚠️  Realtime Top Spender gagal:', status, err?.message || '')
    })
}

// ---------- Kode diskon / voucher ----------

export const PROMO_CODE_RE = /^[A-Z0-9_-]{3,20}$/
export const normalizeCode = (s) => String(s || '').trim().toUpperCase().replace(/\s+/g, '')

const promoTableMissing = (error) => /promo_|redeem_promo/.test(error?.message || '')

/**
 * Cek kode tanpa memakainya (saat buyer mengetik kode). Kuota baru benar-benar diambil saat Payment.
 * return { ok: true, code, kind, value, expires_at, min_robux } | { ok: false, reason }
 * reason: invalid | not_found | inactive | not_started | expired | limit | used | used_roblox | unavailable
 * robloxId: akun Roblox penerima. Buyer biasa: 1x per akun Discord DAN 1x per akun Roblox.
 * limit: berapa kali akun Discord ini boleh memakai kode yang sama (1 biasa, 2 untuk Top 3 Spender;
 *        untuk Top 3 batas per akun Roblox tidak berlaku).
 */
export async function checkPromo(rawCode, discordUserId, ticketRef = null, robloxId = null, limit = 1) {
  const code = normalizeCode(rawCode)
  if (!PROMO_CODE_RE.test(code)) return { ok: false, reason: 'invalid', code }
  if (!dashboardEnabled) return { ok: false, reason: 'unavailable', code }
  const { data: c, error } = await supabase.from('promo_codes').select('*').eq('code', code).maybeSingle()
  if (error) {
    console.warn('Cek kode promo gagal:', error.message)
    return { ok: false, reason: 'unavailable', code }
  }
  if (!c) return { ok: false, reason: 'not_found', code }
  const good = (usedCount) => ({ ok: true, code: c.code, kind: c.kind, value: c.value, expires_at: c.expires_at, min_robux: c.min_robux ?? null, limit, used: usedCount })
  const { data: mine } = await supabase.from('promo_redemptions').select('ticket_ref').eq('code_id', c.id).eq('discord_user_id', discordUserId)
  // Sudah diklaim di tiket ini (mis. klik Payment ulang) → tetap berlaku
  if (ticketRef && (mine || []).some((r) => r.ticket_ref === ticketRef)) return good((mine || []).length - 1)
  const usedCount = (mine || []).length
  if (usedCount >= limit) return { ok: false, reason: 'used', code, limit }
  // Batas per akun Roblox hanya untuk buyer biasa. Top 3 Spender bebas memakai jatahnya untuk username Roblox mana pun.
  if (limit === 1 && robloxId && await robloxUses(c, String(robloxId), ticketRef) >= 1) return { ok: false, reason: 'used_roblox', code, limit }
  if (!c.active) return { ok: false, reason: 'inactive', code }
  if (new Date(c.starts_at) > new Date()) return { ok: false, reason: 'not_started', code, starts_at: c.starts_at }
  if (c.expires_at && new Date(c.expires_at) <= new Date()) return { ok: false, reason: 'expired', code }
  if (c.max_uses != null) {
    const { count } = await supabase.from('promo_redemptions').select('id', { count: 'exact', head: true }).eq('code_id', c.id)
    if ((count ?? 0) >= c.max_uses) return { ok: false, reason: 'limit', code }
  }
  return good(usedCount)
}

/** Berapa kali akun Roblox ini sudah memakai kode (di tiket lain) */
async function robloxUses(c, robloxId, ticketRef) {
  const { data: used, error } = await supabase.from('promo_redemptions').select('ticket_ref').eq('code_id', c.id).eq('roblox_user_id', robloxId)
  if (!error) return used.filter((r) => r.ticket_ref !== ticketRef).length
  // Migration 021 belum dijalankan (kolom roblox_user_id belum ada): cek dari transaksi yang memakai kode ini
  const { data: tx } = await supabase.from('robux_transactions').select('source_ref').eq('promo_code', c.code).eq('buyer_user_id', robloxId)
  return (tx || []).filter((t) => t.source_ref !== ticketRef).length
}

/** Ambil kuota kode secara atomik untuk tiket ini (saat buyer klik Payment). Format return sama dengan checkPromo. */
export async function redeemPromo(rawCode, discordUserId, ticketRef, roblox = null, limit = 1) {
  if (!dashboardEnabled) return { ok: false, reason: 'unavailable' }
  const args = { p_code: normalizeCode(rawCode), p_user: discordUserId, p_ref: ticketRef }
  const withRoblox = { ...args, p_roblox: roblox?.id ? String(roblox.id) : null, p_roblox_name: roblox?.name || null }
  const missing = (e) => e && /redeem_promo|p_roblox|p_limit|PGRST202/.test(`${e.code} ${e.message}`)
  // Coba versi terbaru dulu; kalau migration 022 / 021 belum dijalankan, pakai fungsi versi sebelumnya (batas 1x)
  let { data, error } = await supabase.rpc('redeem_promo', { ...withRoblox, p_limit: limit })
  if (missing(error)) ({ data, error } = await supabase.rpc('redeem_promo', withRoblox))
  if (missing(error)) ({ data, error } = await supabase.rpc('redeem_promo', args))
  if (error) {
    console.error('Klaim kode promo gagal:', error.message)
    return { ok: false, reason: 'unavailable' }
  }
  return data
}

/** ticket_ref dari pemakaian kode yang masih 'reserved' (untuk dibersihkan kalau tiketnya sudah tidak ada) */
export async function listReservedPromoRefs() {
  if (!dashboardEnabled) return []
  const { data, error } = await supabase.from('promo_redemptions').select('ticket_ref').eq('status', 'reserved')
  if (error) return []
  return [...new Set(data.map((r) => r.ticket_ref).filter(Boolean))]
}

/** Pembayaran dikonfirmasi → pemakaian kode di tiket ini jadi 'used' */
export async function confirmPromo(ticketRef, transactionId) {
  if (!dashboardEnabled) return
  const { error } = await supabase.from('promo_redemptions')
    .update({ status: 'used', used_at: new Date().toISOString(), transaction_id: transactionId })
    .eq('ticket_ref', ticketRef)
  if (error && !promoTableMissing(error)) console.error('Tandai kode promo terpakai gagal:', error.message)
}

/** Tiket batal / ditutup sebelum bayar → kuota kode dikembalikan */
export async function releasePromo(ticketRef) {
  if (!dashboardEnabled) return
  const { data, error } = await supabase.from('promo_redemptions').delete()
    .eq('ticket_ref', ticketRef).eq('status', 'reserved').select('id')
  if (error && !promoTableMissing(error)) console.error('Lepas kode promo gagal:', error.message)
  return data?.length || 0
}

// ---------- Pengaturan (buka/tutup topup, lokasi panel) ----------

export async function getSetting(key, fallback = null) {
  if (!dashboardEnabled) return fallback
  const { data, error } = await supabase.from('app_settings').select('value').eq('key', key).maybeSingle()
  if (error) {
    console.warn(`Baca pengaturan ${key} gagal:`, error.message)
    return fallback
  }
  return data ? data.value : fallback
}

export async function setSetting(key, value) {
  if (!dashboardEnabled) return
  const { error } = await supabase.from('app_settings').upsert({ key, value })
  if (error) console.warn(`Simpan pengaturan ${key} gagal:`, error.message)
}

/** onChange(key, value) setiap pengaturan berubah dari website */
// Kunci yang juga dicek berkala (cadangan kalau realtime Supabase putus diam-diam)
const POLLED_SETTINGS = ['topup_open', 'topup_username_open', 'topup_discount']
export function watchSettings(onChange) {
  if (!dashboardEnabled) return
  const seen = new Map() // key -> JSON nilai terakhir yang sudah diproses
  const emit = (key, value) => {
    const json = JSON.stringify(value)
    if (seen.get(key) === json) return
    seen.set(key, json)
    Promise.resolve(onChange(key, value)).catch((e) => console.error('Sync pengaturan gagal:', e.message))
  }
  supabase
    .channel('bot-app-settings')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'app_settings' }, (payload) => {
      if (payload.new?.key) emit(payload.new.key, payload.new.value)
    })
    .subscribe((status, err) => {
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') console.warn('⚠️  Realtime pengaturan:', status, err?.message || '')
    })
  const poll = async (seed) => {
    const { data, error } = await supabase.from('app_settings').select('key, value').in('key', POLLED_SETTINGS)
    if (error) return console.warn('Cek pengaturan berkala gagal:', error.message)
    for (const { key, value } of data) {
      if (seed) seen.set(key, JSON.stringify(value))
      else if (seen.get(key) !== JSON.stringify(value)) {
        console.log(`🔄 Perubahan ${key} ketahuan dari cek berkala (realtime tidak mengabari)`)
        emit(key, value)
      }
    }
  }
  poll(true).catch(() => {})
  setInterval(() => poll(false).catch((e) => console.warn('Cek pengaturan berkala gagal:', e.message)), 15_000)
}
export function watchAnnouncements(onChange) {
  if (!dashboardEnabled) return
  supabase
    .channel('bot-announcements')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'announcements' }, (payload) => {
      if (payload.new?.id) Promise.resolve(onChange(payload.new)).catch((e) => console.error('Pengumuman gagal diproses:', e.message))
    })
    .subscribe()
}

/** Pengumuman yang masih menunggu (dipakai saat bot baru nyala) */
export async function listWaitingAnnouncements() {
  if (!dashboardEnabled) return []
  const { data, error } = await supabase.from('announcements').select('*').in('status', ['translate', 'pending', 'sending']).order('created_at')
  if (error) { if (!/announcements/.test(error.message)) console.error('Gagal membaca pengumuman:', error.message); return [] }
  return data
}

/** Ubah status hanya kalau status sekarang = from (supaya tidak diproses dobel). return row atau null */
export async function claimAnnouncement(id, from, to) {
  const { data, error } = await supabase.from('announcements').update({ status: to }).eq('id', id).in('status', [].concat(from)).select().maybeSingle()
  if (error) throw error
  return data
}

/** onlyIfStatus: hanya ubah kalau status sekarang masih itu */
export async function updateAnnouncement(id, values, onlyIfStatus = null) {
  let q = supabase.from('announcements').update(values).eq('id', id)
  if (onlyIfStatus) q = q.eq('status', onlyIfStatus)
  const { error } = await q
  if (error) throw error
}

/** Unduh gambar pengumuman dari bucket private "announce" → { buffer, name } */
export async function downloadAnnounceImage(path) {
  const { data, error } = await supabase.storage.from('announce').download(path)
  if (error) throw error
  return { buffer: Buffer.from(await data.arrayBuffer()), name: path.split('/').pop() }
}

// ---------- Top Spender Saujana (menu Saujana di website) ----------
const SAUJANA = 'saujana_leaderboards'

export function watchSaujana(onChange) {
  if (!dashboardEnabled) return
  supabase
    .channel('bot-saujana')
    .on('postgres_changes', { event: '*', schema: 'public', table: SAUJANA }, (payload) => {
      if (payload.new?.id) Promise.resolve(onChange(payload.new)).catch((e) => console.error('Top Spender Saujana gagal diproses:', e.message))
    })
    .subscribe()
}

export async function listWaitingSaujana() {
  if (!dashboardEnabled) return []
  const { data, error } = await supabase.from(SAUJANA).select('*').in('status', ['resolve', 'resolving', 'pending', 'sending']).order('created_at')
  if (error) { if (!/saujana_leaderboards/.test(error.message)) console.error('Gagal membaca Top Spender Saujana:', error.message); return [] }
  return data
}

export async function claimSaujana(id, from, to) {
  const { data, error } = await supabase.from(SAUJANA).update({ status: to }).eq('id', id).in('status', [].concat(from)).select().maybeSingle()
  if (error) throw error
  return data
}

export async function updateSaujana(id, values, onlyIfStatus = null) {
  let q = supabase.from(SAUJANA).update(values).eq('id', id)
  if (onlyIfStatus) q = q.eq('status', onlyIfStatus)
  const { error } = await q
  if (error) throw error
}

/** Akun Discord yang pernah topup di 2Kuli memakai akun Roblox ini (paling baru dulu) */
export async function discordIdsForRoblox(robloxId) {
  if (!dashboardEnabled) return []
  const { data } = await supabase.from('robux_transactions').select('buyer_discord_id')
    .eq('buyer_user_id', robloxId).not('buyer_discord_id', 'is', null).order('created_at', { ascending: false }).limit(20)
  return [...new Set((data || []).map((r) => r.buyer_discord_id))]
}

/** Simpan / ambil gambar kartu profil (bucket private "announce", folder saujana/) */
export async function uploadSaujanaCard(path, buffer) {
  const { error } = await supabase.storage.from('announce').upload(path, buffer, { contentType: 'image/png', upsert: true })
  if (error) throw error
  return path
}

export async function downloadSaujanaCard(path) {
  const { data, error } = await supabase.storage.from('announce').download(path)
  if (error) throw error
  return Buffer.from(await data.arrayBuffer())
}

/** TOP 5 baru → Majesty Member (yang sudah ada tidak diubah) */
export async function addMajestyMembers(rows) {
  if (!dashboardEnabled || !rows.length) return
  const { error } = await supabase.from('saujana_majesty').upsert(rows, { onConflict: 'roblox_id', ignoreDuplicates: true })
  if (error) throw error
}

/** Owner menutup tiket: hapus transaksi tiket ini (+ foto bukti & pemakaian kode promo). true kalau ada yang dihapus. */
export async function deleteTicketTransaction(ticketRef) {
  if (!dashboardEnabled) return false
  const { error: pErr } = await supabase.from('promo_redemptions').delete().eq('ticket_ref', ticketRef)
  if (pErr && !promoTableMissing(pErr)) console.error('Hapus pemakaian kode promo gagal:', pErr.message)
  const { data: row, error } = await supabase.from('robux_transactions').select('id, proof_path').eq('source_ref', ticketRef).maybeSingle()
  if (error) throw error
  if (!row) return false
  const { error: dErr } = await supabase.from('robux_transactions').delete().eq('id', row.id)
  if (dErr) throw dErr
  if (row.proof_path) await supabase.storage.from(BUCKET).remove([row.proof_path]).catch(() => {})
  return true
}
