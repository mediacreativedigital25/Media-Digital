# Panduan Migrasi Full Supabase — Media Creative Digital

Ikuti urutan langkah berikut agar aplikasi berjalan **100% di Supabase** (database tabel relasional + Supabase Storage untuk file/gambar) tanpa bergantung pada file lokal.

## 1. Import Skema SQL ke Supabase
1. Buka proyek Anda di **Supabase Dashboard**.
2. Masuk ke menu **SQL Editor** → **New Query**.
3. Salin seluruh isi file **`supabase/schema.sql`** (atau unduh langsung dari menu **Infrastruktur → Unduh `schema.sql`** di dashboard Super Admin).
4. Klik **Run**. Skrip bersifat *idempotent* sehingga aman dijalankan ulang pada database baru maupun database lama.
5. Pastikan bucket **`mcd-media`** muncul di menu **Storage** dengan akses publik (*Public bucket*).

> Semua tabel `mcd_*` otomatis mengaktifkan **Row Level Security (RLS)** sehingga data tidak dapat dibaca/diubah lewat `anon key` publik. Semua operasi melewati backend server menggunakan `SUPABASE_SERVICE_ROLE_KEY`.

## 2. Konfigurasi Environment Variables (Server / Hosting)
Tambahkan variabel berikut di pengaturan **Environment Variables / Secrets** server produksi (jangan pernah menaruh key privat di frontend / prefix `VITE_`):

| Variabel | Wajib? | Keterangan |
|---|---|---|
| `SUPABASE_URL` | Wajib | URL proyek Supabase (contoh: `https://xxxx.supabase.co`) |
| `SUPABASE_SERVICE_ROLE_KEY` | Wajib | Key *service_role* Supabase (hanya di backend server) |
| `SUPABASE_STORAGE_BUCKET` | Opsional | Default `mcd-media` |
| `REQUIRE_SUPABASE` | Direkomendasikan (`true` di produksi) | Memaksa mode strict Supabase: melarang fallback/tulis ke disk lokal & melempar error jika Supabase bermasalah |
| `SESSION_SECRET` | Sangat direkomendasikan di produksi | Minimal 32 karakter acak untuk tanda tangan sesi login agar user tidak ter-logout saat server restart |
| `R2_*` | Opsional | Jika diisi, media memakai **Cloudflare R2** (prioritas utama). Jika kosong, media otomatis memakai **Supabase Storage** |
| `FONNTE_TOKEN` | Opsional | Token API WhatsApp Fonnte |
| `WP_WEBHOOK_SECRET` | Opsional | Secret header `X-Webhook-Secret` untuk integrasi WordPress Queinvite |

## 3. Import Data Awal / Data Lokal ke Supabase
Pilih salah satu cara:

- **Lewat Dashboard Super Admin (Paling Praktis):**
  1. Sebelum memindahkan server, buka **Infrastruktur → Export Backup JSON** untuk menyimpan cadangan data (`mcd-backup-*.json`).
  2. Setelah env Supabase terpasang & server dijalankan ulang, buka **Infrastruktur → Import Backup JSON** (atau klik **Sinkronkan ke Supabase** jika data sudah ada).
  3. Semua 16 tabel relasional (`mcd_business_lines`, `mcd_products`, `mcd_sales_orders`, `mcd_sales_invoices`, dll.) serta pengaturan beranda dan counter otomatis terisi.

- **Lewat CLI (Terminal Server):**
  ```bash
  # Menggunakan data/mcd-store.json otomatis
  npx tsx scripts/import-to-supabase.ts

  # Atau tentukan file backup tertentu
  npx tsx scripts/import-to-supabase.ts ./mcd-backup-2026.json
  ```
  Skrip CLI juga otomatis mengunggah file dari folder `uploads/` lokal (jika ada) ke **Supabase Storage / Cloudflare R2** dan memperbarui URL gambar terkait.

## 4. Urutan Prioritas Penyimpanan Media
1. **Cloudflare R2** (jika `R2_ENDPOINT`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` terisi)
2. **Supabase Storage** (jika `SUPABASE_URL` & `SUPABASE_SERVICE_ROLE_KEY` terisi)
3. **Disk Lokal (`uploads/`)** — *hanya* dipakai saat pengembangan lokal tanpa cloud dan otomatis diblokir bila `REQUIRE_SUPABASE=true`.

## 5. Checklist Produksi
- [ ] `supabase/schema.sql` sudah dijalankan tanpa error.
- [ ] `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `REQUIRE_SUPABASE=true`, dan `SESSION_SECRET` sudah diisi di hosting.
- [ ] Data & media lokal sudah di-import ke Supabase.
- [ ] Panel **Infrastruktur** menampilkan status:
  - Database: **Tabel Relasional Supabase**
  - Media: **Supabase Storage** atau **Cloudflare R2**
- [ ] Coba login, buat 1 data uji, lalu restart server untuk memastikan data & sesi tetap bertahan.
