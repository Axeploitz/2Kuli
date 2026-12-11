-- =====================================================================
-- Migrasi 020: Minimal pembelian Robux untuk kode diskon / voucher (opsional)
--   promo_codes.min_robux : kode baru berlaku kalau jumlah Robux yang dibeli
--                           >= nilai ini. null = tanpa minimal.
-- Jalankan SETELAH migration-016. Aman dijalankan ulang.
-- =====================================================================

alter table public.promo_codes add column if not exists min_robux integer;

alter table public.promo_codes drop constraint if exists promo_min_robux_positive;
alter table public.promo_codes add constraint promo_min_robux_positive check (min_robux is null or min_robux > 0);

notify pgrst, 'reload schema';
