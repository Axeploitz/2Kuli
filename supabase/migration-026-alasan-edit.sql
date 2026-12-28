-- =====================================================================
-- Migrasi 026: Alasan edit transaksi wajib diisi
--   Setiap edit isi transaksi lewat website wajib menyertakan alasan.
--   Website mengirim alasan lewat kolom robux_transactions.edit_reason;
--   trigger memindahkannya ke robux_transaction_edits.reason lalu
--   mengosongkannya lagi, jadi edit berikutnya wajib isi alasan baru.
--   Edit tanpa alasan ditolak database.
-- Jalankan SETELAH migration-018 dan migration-023. Aman dijalankan ulang.
-- =====================================================================

alter table public.robux_transactions add column if not exists edit_reason text;
alter table public.robux_transaction_edits add column if not exists reason text;

create or replace function public.track_tx_edit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  ch jsonb := '{}'::jsonb;
  why text := nullif(btrim(coalesce(new.edit_reason, '')), '');
begin
  -- Alasan hanya titipan untuk riwayat, tidak disimpan di transaksi
  new.edit_reason := null;

  -- Hanya edit dari website (akun owner login). Bot memakai service role → auth.uid() kosong.
  if auth.uid() is null then return new; end if;

  -- Hapus foto bukti setelah Bagi 2: bukan edit isi, penanda "diedit" tidak berubah
  if new.proof_path is null and old.proof_path is not null and new.proof_deleted_at is not null and old.proof_deleted_at is null then
    new.edited_at := old.edited_at; new.edited_by := old.edited_by; new.edit_count := old.edit_count;
    return new;
  end if;

  if new.amount is distinct from old.amount then ch := ch || jsonb_build_object('amount', jsonb_build_array(old.amount, new.amount)); end if;
  if new.robux is distinct from old.robux then ch := ch || jsonb_build_object('robux', jsonb_build_array(old.robux, new.robux)); end if;
  if new.buyer_username is distinct from old.buyer_username then ch := ch || jsonb_build_object('buyer_username', jsonb_build_array(old.buyer_username, new.buyer_username)); end if;
  if new.purchase_date is distinct from old.purchase_date then ch := ch || jsonb_build_object('purchase_date', jsonb_build_array(old.purchase_date, new.purchase_date)); end if;
  if new.via is distinct from old.via then ch := ch || jsonb_build_object('via', jsonb_build_array(old.via, new.via)); end if;
  if new.notes is distinct from old.notes then ch := ch || jsonb_build_object('notes', jsonb_build_array(old.notes, new.notes)); end if;
  if new.proof_path is distinct from old.proof_path then ch := ch || jsonb_build_object('proof', true); end if;

  if ch = '{}'::jsonb then
    -- Bukan edit isi: kolom penanda tidak boleh diubah manual
    new.edited_at := old.edited_at; new.edited_by := old.edited_by; new.edit_count := old.edit_count;
    return new;
  end if;

  if why is null then
    raise exception 'Alasan edit wajib diisi' using errcode = 'P0001';
  end if;

  new.edited_at := now();
  new.edited_by := auth.uid();
  new.edit_count := coalesce(old.edit_count, 0) + 1;
  insert into public.robux_transaction_edits (transaction_id, edited_by, changes, reason) values (new.id, auth.uid(), ch, left(why, 300));
  return new;
end; $$;

notify pgrst, 'reload schema';
