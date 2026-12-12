-- =====================================================================
-- Migrasi 022: Top 3 Spender boleh memakai kode promo 2x
--   Sebelumnya 1 akun Discord hanya boleh punya 1 baris pemakaian per kode
--   (unique code_id + discord_user_id). Sekarang batasnya dikirim bot lewat
--   p_limit: 1 untuk buyer biasa, 2 untuk akun Discord yang masuk Top 3 Spender
--   (total semua transaksi).
--   Buyer biasa: 1x per akun Discord DAN 1x per akun Roblox.
--   Top 3 Spender: 2x per akun Discord, bebas untuk username Roblox mana pun
--   (username yang sama boleh 2x), jadi batas per akun Roblox tidak berlaku.
-- Jalankan SETELAH migration-021. Aman dijalankan ulang.
-- =====================================================================

alter table public.promo_redemptions drop constraint if exists promo_redemptions_code_id_discord_user_id_key;
create index if not exists promo_redemptions_user_idx on public.promo_redemptions (code_id, discord_user_id);

drop function if exists public.redeem_promo(text, text, text);
drop function if exists public.redeem_promo(text, text, text, text, text);
create or replace function public.redeem_promo(
  p_code text, p_user text, p_ref text,
  p_roblox text default null, p_roblox_name text default null, p_limit integer default 1
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.promo_codes;
  n integer;
  lim integer := greatest(1, least(coalesce(p_limit, 1), 2));
begin
  -- Kunci baris kode: klaim untuk kode yang sama berjalan satu per satu
  select * into c from public.promo_codes where code = upper(trim(p_code)) for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;

  -- Sudah diklaim di tiket ini (klik Payment ulang) → tetap berlaku, tidak menambah pemakaian
  if exists (select 1 from public.promo_redemptions where code_id = c.id and discord_user_id = p_user and ticket_ref is not distinct from p_ref) then
    return jsonb_build_object('ok', true, 'code', c.code, 'kind', c.kind, 'value', c.value);
  end if;

  select count(*) into n from public.promo_redemptions where code_id = c.id and discord_user_id = p_user;
  if n >= lim then return jsonb_build_object('ok', false, 'reason', 'used'); end if;

  if p_roblox is not null and lim = 1 then -- batas per akun Roblox hanya untuk buyer biasa
    select count(*) into n from public.promo_redemptions where code_id = c.id and roblox_user_id = p_roblox and ticket_ref is distinct from p_ref;
    if n >= lim then return jsonb_build_object('ok', false, 'reason', 'used_roblox'); end if;
  end if;

  if not c.active then return jsonb_build_object('ok', false, 'reason', 'inactive'); end if;
  if c.starts_at > now() then return jsonb_build_object('ok', false, 'reason', 'not_started'); end if;
  if c.expires_at is not null and c.expires_at <= now() then return jsonb_build_object('ok', false, 'reason', 'expired'); end if;

  select count(*) into n from public.promo_redemptions where code_id = c.id;
  if c.max_uses is not null and n >= c.max_uses then return jsonb_build_object('ok', false, 'reason', 'limit'); end if;

  insert into public.promo_redemptions (code_id, discord_user_id, ticket_ref, roblox_user_id, roblox_username)
  values (c.id, p_user, p_ref, p_roblox, p_roblox_name);
  return jsonb_build_object('ok', true, 'code', c.code, 'kind', c.kind, 'value', c.value);
end; $$;

revoke all on function public.redeem_promo(text, text, text, text, text, integer) from public, anon, authenticated;
grant execute on function public.redeem_promo(text, text, text, text, text, integer) to service_role;

notify pgrst, 'reload schema';
