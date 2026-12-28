import { supabase } from './supabase'
import { compressImage } from './image'

const TABLE = 'robux_transactions'

// Pesan jelas kalau migrasi database (kolom buyer_user_id) belum dijalankan
function friendly(error) {
  if (/buyer_user_id|buyer_display_name/.test(error?.message || '')) {
    return new Error('Database belum di-update. Jalankan file supabase/migration-002-roblox-buyer.sql di Supabase SQL Editor.')
  }
  if (/payment_verified|can_verify_payment|\bprocessed\b/.test(error?.message || '')) {
    return new Error('Database belum di-update. Jalankan file supabase/migration-005-status-transaksi.sql di Supabase SQL Editor.')
  }
  if (/edit_reason/.test(error?.message || '')) {
    return new Error('Database belum di-update. Jalankan file supabase/migration-026-alasan-edit.sql di Supabase SQL Editor.')
  }
  if (/saldo_splits|split_saldo|owner_directory|created_by_email/.test(error?.message || '')) {
    return new Error('Database belum di-update. Jalankan file supabase/migration-003-saldo-owner.sql di Supabase SQL Editor.')
  }
  return error
}
const BUCKET = 'bukti'

export async function listTransactions() {
  // Ikut ambil riwayat edit (migrasi 018); kalau belum ada, tanpa riwayat
  const q = (sel) => supabase.from(TABLE).select(sel)
    .order('purchase_date', { ascending: false })
    .order('created_at', { ascending: false })
  let res = await q('*, robux_transaction_edits(*)')
  if (res.error && /robux_transaction_edits/.test(res.error.message)) res = await q('*')
  if (res.error) throw res.error
  return res.data
}

// URL sementara (1 jam) untuk foto di bucket private
export async function signedUrls(paths) {
  const list = paths.filter(Boolean)
  if (list.length === 0) return {}
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrls(list, 3600)
  if (error) throw error
  return Object.fromEntries(data.filter((d) => d.signedUrl).map((d) => [d.path, d.signedUrl]))
}

async function uploadProof(file) {
  const { blob, ext } = await compressImage(file)
  const d = new Date()
  const path = `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${crypto.randomUUID()}.${ext}`
  const { error } = await supabase.storage
    .from(BUCKET)
    .upload(path, blob, { contentType: blob.type || 'image/jpeg', upsert: false })
  if (error) throw error
  return path
}

async function removeProof(path) {
  if (!path) return
  // Gagal hapus file tidak membatalkan operasi utama
  await supabase.storage.from(BUCKET).remove([path])
}

/**
 * values: { purchase_date, buyer_username, amount, robux, notes }
 * proof:  { file?: File, remove?: boolean }
 */
// Migrasi 012 belum dijalankan → kolom "via" belum ada; simpan tanpa kolom itu
async function withoutViaFallback(run, values) {
  let res = await run(values)
  if (res.error && /\bvia\b/.test(res.error.message)) {
    const { via: _via, ...rest } = values
    res = await run(rest)
  }
  return res
}

export async function createTransaction(values, proof) {
  const proof_path = proof?.file ? await uploadProof(proof.file) : null
  const { data, error } = await withoutViaFallback((v) => supabase.from(TABLE).insert({ ...v, proof_path }).select().single(), values)
  if (error) {
    await removeProof(proof_path)
    throw friendly(error)
  }
  return data
}

export async function updateTransaction(existing, values, proof, reason) {
  if (!reason?.trim()) throw new Error('Alasan edit wajib diisi.')
  let proof_path = existing.proof_path
  let newPath = null
  if (proof?.file) {
    newPath = await uploadProof(proof.file)
    proof_path = newPath
  } else if (proof?.remove) {
    proof_path = null
  }
  const { data, error } = await withoutViaFallback(
    (v) => supabase.from(TABLE).update({ ...v, proof_path, edit_reason: reason.trim() }).eq('id', existing.id).select().single(),
    values,
  )
  if (error) {
    await removeProof(newPath)
    throw friendly(error)
  }
  if (existing.proof_path && existing.proof_path !== proof_path) await removeProof(existing.proof_path)
  return data
}

export async function deleteTransaction(row) {
  const { data, error } = await supabase.from(TABLE).delete().eq('id', row.id).select('id')
  if (error) throw error
  // RLS menolak diam-diam (0 baris): transaksi sudah ikut Bagi 2
  if (!data?.length) throw new Error('Transaksi ini sudah ikut Bagi 2 sehingga tidak bisa dihapus. Kalau ada salah catat, gunakan Edit.')
  await removeProof(row.proof_path)
}

export async function checkOwner() {
  const { data, error } = await supabase.rpc('is_owner')
  if (error) throw error
  return data === true
}

// ---- Owner & Saldo bagi 2 ----

/** Akun owner dari user Supabase: [{ id, email, name }] */
export async function ownerDirectory() {
  const { data, error } = await supabase.rpc('owner_directory')
  if (error) throw friendly(error)
  return data || []
}

export async function listSplits() {
  // Ikut ambil ceklis "sudah diterima" (migrasi 009); kalau belum ada, tanpa ceklis
  let res = await supabase.from('saldo_splits').select('*, saldo_split_acks(*)').order('created_at', { ascending: false })
  if (res.error && /saldo_split_acks/.test(res.error.message)) {
    res = await supabase.from('saldo_splits').select('*').order('created_at', { ascending: false })
  }
  if (res.error) throw friendly(res.error)
  return res.data
}

/** Ceklis / batal ceklis bagian sendiri untuk satu bagi 2 */
export async function setSplitAck(splitId, userId, checked) {
  const q = checked
    ? supabase.from('saldo_split_acks').insert({ split_id: splitId })
    : supabase.from('saldo_split_acks').delete().eq('split_id', splitId).eq('user_id', userId)
  const { error } = await q
  if (error) {
    if (/saldo_split_acks/.test(error.message)) throw new Error('Database belum di-update. Jalankan file supabase/migration-009-ceklis-bagi2.sql di Supabase SQL Editor.')
    if (/row-level security/i.test(error.message)) throw new Error('Kamu hanya bisa menceklis bagianmu sendiri.')
    throw error
  }
}

export async function splitSaldo() {
  const { data, error } = await supabase.rpc('split_saldo')
  if (error) throw friendly(error)
  return data
}

/**
 * Hapus foto bukti payment semua transaksi di lembar yang sudah ditutup Bagi 2
 * (dibuat sebelum Bagi 2 terakhir). Data transaksi tetap ada, ditandai proof_deleted_at.
 * return { count, ids, at }
 */
export async function purgeClosedProofs(lastSplitAt) {
  if (!lastSplitAt) return { count: 0, ids: [], at: null }
  // Pastikan migrasi 023 sudah ada, supaya penghapusan tidak tercatat sebagai "diedit"
  const check = await supabase.from(TABLE).select('proof_deleted_at').limit(1)
  if (check.error) {
    if (/proof_deleted_at/.test(check.error.message)) throw new Error('Database belum di-update. Jalankan file supabase/migration-023-hapus-bukti-lembar-lama.sql di Supabase SQL Editor.')
    throw check.error
  }
  const { data, error } = await supabase.from(TABLE).select('id, proof_path').not('proof_path', 'is', null).lt('created_at', lastSplitAt)
  if (error) throw error
  if (!data.length) return { count: 0, ids: [], at: null }
  const at = new Date().toISOString()
  for (let i = 0; i < data.length; i += 100) {
    const part = data.slice(i, i + 100)
    const { error: e1 } = await supabase.storage.from(BUCKET).remove(part.map((r) => r.proof_path))
    if (e1) throw e1
    const { error: e2 } = await supabase.from(TABLE).update({ proof_path: null, proof_deleted_at: at }).in('id', part.map((r) => r.id))
    if (e2) throw e2
  }
  return { count: data.length, ids: data.map((r) => r.id), at }
}

export async function deleteSplit(id) {
  const { error } = await supabase.from('saldo_splits').delete().eq('id', id)
  if (error) throw friendly(error)
}

// ---- Ceklis status transaksi ----

/** Apakah akun yang login boleh validasi uang masuk (Thalvior) */
export async function canVerifyPayment() {
  const { data, error } = await supabase.rpc('can_verify_payment')
  if (error) return false
  return data === true
}

/** field: 'payment_verified' | 'processed' */
export async function setTxStatus(id, field, value) {
  const { data, error } = await supabase.from(TABLE).update({ [field]: value }).eq('id', id).select().single()
  if (error) throw friendly(error)
  return data
}
