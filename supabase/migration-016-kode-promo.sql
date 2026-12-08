-- =====================================================================
-- Migrasi 016: Kode diskon / voucher (menu "Code" di dashboard)
--   promo_codes       : kode buatan owner (persen atau potongan Rupiah),
--                       kuota user, masa berlaku, aktif/nonaktif.
--   promo_redemptions : pemakaian kode, 1 akun Discord = 1x per kode.
--                       status 'reserved' saat buyer klik Payment di tiket,
--                       'used' saat pembayaran dikonfirmasi. Tiket batal/
--                       ditutup sebelum bayar → reservasi dilepas lagi.
--   redeem_promo()    : klaim kode secara atomik (kuota tidak bisa jebol
--                       walau beberapa buyer klik bersamaan). Hanya bot.
-- Jalankan SETELAH migration-015. Aman dijalankan ulang.
-- =====================================================================

create table if not exists public.promo_codes (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique check (code ~ '^[A-Z0-9_-]{3,20}$'),
  kind        text not null default 'percent' check (kind in ('percent', 'amount')),
  value       integer not null check (value > 0),
  max_uses    integer check (max_uses is null or max_uses > 0),  -- null = tanpa batas
  starts_at   timestamptz not null default now(),
  expires_at  timestamptz,                                        -- null = tanpa batas waktu
  active      boolean not null default true,
  notes       text,
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint promo_percent_range check (kind <> 'percent' or value between 1 and 100)
);

drop trigger if exists promo_codes_touch on public.promo_codes;
create trigger promo_codes_touch before update on public.promo_codes
for each row execute function public.touch_updated_at();

create table if not exists public.promo_redemptions (
  id               uuid primary key default gen_random_uuid(),
  code_id          uuid not null references public.promo_codes(id) on delete cascade,
  discord_user_id  text not null,
  ticket_ref       text,
  status           text not null default 'reserved' check (status in ('reserved', 'used')),
  transaction_id   uuid references public.robux_transactions(id) on delete set null,
  created_at       timestamptz not null default now(),
  used_at          timestamptz,
  unique (code_id, discord_user_id)
);
create index if not exists promo_redemptions_ref_idx on public.promo_redemptions (ticket_ref);

alter table public.robux_transactions add column if not exists promo_code text;

-- RLS: owner kelola kode lewat website; pemakaian hanya bisa dilihat / dihapus (untuk membebaskan kuota)
alter table public.promo_codes enable row level security;
alter table public.promo_redemptions enable row level security;

drop policy if exists "owner select" on public.promo_codes;
drop policy if exists "owner insert" on public.promo_codes;
drop policy if exists "owner update" on public.promo_codes;
drop policy if exists "owner delete" on public.promo_codes;
create policy "owner select" on public.promo_codes for select to authenticated using (public.is_owner());
create policy "owner insert" on public.promo_codes for insert to authenticated with check (public.is_owner());
create policy "owner update" on public.promo_codes for update to authenticated using (public.is_owner()) with check (public.is_owner());
create policy "owner delete" on public.promo_codes for delete to authenticated using (public.is_owner());

drop policy if exists "owner select" on public.promo_redemptions;
drop policy if exists "owner delete" on public.promo_redemptions;
create policy "owner select" on public.promo_redemptions for select to authenticated using (public.is_owner());
create policy "owner delete" on public.promo_redemptions for delete to authenticated using (public.is_owner());

-- Klaim kode untuk satu buyer di satu tiket. Return jsonb { ok, reason?, code?, kind?, value? }
create or replace function public.redeem_promo(p_code text, p_user text, p_ref text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.promo_codes;
  r public.promo_redemptions;
  n integer;
begin
  select * into c from public.promo_codes where code = upper(trim(p_code)) for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;

  select * into r from public.promo_redemptions where code_id = c.id and discord_user_id = p_user;
  if found then
    if r.ticket_ref is not distinct from p_ref then
      return jsonb_build_object('ok', true, 'code', c.code, 'kind', c.kind, 'value', c.value); -- klik ulang di tiket yang sama
    end if;
    return jsonb_build_object('ok', false, 'reason', 'used');
  end if;

  if not c.active then return jsonb_build_object('ok', false, 'reason', 'inactive'); end if;
  if c.starts_at > now() then return jsonb_build_object('ok', false, 'reason', 'not_started'); end if;
  if c.expires_at is not null and c.expires_at <= now() then return jsonb_build_object('ok', false, 'reason', 'expired'); end if;

  select count(*) into n from public.promo_redemptions where code_id = c.id;
  if c.max_uses is not null and n >= c.max_uses then return jsonb_build_object('ok', false, 'reason', 'limit'); end if;

  insert into public.promo_redemptions (code_id, discord_user_id, ticket_ref) values (c.id, p_user, p_ref);
  return jsonb_build_object('ok', true, 'code', c.code, 'kind', c.kind, 'value', c.value);
end; $$;

revoke all on function public.redeem_promo(text, text, text) from public, anon, authenticated;
grant execute on function public.redeem_promo(text, text, text) to service_role;

-- Realtime: dashboard ikut berubah saat kode dipakai di Discord
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'promo_codes') then
    alter publication supabase_realtime add table public.promo_codes;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'promo_redemptions') then
    alter publication supabase_realtime add table public.promo_redemptions;
  end if;
end $$;

notify pgrst, 'reload schema';
