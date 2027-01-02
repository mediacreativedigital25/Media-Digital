/**
 * Cloudflare Worker entry point for the full Media Creative Digital Express API.
 * Uses Cloudflare's native `httpServerHandler` from `cloudflare:node` with `nodejs_compat`.
 *
 * Configure secrets in Cloudflare Dashboard (or `wrangler secret put`):
 * - SUPABASE_URL
 * - SUPABASE_SERVICE_ROLE_KEY
 * - SESSION_SECRET
 * - WP_WEBHOOK_SECRET (optional)
 * - FONNTE_TOKEN (optional, for live WhatsApp notifications & OTP)
 * - R2_ENDPOINT / R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY / R2_BUCKET / R2_PUBLIC_URL (optional)
 */
import { httpServerHandler } from 'cloudflare:node';
import { createApp } from './server.ts';

process.env.CLOUDFLARE_WORKER = 'true';
process.env.DISABLE_SHARP = 'true';

const VIRTUAL_PORT = 3000;
let appPromise: Promise<import('express').Express> | null = null;

let listenerReady = false;
async function ensureListener(): Promise<void> {
  if (listenerReady) return;
  if (!appPromise) {
    appPromise = createApp({ worker: true });
  }
  const app = await appPromise;
  app.listen(VIRTUAL_PORT);
  listenerReady = true;
}

const nodeHandler = httpServerHandler({ port: VIRTUAL_PORT });

export default {
  async fetch(
    request: Request,
    env: Record<string, string | undefined>,
    ctx: { waitUntil(promise: Promise<unknown>): void; passThroughOnException(): void },
  ): Promise<Response> {
    // Ensure Worker bindings/secrets are visible via process.env
    process.env.CLOUDFLARE_WORKER = 'true';
    process.env.DISABLE_SHARP = 'true';
    for (const [key, value] of Object.entries(env || {})) {
      if (typeof value === 'string') {
        process.env[key] = value;
      }
    }

    await ensureListener();
    return nodeHandler.fetch(request, env, ctx);
  },
};
