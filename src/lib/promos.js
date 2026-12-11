import { supabase } from './supabase'

export const CODE_RE = /^[A-Z0-9_-]{3,20}$/
export const DAY_MS = 24 * 60 * 60 * 1000

function friendly(error) {
  const msg = error?.message || ''
  // Kolom dari migrasi yang lebih baru dicek dulu, karena pesannya juga menyebut promo_codes
  if (/min_robux/.test(msg)) return new Error('Database belum di-update. Jalankan file supabase/migration-020-minimal-robux-kode.sql di Supabase SQL Editor.')
  if (/roblox_user_id|roblox_username/.test(msg)) return new Error('Database belum di-update. Jalankan file supabase/migration-021-kode-per-akun-roblox.sql di Supabase SQL Editor.')
  if (/promo_codes|promo_redemptions/.test(msg) && /does not exist|schema cache|relation/.test(msg)) {
    return new Error('Database belum di-update. Jalankan file supabase/migration-016-kode-promo.sql di Supabase SQL Editor.')
  }
  if (error?.code === '23505' || /duplicate key/.test(msg)) return new Error('Kode ini sudah ada. Pakai nama kode lain.')
  if (/promo_percent_range/.test(msg)) return new Error('Diskon persen harus antara 1 dan 100.')
  if (/code_check|promo_codes_code_check/.test(msg)) return new Error('Kode hanya boleh huruf besar, angka, - dan _ (3–20 karakter).')
  return error
}

export async function listPromoCodes() {
  const { data, error } = await supabase.from('promo_codes').select('*').order('created_at', { ascending: false })
  if (error) throw friendly(error)
  return data
}

/** Semua pemakaian + data transaksi yang terkait (kalau sudah dibayar) */
export async function listRedemptions() {
  const { data, error } = await supabase.from('promo_redemptions')
    .select('*, robux_transactions(buyer_username, buyer_display_name, amount, robux, purchase_date)')
    .order('created_at', { ascending: false })
  if (error) throw friendly(error)
  return data
}

/** values: { code, kind, value, max_uses, min_robux, starts_at, expires_at, active, notes } */
export async function savePromoCode(existing, values) {
  const q = existing
    ? supabase.from('promo_codes').update(values).eq('id', existing.id)
    : supabase.from('promo_codes').insert(values)
  const { data, error } = await q.select().single()
  if (error) throw friendly(error)
  return data
}

export async function setPromoActive(id, active) {
  const { error } = await supabase.from('promo_codes').update({ active }).eq('id', id)
  if (error) throw friendly(error)
}

export async function deletePromoCode(id) {
  const { error } = await supabase.from('promo_codes').delete().eq('id', id)
  if (error) throw friendly(error)
}

/** Hapus satu pemakaian → kuota user itu kembali (mis. salah pakai) */
export async function deleteRedemption(id) {
  const { error } = await supabase.from('promo_redemptions').delete().eq('id', id)
  if (error) throw friendly(error)
}

/**
 * Status kode saat ini.
 * return { key: 'active'|'inactive'|'expired'|'scheduled'|'full', label, tone }
 */
export function promoStatus(c, used, now = Date.now()) {
  if (!c.active) return { key: 'inactive', label: 'Nonaktif', tone: 'bg-line text-muted' }
  if (c.expires_at && new Date(c.expires_at).getTime() <= now) return { key: 'expired', label: 'Kedaluwarsa', tone: 'bg-danger/15 text-danger' }
  if (new Date(c.starts_at).getTime() > now) return { key: 'scheduled', label: 'Terjadwal', tone: 'bg-gold/15 text-gold-soft' }
  if (c.max_uses != null && used >= c.max_uses) return { key: 'full', label: 'Kuota habis', tone: 'bg-danger/15 text-danger' }
  return { key: 'active', label: 'Aktif', tone: 'bg-ok/15 text-ok' }
}

export const promoValueText = (c) => (c.kind === 'percent'
  ? `${c.value}%`
  : new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(c.value))
