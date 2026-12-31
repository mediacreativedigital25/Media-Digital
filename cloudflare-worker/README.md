# Panduan Deploy: Cloudflare Pages + Worker + Supabase

Folder ini berisi **Cloudflare Worker** mandiri (tanpa library tambahan) untuk menerima:
- `POST /api/webhooks/wordpress/queinvite` — otomatis membuat **Sales Order Pending** saat Partner mem-publish undangan di WordPress.
- `POST /api/webhooks/wordpress/users` — sinkronisasi satuan/batch user WordPress ber-role **`author`** menjadi **`Partner`** (tanpa password, anti-dobel email).
- `GET /health` — cek status konfigurasi Worker (tidak menampilkan isi secret).

---

## 1. Pastikan Tabel Supabase Sudah Siap
Di **Supabase SQL Editor**, jalankan query ini (jika belum pernah dibuat):

```sql
create table if not exists mcd_state_snapshot (
  id text primary key,
  payload jsonb not null,
  updated_at timestamptz not null default now()
);
```

> Catatan: jalankan aplikasi utama minimal sekali dengan `SUPABASE_URL` dan `SUPABASE_SERVICE_ROLE_KEY` aktif agar baris awal `id = 'primary'` terisi.

---

## 2. Deploy Cloudflare Worker

### Opsi A — Via CLI (`wrangler`)
Jalankan di dalam folder `cloudflare-worker`:

```bash
npm i -g wrangler
wrangler login
wrangler deploy
```

Lalu pasang **3 secret wajib** (nilai tidak disimpan di file mana pun):

```bash
wrangler secret put WP_WEBHOOK_SECRET
wrangler secret put SUPABASE_URL
wrangler secret put SUPABASE_SERVICE_ROLE_KEY
```

### Opsi B — Via Cloudflare Dashboard
1. Buka **Cloudflare Dashboard → Workers & Pages → Create → Create Worker**.
2. Beri nama misalnya `queinvite-wp-webhook-worker`, lalu klik **Deploy**.
3. Klik **Edit code**, ganti isinya dengan kode dari `cloudflare-worker/src/index.ts`, lalu klik **Deploy**.
4. Masuk ke tab **Settings → Variables and Secrets**, tambahkan 3 variabel bertipe **Secret**:
   - `WP_WEBHOOK_SECRET` *(nilai yang sama dengan di plugin Code Snippets WordPress)*
   - `SUPABASE_URL` *(contoh: `https://xxxx.supabase.co`)*
   - `SUPABASE_SERVICE_ROLE_KEY` *(Service Role Key dari Supabase Project Settings → API)*

Setelah selesai, Anda akan mendapat URL Worker seperti:
`https://queinvite-wp-webhook-worker.<subdomain>.workers.dev`
*(atau bisa dihubungkan ke Custom Domain seperti `https://api.domainanda.com`).*

---

## 3. Deploy Frontend di Cloudflare Pages
1. Di **Cloudflare Dashboard → Workers & Pages → Create → Pages**, hubungkan repositori project ini.
2. Atur konfigurasi build:
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
3. **Jangan** menaruh `WP_WEBHOOK_SECRET` atau `SUPABASE_SERVICE_ROLE_KEY` di Cloudflare Pages dengan awalan `VITE_`.

---

## 4. Arahkan WordPress (Code Snippets) ke Domain Worker
Pada snippet PHP di plugin **Code Snippets** WordPress:
1. Ganti `ISI_DENGAN_WP_WEBHOOK_SECRET` dengan nilai `WP_WEBHOOK_SECRET` yang Anda pasang di Worker.
2. Ganti **2 URL endpoint** ke domain Worker Anda:
   - Post Undangan: `https://<domain-worker-anda>/api/webhooks/wordpress/queinvite`
   - Sinkronisasi User: `https://<domain-worker-anda>/api/webhooks/wordpress/users`
3. Pastikan tipe snippet **PHP** dan lokasi **Run snippet everywhere**.
4. Untuk tarik semua `Author` lama sekali jalan, buka **Users → Sync Partner Queinvite** di wp-admin lalu klik **Kirim Semua Author ke Sistem**.

---

## 5. Cek Cepat & Troubleshooting
- Cek kesehatan Worker: buka `https://<domain-worker-anda>/health` — pastikan ketiga field di `configured` bernilai `true`.
- **HTTP `503`**: salah satu secret (`WP_WEBHOOK_SECRET`, `SUPABASE_URL`, atau `SUPABASE_SERVICE_ROLE_KEY`) belum dipasang di Worker.
- **HTTP `401`**: nilai `X-Webhook-Secret` di WordPress tidak sama persis dengan `WP_WEBHOOK_SECRET` di Worker.
- **HTTP `422`**: Partner belum terdaftar di sistem (jalankan menu **Sync Partner Queinvite** di WordPress atau pastikan email sama), atau produk **Queinvite Partner Service** belum ada di katalog.
- **HTTP `409`**: dua request masuk bersamaan tepat di milidetik yang sama — WordPress/klien cukup kirim ulang request tersebut.
