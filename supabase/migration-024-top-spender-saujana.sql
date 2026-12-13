-- =====================================================================
-- Migrasi 024: Menu "Saujana" (Top Spender Saujana dari laporan Sales Of Goods)
--   saujana_leaderboards : 1 baris = 1 leaderboard (biasanya per bulan).
--   Website mengolah CSV → top 5 Roblox user id + total Robux, lalu bot Discord:
--     resolve  → bot mengisi nama Roblox, kandidat akun Discord, gambar kartu profil → draft
--     draft    → owner cek / pilih akun Discord tiap peringkat
--     pending  → owner klik Kirim, bot mengirim ke #top-spender-saujana → sending → sent / partial / failed
--   Gambar kartu profil disimpan di bucket private "announce" (folder saujana/).
-- Aman dijalankan ulang.
-- =====================================================================

create table if not exists public.saujana_leaderboards (
  id          uuid primary key default gen_random_uuid(),
  period      text not null default '',              -- contoh: "1–13 Des 2026"
  source      jsonb not null default '{}'::jsonb,     -- ringkasan CSV: { files, rows, purchases, robux, from, to }
  entries     jsonb not null default '[]'::jsonb,     -- [{ rank, roblox_id, total, purchases, name?, display_name?, discord_id?, candidates?, card? }]
  status      text not null default 'resolve'
              check (status in ('resolve', 'resolving', 'draft', 'pending', 'sending', 'sent', 'partial', 'failed')),
  results     jsonb not null default '[]'::jsonb,     -- [{ rank, ok, message_id?, url?, error? }]
  error       text,
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  sent_at     timestamptz
);
create index if not exists saujana_lb_created_idx on public.saujana_leaderboards (created_at desc);

drop trigger if exists saujana_lb_touch on public.saujana_leaderboards;
create trigger saujana_lb_touch before update on public.saujana_leaderboards
for each row execute function public.touch_updated_at();

alter table public.saujana_leaderboards enable row level security;
drop policy if exists "owner select" on public.saujana_leaderboards;
drop policy if exists "owner insert" on public.saujana_leaderboards;
drop policy if exists "owner update" on public.saujana_leaderboards;
drop policy if exists "owner delete" on public.saujana_leaderboards;
create policy "owner select" on public.saujana_leaderboards for select to authenticated using (public.is_owner());
create policy "owner insert" on public.saujana_leaderboards for insert to authenticated with check (public.is_owner());
create policy "owner update" on public.saujana_leaderboards for update to authenticated using (public.is_owner()) with check (public.is_owner());
create policy "owner delete" on public.saujana_leaderboards for delete to authenticated using (public.is_owner());

do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'saujana_leaderboards') then
    alter publication supabase_realtime add table public.saujana_leaderboards;
  end if;
end $$;

notify pgrst, 'reload schema';
