-- =====================================================================
-- Migrasi 023: Foto bukti payment dihapus setelah Bagi 2
--   Setelah owner klik Bagi 2, website menghapus foto bukti semua transaksi
--   di lembar yang ditutup (hemat penyimpanan). Data transaksi tetap ada.
--   robux_transactions.proof_deleted_at : kapan foto buktinya dihapus.
--   Penghapusan ini tidak dihitung sebagai "diedit" (tidak masuk riwayat edit).
-- Jalankan SETELAH migration-018. Aman dijalankan ulang.
-- =====================================================================

alter table public.robux_transactions add column if not exists proof_deleted_at timestamptz;

create or replace function public.track_tx_edit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  ch jsonb := '{}'::jsonb;
begin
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

  new.edited_at := now();
  new.edited_by := auth.uid();
  new.edit_count := coalesce(old.edit_count, 0) + 1;
  insert into public.robux_transaction_edits (transaction_id, edited_by, changes) values (new.id, auth.uid(), ch);
  return new;
end; $$;

notify pgrst, 'reload schema';
