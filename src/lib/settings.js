import { supabase } from './supabase'

function friendly(error) {
  if (/app_settings/.test(error?.message || '')) {
    return new Error('Database belum di-update. Jalankan file supabase/migration-010-buka-tutup-topup.sql di Supabase SQL Editor.')
  }
  return error
}

/**
 * Saklar buka/tutup yang dibaca bot Discord secara realtime.
 *   'topup_open'          : tiket topup (= /opentopup /closetopup)
 *   'topup_username_open' : layanan Via Username (= /bukausn /tutupusn)
 * return { open: boolean, updated_at, updated_by }
 */
export async function getOpenStatus(key = 'topup_open') {
  const { data, error } = await supabase.from('app_settings').select('*').eq('key', key).maybeSingle()
  if (error) throw friendly(error)
  return { open: data ? data.value !== false : true, updated_at: data?.updated_at, updated_by: data?.updated_by }
}

export async function setOpen(key, open) {
  const { error } = await supabase.from('app_settings').upsert({ key, value: open })
  if (error) throw friendly(error)
}

export const getTopupStatus = () => getOpenStatus('topup_open')
export const setTopupOpen = (open) => setOpen('topup_open', open)
