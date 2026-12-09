-- =====================================================================
-- Migrasi 017: ceklis "sudah diterima" (bagi 2) tidak bisa dibatalkan.
--   Sekali owner menceklis bagiannya, ceklis itu permanen.
-- Jalankan SETELAH migration-009. Aman dijalankan ulang.
-- =====================================================================

drop policy if exists "self unack" on public.saldo_split_acks;

notify pgrst, 'reload schema';
