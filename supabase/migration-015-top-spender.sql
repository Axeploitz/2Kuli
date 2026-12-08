-- =====================================================================
-- Migrasi 015: Top Spender Robux di Discord
--   - Kolom buyer_discord_id: akun Discord pembuat tiket, supaya bot bisa
--     men-tag pembeli di papan peringkat Top Spender.
--   - Transaksi lama diisi otomatis oleh bot (dicocokkan dari catatan tiket
--     atau dari transaksi lain dengan akun Roblox yang sama).
-- Jalankan SETELAH migration-014. Aman dijalankan ulang.
-- =====================================================================

alter table public.robux_transactions add column if not exists buyer_discord_id text;
create index if not exists robux_tx_discord_idx on public.robux_transactions (buyer_discord_id) where buyer_discord_id is not null;

notify pgrst, 'reload schema';
