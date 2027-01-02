// No-op shim used only when bundling for Cloudflare Workers.
export async function createServer(): Promise<never> {
  throw new Error('Vite dev server tidak tersedia pada runtime Cloudflare Workers.');
}
