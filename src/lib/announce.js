import { supabase } from './supabase'
import { compressImage } from './image'

const TABLE = 'announcements'
const BUCKET = 'announce'
export const MAX_LEN = 1900
export const MAX_IMAGES = 4

function friendly(error) {
  const msg = error?.message || ''
  if (/announcements|announce/.test(msg) && /does not exist|schema cache|relation|bucket not found/i.test(msg)) {
    return new Error('Database belum di-update. Jalankan file supabase/migration-019-announce.sql di Supabase SQL Editor.')
  }
  return error
}

export async function listAnnouncements(limit = 50) {
  const { data, error } = await supabase.from(TABLE).select('*').order('created_at', { ascending: false }).limit(limit)
  if (error) throw friendly(error)
  return data
}

/** Buat pengumuman baru. status: 'translate' (minta terjemahan dulu) atau 'pending' (langsung kirim) */
export async function createAnnouncement(values) {
  const { data, error } = await supabase.from(TABLE).insert(values).select().single()
  if (error) throw friendly(error)
  return data
}

export async function updateAnnouncement(id, values) {
  const { data, error } = await supabase.from(TABLE).update(values).eq('id', id).select().single()
  if (error) throw friendly(error)
  return data
}

export async function deleteAnnouncement(id) {
  const { error } = await supabase.from(TABLE).delete().eq('id', id)
  if (error) throw friendly(error)
}

export async function uploadAnnounceImage(file) {
  const { blob, ext } = await compressImage(file, 2048, 0.85)
  if (blob.size > 8 * 1024 * 1024) throw new Error('Gambar terlalu besar (maks 8 MB).')
  const d = new Date()
  const path = `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${crypto.randomUUID()}.${ext}`
  const { error } = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: blob.type || 'image/jpeg', upsert: false })
  if (error) throw friendly(error)
  return path
}

export async function removeAnnounceImages(paths) {
  if (paths.length) await supabase.storage.from(BUCKET).remove(paths)
}

export async function announceImageUrls(paths) {
  const list = [...new Set(paths.filter(Boolean))]
  if (!list.length) return {}
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrls(list, 3600)
  if (error) return {}
  return Object.fromEntries(data.filter((d) => d.signedUrl).map((d) => [d.path, d.signedUrl]))
}
