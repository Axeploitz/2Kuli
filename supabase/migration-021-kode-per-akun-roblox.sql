-- =====================================================================
-- Migrasi 021: Kode promo 1x pakai per akun Discord DAN per akun Roblox
--   promo_redemptions.roblox_user_id / roblox_username : akun Roblox penerima
--   redeem_promo() menolak kalau akun Discord ATAU akun Roblox sudah pernah
--   memakai kode yang sama (reason 'used' / 'used_roblox').
-- Jalankan SETELAH migration-016. Aman dijalankan ulang.
-- =====================================================================

alter table public.promo_redemptions add column if not exists roblox_user_id text;
alter table public.promo_redemptions add column if not exists roblox_username text;
create index if not exists promo_redemptions_roblox_idx on public.promo_redemptions (code_id, roblox_user_id);

-- Pemakaian lama yang sudah dibayar: isi akun Roblox dari transaksinya
update public.promo_redemptions pr
set roblox_user_id = t.buyer_user_id::text, roblox_username = t.buyer_username
from public.robux_transactions t
where pr.transaction_id = t.id and pr.roblox_user_id is null and t.buyer_user_id is not null;

drop function if exists public.redeem_promo(text, text, text);
create or replace function public.redeem_promo(p_code text, p_user text, p_ref text, p_roblox text default null, p_roblox_name text default null)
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
  -- Kunci baris kode: klaim untuk kode yang sama berjalan satu per satu
  select * into c from public.promo_codes where code = upper(trim(p_code)) for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;

  select * into r from public.promo_redemptions where code_id = c.id and discord_user_id = p_user;
  if found then
    if r.ticket_ref is not distinct from p_ref then
      return jsonb_build_object('ok', true, 'code', c.code, 'kind', c.kind, 'value', c.value); -- klik ulang di tiket yang sama
    end if;
    return jsonb_build_object('ok', false, 'reason', 'used');
  end if;

  if p_roblox is not null and exists (
    select 1 from public.promo_redemptions where code_id = c.id and roblox_user_id = p_roblox and ticket_ref is distinct from p_ref
  ) then
    return jsonb_build_object('ok', false, 'reason', 'used_roblox');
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

revoke all on function public.redeem_promo(text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.redeem_promo(text, text, text, text, text) to service_role;

notify pgrst, 'reload schema';
