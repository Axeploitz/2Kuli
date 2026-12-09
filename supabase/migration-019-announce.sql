-- =====================================================================
-- Migrasi 019: Menu "Announce" (pengumuman ke Discord dari website)
--   announcements : pengumuman buatan owner. Bot Discord memantau tabel ini
--                   secara realtime, menerjemahkan ke Inggris untuk
--                   #international-chat, lalu mengirim ke semua channel
--                   pengumuman dengan tag @everyone.
--   Status:
--     translate → owner minta preview terjemahan, bot mengisi message_en → draft
--     draft     → terjemahan siap, owner bisa cek / ubah dulu
--     pending   → owner klik Kirim, bot mengambil → sending → sent / partial / failed
--   Gambar disimpan di bucket private "announce" (maks 8 MB per file, maks 4 file).
-- Aman dijalankan ulang.
-- =====================================================================

create table if not exists public.announcements (
  id            uuid primary key default gen_random_uuid(),
  message       text not null check (char_length(message) between 1 and 1900),
  message_en    text check (message_en is null or char_length(message_en) <= 1900),
  images        text[] not null default '{}',            -- path di bucket "announce"
  mention_everyone boolean not null default true,
  status        text not null default 'pending'
                check (status in ('translate', 'draft', 'pending', 'sending', 'sent', 'partial', 'failed')),
  translator    text,                                    -- 'claude' | 'google'
  results       jsonb not null default '[]'::jsonb,      -- [{ channel_id, channel_name, lang, ok, message_id?, url?, error? }]
  error         text,
  created_by    uuid default auth.uid(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  sent_at       timestamptz,
  constraint announce_images_max check (coalesce(array_length(images, 1), 0) <= 4)
);
create index if not exists announcements_created_idx on public.announcements (created_at desc);

drop trigger if exists announcements_touch on public.announcements;
create trigger announcements_touch before update on public.announcements
for each row execute function public.touch_updated_at();

alter table public.announcements enable row level security;
drop policy if exists "owner select" on public.announcements;
drop policy if exists "owner insert" on public.announcements;
drop policy if exists "owner update" on public.announcements;
drop policy if exists "owner delete" on public.announcements;
create policy "owner select" on public.announcements for select to authenticated using (public.is_owner());
create policy "owner insert" on public.announcements for insert to authenticated with check (public.is_owner());
create policy "owner update" on public.announcements for update to authenticated using (public.is_owner()) with check (public.is_owner());
create policy "owner delete" on public.announcements for delete to authenticated using (public.is_owner());

-- Bucket private untuk gambar pengumuman (bot mengunduh pakai secret key)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('announce', 'announce', false, 8388608, array['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
on conflict (id) do update set file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "owner read announce"   on storage.objects;
drop policy if exists "owner upload announce" on storage.objects;
drop policy if exists "owner delete announce" on storage.objects;
create policy "owner read announce"   on storage.objects for select to authenticated using (bucket_id = 'announce' and public.is_owner());
create policy "owner upload announce" on storage.objects for insert to authenticated with check (bucket_id = 'announce' and public.is_owner());
create policy "owner delete announce" on storage.objects for delete to authenticated using (bucket_id = 'announce' and public.is_owner());

-- Realtime: bot langsung tahu ada pengumuman baru, website langsung lihat hasil kirim
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'announcements') then
    alter publication supabase_realtime add table public.announcements;
  end if;
end $$;

notify pgrst, 'reload schema';
