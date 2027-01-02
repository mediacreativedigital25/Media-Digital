// No-op shim used only when bundling for Cloudflare Workers where native sharp binaries are unsupported.
function sharpUnavailable(): never {
  throw new Error('sharp tidak tersedia pada runtime Cloudflare Workers.');
}

export default sharpUnavailable;
