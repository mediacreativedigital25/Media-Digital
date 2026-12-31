/**
 * CLI Migrasi Data Lokal -> Supabase PostgreSQL (Relasional Penuh) + Cloud Storage
 *
 * Cara pakai:
 *   npx tsx scripts/import-to-supabase.ts
 *   npx tsx scripts/import-to-supabase.ts ./mcd-backup-2026.json
 *
 * Pastikan env sudah terpasang:
 *   SUPABASE_URL=...
 *   SUPABASE_SERVICE_ROLE_KEY=...
 *   (opsional) SUPABASE_STORAGE_BUCKET=mcd-media
 *   (opsional) R2_* jika menggunakan Cloudflare R2 untuk media
 */
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import {
  getSupabaseStorageBucket,
  isR2Configured,
  isSupabaseConfigured,
  UPLOADS_DIR,
  uploadRawBufferToCloud,
} from '../server/integrations.ts';
import {
  syncStateToSupabaseTables,
  type StoreState,
} from '../server/supabase-sync.ts';

async function main(): Promise<void> {
  if (!isSupabaseConfigured()) {
    console.error(
      'ERROR: SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY wajib diisi di environment / file .env.',
    );
    process.exit(1);
  }

  const argPath = process.argv[2];
  const sourceFile = argPath
    ? path.resolve(process.cwd(), argPath)
    : path.resolve(process.cwd(), 'data', 'mcd-store.json');

  if (!fs.existsSync(sourceFile)) {
    console.error(`ERROR: File sumber tidak ditemukan: ${sourceFile}`);
    console.error('Berikan path file backup JSON: npx tsx scripts/import-to-supabase.ts <file.json>');
    process.exit(1);
  }

  const rawText = fs.readFileSync(sourceFile, 'utf8');
  const parsed = JSON.parse(rawText) as { state?: StoreState } & Partial<StoreState>;
  const state = (parsed.state && typeof parsed.state === 'object'
    ? parsed.state
    : parsed) as StoreState;

  if (!state || !Array.isArray(state.users)) {
    console.error('ERROR: Format JSON backup tidak valid (properti state.users tidak ditemukan).');
    process.exit(1);
  }

  console.info(`Membaca data dari: ${sourceFile}`);
  console.info(
    `Ringkasan: ${state.businessLines?.length || 0} lini bisnis, ${state.products?.length || 0} produk, ${state.users?.length || 0} user, ${state.salesOrders?.length || 0} SO, ${state.salesInvoices?.length || 0} invoice, ${state.media?.length || 0} media.`,
  );

  // Migrasi file upload lokal (uploads/) ke R2 atau Supabase Storage
  const urlMap = new Map<string, string>();
  let migratedMedia = 0;
  for (const asset of state.media || []) {
    if (asset.storageProvider !== 'local') continue;
    const cleanName = path.basename(asset.fileName || '');
    const localPath = path.resolve(UPLOADS_DIR, cleanName);
    if (!localPath.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(localPath)) {
      continue;
    }
    const buffer = fs.readFileSync(localPath);
    const uploaded = await uploadRawBufferToCloud({
      buffer,
      objectKey: `${asset.scope}/${cleanName}`,
      fileName: cleanName,
      mimeType: asset.mimeType || 'application/octet-stream',
    });
    if (uploaded) {
      urlMap.set(asset.url, uploaded.url);
      asset.url = uploaded.url;
      asset.storageProvider = uploaded.storageProvider;
      migratedMedia += 1;
      console.info(`  [media] ${cleanName} -> ${uploaded.storageProvider}`);
    }
  }

  if (urlMap.size > 0) {
    const replaceUrl = (u?: string) => (u ? urlMap.get(u) ?? u : u);
    for (const p of state.products || []) {
      p.thumbnailUrl = replaceUrl(p.thumbnailUrl) ?? p.thumbnailUrl;
      if (Array.isArray(p.galleryUrls)) {
        p.galleryUrls = p.galleryUrls.map((g) => urlMap.get(g) ?? g);
      }
    }
    for (const bl of state.businessLines || []) bl.logoUrl = replaceUrl(bl.logoUrl);
    for (const acc of state.cashBankAccounts || []) acc.qrisImageUrl = replaceUrl(acc.qrisImageUrl);
    for (const ord of state.orders || []) {
      ord.paymentProofUrl = replaceUrl(ord.paymentProofUrl);
      ord.paymentQrisUrl = replaceUrl(ord.paymentQrisUrl);
    }
    for (const cost of state.costs || []) cost.proofUrl = replaceUrl(cost.proofUrl);
    for (const tx of state.expenseTransactions || []) {
      for (const item of tx.items || []) item.proofUrl = replaceUrl(item.proofUrl);
    }
    if (state.homepageMedia) {
      state.homepageMedia.heroImageUrl =
        replaceUrl(state.homepageMedia.heroImageUrl) ?? state.homepageMedia.heroImageUrl;
      state.homepageMedia.queinviteImageUrl =
        replaceUrl(state.homepageMedia.queinviteImageUrl) ?? state.homepageMedia.queinviteImageUrl;
      state.homepageMedia.guestlyImageUrl =
        replaceUrl(state.homepageMedia.guestlyImageUrl) ?? state.homepageMedia.guestlyImageUrl;
      state.homepageMedia.webappImageUrl =
        replaceUrl(state.homepageMedia.webappImageUrl) ?? state.homepageMedia.webappImageUrl;
    }
  }

  const supabase = createClient(
    process.env.SUPABASE_URL!.trim(),
    process.env.SUPABASE_SERVICE_ROLE_KEY!.trim(),
    { auth: { persistSession: false } },
  );

  const result = await syncStateToSupabaseTables(supabase, state, undefined, {
    force: true,
    alsoWriteSnapshot: true,
  });

  const mediaDest = isR2Configured()
    ? 'Cloudflare R2'
    : `Supabase Storage (bucket: ${getSupabaseStorageBucket()})`;
  console.info('');
  console.info('SELESAI! Migrasi ke Supabase berhasil.');
  console.info(`  Tabel disinkronkan : ${result.syncedTables.length} tabel (${result.totalRows} baris)`);
  console.info(`  Media dipindahkan  : ${migratedMedia} file -> ${mediaDest}`);
  console.info('');
  console.info('Langkah berikutnya: set REQUIRE_SUPABASE=true dan SESSION_SECRET di server produksi, lalu restart aplikasi.');
}

main().catch((err) => {
  console.error('MIGRASI GAGAL:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
