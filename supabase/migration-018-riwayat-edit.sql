-- =====================================================================
-- Migrasi 018: Tanda "diedit oleh" + riwayat edit transaksi
--   Setiap owner mengubah isi transaksi lewat website (nominal, Robux,
--   username, tanggal, kategori, catatan, foto bukti), server mencatat:
--     - robux_transactions.edited_at / edited_by / edit_count
--     - robux_transaction_edits: apa yang berubah (nilai lama → baru)
--   Ceklis status (Uang masuk / Diproses) dan perubahan dari bot tidak
--   dihitung sebagai edit. Saldo tetap dihitung dari total nominal,
--   jadi edit nominal otomatis mengubah saldo.
-- Aman dijalankan ulang.
-- =====================================================================

alter table public.robux_transactions add column if not exists edited_at  timestamptz;
alter table public.robux_transactions add column if not exists edited_by  uuid;
alter table public.robux_transactions add column if not exists edit_count integer not null default 0;

create table if not exists public.robux_transaction_edits (
  id              uuid primary key default gen_random_uuid(),
  transaction_id  uuid not null references public.robux_transactions(id) on delete cascade,
  edited_by       uuid,
  edited_at       timestamptz not null default now(),
  changes         jsonb not null   -- { "amount": [lama, baru], "robux": [..], ..., "proof": true }
);
create index if not exists robux_transaction_edits_tx_idx on public.robux_transaction_edits (transaction_id, edited_at);

alter table public.robux_transaction_edits enable row level security;
drop policy if exists "owner select" on public.robux_transaction_edits;
create policy "owner select" on public.robux_transaction_edits for select to authenticated using (public.is_owner());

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

drop trigger if exists robux_transactions_track_edit on public.robux_transactions;
create trigger robux_transactions_track_edit before update on public.robux_transactions
for each row execute function public.track_tx_edit();

notify pgrst, 'reload schema';
