-- =====================================================================
-- Migrasi 025: Majesty Member (Top Spender Saujana)
--   saujana_majesty : semua akun Roblox yang pernah masuk TOP 5 Top Spender Saujana.
--     - Tidak diumumkan lagi sebagai TOP 1–5 di periode berikutnya (TOP baru = spender baru).
--     - Ditampilkan di daftar "MAJESTY MEMBER" paling bawah, dengan spending periode terbaru.
--     - Bot otomatis menambahkan TOP 5 baru setelah leaderboard berhasil dikirim.
--   saujana_leaderboards.majesty : snapshot daftar member + spending periode itu.
-- Aman dijalankan ulang.
-- =====================================================================

create table if not exists public.saujana_majesty (
  roblox_id     text primary key,
  name          text,                       -- username Roblox (bisa berubah, diperbarui bot)
  display_name  text,
  discord_id    text,
  since         text not null default '',    -- periode pertama kali masuk TOP 5, contoh "NOV 2026"
  rank          int,                         -- peringkat saat masuk
  total         numeric,                     -- spending saat masuk
  leaderboard_id uuid references public.saujana_leaderboards (id) on delete set null,
  created_at    timestamptz not null default now()
);

alter table public.saujana_majesty enable row level security;
drop policy if exists "owner select" on public.saujana_majesty;
drop policy if exists "owner insert" on public.saujana_majesty;
drop policy if exists "owner update" on public.saujana_majesty;
drop policy if exists "owner delete" on public.saujana_majesty;
create policy "owner select" on public.saujana_majesty for select to authenticated using (public.is_owner());
create policy "owner insert" on public.saujana_majesty for insert to authenticated with check (public.is_owner());
create policy "owner update" on public.saujana_majesty for update to authenticated using (public.is_owner()) with check (public.is_owner());
create policy "owner delete" on public.saujana_majesty for delete to authenticated using (public.is_owner());

alter table public.saujana_leaderboards add column if not exists majesty jsonb not null default '[]'::jsonb;
  -- [{ roblox_id, name, display_name, discord_id, since, total, purchases }]

-- TOP 5 dari post Top Spender sebelumnya (periode 1–11 Nov 2026, dikirim manual)
insert into public.saujana_majesty (roblox_id, name, display_name, discord_id, since, rank, total) values
  ('10989446132', 'kalzzz_u',     'dyy',              '1512097453707362516', 'NOV 2026', 1, 16755),
  ('10708112432', 'Laaloboy90',   'TruthfullyJayson', null,                  'NOV 2026', 2, 9533),
  ('11644000909', 'GeojeYahoyai', 'Unayaha',          null,                  'NOV 2026', 3, 9184),
  ('2936834701',  'laaloboy',     'TruthfullyCeejay', null,                  'NOV 2026', 4, 8140),
  ('2588507979',  'MrPakel',      'MasPakel',         '521666619622293504',  'NOV 2026', 5, 7734)
on conflict (roblox_id) do nothing;

notify pgrst, 'reload schema';
