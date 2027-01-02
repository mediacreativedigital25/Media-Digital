/**
 * Lightweight Worker-compatible shim for `iconv-lite` (used by Express's `body-parser` / `raw-body`).
 * Avoids `iconv-lite@0.4.x`'s `browser: false` crash (`require('./streams') is not a function`)
 * under Cloudflare Wrangler's esbuild bundler while supporting standard encodings cleanly.
 */

const ENCODING_ALIASES: Record<string, string> = {
  utf8: 'utf-8',
  'utf-8': 'utf-8',
  ascii: 'ascii',
  'us-ascii': 'ascii',
  latin1: 'latin1',
  'iso-8859-1': 'latin1',
  'iso88591': 'latin1',
  binary: 'latin1',
  utf16le: 'utf-16le',
  'utf-16le': 'utf-16le',
  ucs2: 'utf-16le',
  'ucs-2': 'utf-16le',
  'windows-1252': 'windows-1252',
  cp1252: 'windows-1252',
};

function normalizeEncoding(encoding?: string): string {
  const key = String(encoding || 'utf-8').trim().toLowerCase();
  return ENCODING_ALIASES[key] || key;
}

function getTextDecoder(encoding?: string): TextDecoder | null {
  const normalized = normalizeEncoding(encoding);
  try {
    return new TextDecoder(normalized === 'ascii' ? 'utf-8' : normalized);
  } catch {
    return null;
  }
}

export function encodingExists(encoding?: string): boolean {
  const normalized = normalizeEncoding(encoding);
  if (normalized === 'utf-8' || normalized === 'ascii' || normalized === 'latin1' || normalized === 'utf-16le') {
    return true;
  }
  return getTextDecoder(normalized) !== null;
}

export function decode(buf: Uint8Array | Buffer | string, encoding?: string): string {
  if (typeof buf === 'string') return buf;
  const normalized = normalizeEncoding(encoding);
  if (normalized === 'latin1') {
    return Buffer.from(buf).toString('latin1');
  }
  if (normalized === 'ascii') {
    return Buffer.from(buf).toString('ascii');
  }
  if (normalized === 'utf-16le') {
    return Buffer.from(buf).toString('utf16le');
  }
  const decoder = getTextDecoder(normalized) || new TextDecoder('utf-8');
  return decoder.decode(buf);
}

export function encode(str: string, encoding?: string): Buffer {
  const normalized = normalizeEncoding(encoding);
  if (normalized === 'latin1') return Buffer.from(String(str ?? ''), 'latin1');
  if (normalized === 'ascii') return Buffer.from(String(str ?? ''), 'ascii');
  if (normalized === 'utf-16le') return Buffer.from(String(str ?? ''), 'utf16le');
  return Buffer.from(String(str ?? ''), 'utf8');
}

export function getDecoder(encoding?: string) {
  const normalized = normalizeEncoding(encoding);
  const decoder =
    normalized === 'latin1' || normalized === 'ascii' || normalized === 'utf-16le'
      ? null
      : getTextDecoder(normalized) || new TextDecoder('utf-8');

  return {
    write(buf: Uint8Array | Buffer): string {
      if (!buf || buf.length === 0) return '';
      if (decoder) return decoder.decode(buf, { stream: true });
      if (normalized === 'latin1') return Buffer.from(buf).toString('latin1');
      if (normalized === 'ascii') return Buffer.from(buf).toString('ascii');
      return Buffer.from(buf).toString('utf16le');
    },
    end(): string {
      return decoder ? decoder.decode() : '';
    },
  };
}

export function getEncoder(encoding?: string) {
  return {
    write(str: string): Buffer {
      return encode(str, encoding);
    },
    end(): Buffer {
      return Buffer.alloc(0);
    },
  };
}

const iconvShim = {
  encodingExists,
  decode,
  encode,
  getDecoder,
  getEncoder,
};

export default iconvShim;
