// No-op shim for dotenv/config in Cloudflare Workers (secrets are injected via env/nodejs_compat_populate_process_env).
export function config() {
  return { parsed: {} };
}
export default { config };
