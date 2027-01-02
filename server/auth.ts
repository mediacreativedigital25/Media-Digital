import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { PublicUser, UserRole } from '../src/types/domain.ts';

let ephemeralSecretCache: string | null = null;

export function isSessionSecretConfigured(): boolean {
  const configured = process.env.SESSION_SECRET?.trim();
  return Boolean(configured && configured.length >= 16);
}

if (process.env.NODE_ENV === 'production' && !isSessionSecretConfigured()) {
  console.warn(
    '[auth] SESSION_SECRET belum diisi (minimal 16 karakter). Menggunakan secret sementara di memori; sesi login akan berakhir saat server restart.',
  );
}

function getSessionSecret(): string {
  const configured = process.env.SESSION_SECRET?.trim();
  if (configured && configured.length >= 16) return configured;
  if (!ephemeralSecretCache) {
    ephemeralSecretCache = crypto.randomBytes(32).toString('hex');
  }
  return ephemeralSecretCache;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

interface TokenPayload {
  sub: string;
  role: UserRole;
  iat?: number;
  exp: number;
  jti?: string;
}

// In-memory revocation stores (bounded by token expiration cleanup)
const revokedTokenIds = new Map<string, number>(); // tokenId -> exp
const userRevokedBefore = new Map<string, number>(); // userId -> timestamp ms

function pruneRevocations(now: number): void {
  for (const [jti, exp] of revokedTokenIds.entries()) {
    if (now > exp) {
      revokedTokenIds.delete(jti);
    }
  }
  if (userRevokedBefore.size > 5000) {
    const cutoff = now - 1000 * 60 * 60 * 24 * 8;
    for (const [userId, ts] of userRevokedBefore.entries()) {
      if (ts < cutoff) userRevokedBefore.delete(userId);
    }
  }
}

export function signSessionToken(
  user: PublicUser,
  options: { rememberMe?: boolean } = {},
): string {
  const now = Date.now();
  const rememberMe = options.rememberMe !== false;
  const ttlMs = rememberMe
    ? 1000 * 60 * 60 * 24 * 7 // 7 hari
    : 1000 * 60 * 60 * 12; // 12 jam untuk sesi sementara
  const payload: TokenPayload = {
    sub: user.id,
    role: user.role,
    iat: now,
    exp: now + ttlMs,
    jti: crypto.randomUUID(),
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${signature}`;
}

export function verifySessionToken(token: string): TokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, signature] = parts;
  if (!encoded || !signature) return null;
  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as TokenPayload;
    if (!parsed.sub || !parsed.role || typeof parsed.exp !== 'number') return null;
    const now = Date.now();
    if (now > parsed.exp) return null;
    if (parsed.jti && revokedTokenIds.has(parsed.jti)) return null;
    const revokedBefore = userRevokedBefore.get(parsed.sub);
    if (revokedBefore !== undefined && (parsed.iat ?? 0) < revokedBefore) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function revokeSessionToken(token: string): void {
  const payload = verifySessionToken(token);
  if (!payload || !payload.jti) return;
  pruneRevocations(Date.now());
  revokedTokenIds.set(payload.jti, payload.exp);
}

export function revokeAllUserSessions(userId: string): void {
  const now = Date.now();
  pruneRevocations(now);
  userRevokedBefore.set(userId, now);
}

// ── Rate Limiting (Login & Forgot Password) ─────────────────────────────────
interface RateLimitBucket {
  count: number;
  windowStart: number;
  blockedUntil: number;
}

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_LOCK_MS = 15 * 60 * 1000;
const LOGIN_MAX_PER_ACCOUNT = 5;
const LOGIN_MAX_PER_IP = 20;

const FORGOT_WINDOW_MS = 15 * 60 * 1000;
const FORGOT_MAX_PER_IP = 5;
const FORGOT_RESEND_COOLDOWN_MS = 60 * 1000;
const FORGOT_MAX_PER_EMAIL_HOUR = 5;
const HOUR_MS = 60 * 60 * 1000;

const loginAccountBuckets = new Map<string, RateLimitBucket>();
const loginIpBuckets = new Map<string, RateLimitBucket>();
const forgotIpBuckets = new Map<string, RateLimitBucket>();
const forgotEmailBuckets = new Map<string, RateLimitBucket & { lastSentAt: number }>();

function pruneBuckets<T extends RateLimitBucket>(map: Map<string, T>, maxAgeMs: number, now: number): void {
  if (map.size < 2000) return;
  for (const [key, bucket] of map.entries()) {
    if (now - bucket.windowStart > maxAgeMs && now > bucket.blockedUntil) {
      map.delete(key);
    }
  }
}

function getBucketRemainingSeconds(bucket: RateLimitBucket | undefined, now: number): number {
  if (!bucket || now >= bucket.blockedUntil) return 0;
  return Math.max(1, Math.ceil((bucket.blockedUntil - now) / 1000));
}

export function checkLoginRateLimit(ip: string, email: string): {
  allowed: boolean;
  retryAfterSeconds: number;
} {
  const now = Date.now();
  const accountKey = `${ip}|${email.trim().toLowerCase()}`;
  const ipRemaining = getBucketRemainingSeconds(loginIpBuckets.get(ip), now);
  if (ipRemaining > 0) {
    return { allowed: false, retryAfterSeconds: ipRemaining };
  }
  const acctRemaining = getBucketRemainingSeconds(loginAccountBuckets.get(accountKey), now);
  if (acctRemaining > 0) {
    return { allowed: false, retryAfterSeconds: acctRemaining };
  }
  return { allowed: true, retryAfterSeconds: 0 };
}

export function recordLoginFailure(ip: string, email: string): {
  locked: boolean;
  retryAfterSeconds: number;
  remainingAttempts: number;
} {
  const now = Date.now();
  pruneBuckets(loginAccountBuckets, LOGIN_WINDOW_MS + LOGIN_LOCK_MS, now);
  pruneBuckets(loginIpBuckets, LOGIN_WINDOW_MS + LOGIN_LOCK_MS, now);

  const accountKey = `${ip}|${email.trim().toLowerCase()}`;
  const acct = loginAccountBuckets.get(accountKey);
  const nextAcct: RateLimitBucket =
    !acct || now - acct.windowStart > LOGIN_WINDOW_MS
      ? { count: 1, windowStart: now, blockedUntil: 0 }
      : { ...acct, count: acct.count + 1 };
  if (nextAcct.count >= LOGIN_MAX_PER_ACCOUNT) {
    nextAcct.blockedUntil = now + LOGIN_LOCK_MS;
  }
  loginAccountBuckets.set(accountKey, nextAcct);

  const ipBucket = loginIpBuckets.get(ip);
  const nextIp: RateLimitBucket =
    !ipBucket || now - ipBucket.windowStart > LOGIN_WINDOW_MS
      ? { count: 1, windowStart: now, blockedUntil: 0 }
      : { ...ipBucket, count: ipBucket.count + 1 };
  if (nextIp.count >= LOGIN_MAX_PER_IP) {
    nextIp.blockedUntil = now + LOGIN_LOCK_MS;
  }
  loginIpBuckets.set(ip, nextIp);

  const retryAfterSeconds = Math.max(
    getBucketRemainingSeconds(nextAcct, now),
    getBucketRemainingSeconds(nextIp, now),
  );
  return {
    locked: retryAfterSeconds > 0,
    retryAfterSeconds,
    remainingAttempts: Math.max(0, LOGIN_MAX_PER_ACCOUNT - nextAcct.count),
  };
}

export function clearLoginFailures(ip: string, email: string): void {
  const accountKey = `${ip}|${email.trim().toLowerCase()}`;
  loginAccountBuckets.delete(accountKey);
}

export function consumeForgotPasswordRateLimit(ip: string, email: string): {
  ipAllowed: boolean;
  shouldDispatch: boolean;
  retryAfterSeconds: number;
} {
  const now = Date.now();
  pruneBuckets(forgotIpBuckets, FORGOT_WINDOW_MS, now);
  pruneBuckets(forgotEmailBuckets, HOUR_MS, now);

  const ipBucket = forgotIpBuckets.get(ip);
  const nextIp: RateLimitBucket =
    !ipBucket || now - ipBucket.windowStart > FORGOT_WINDOW_MS
      ? { count: 1, windowStart: now, blockedUntil: 0 }
      : { ...ipBucket, count: ipBucket.count + 1 };
  if (nextIp.count > FORGOT_MAX_PER_IP) {
    nextIp.blockedUntil = nextIp.windowStart + FORGOT_WINDOW_MS;
    forgotIpBuckets.set(ip, nextIp);
    return {
      ipAllowed: false,
      shouldDispatch: false,
      retryAfterSeconds: getBucketRemainingSeconds(nextIp, now),
    };
  }
  forgotIpBuckets.set(ip, nextIp);

  const emailKey = email.trim().toLowerCase();
  const emailBucket = forgotEmailBuckets.get(emailKey);
  if (emailBucket) {
    const withinHour = now - emailBucket.windowStart <= HOUR_MS;
    const cooldownLeft = Math.max(0, emailBucket.lastSentAt + FORGOT_RESEND_COOLDOWN_MS - now);
    if (cooldownLeft > 0) {
      return {
        ipAllowed: true,
        shouldDispatch: false,
        retryAfterSeconds: Math.ceil(cooldownLeft / 1000),
      };
    }
    if (withinHour && emailBucket.count >= FORGOT_MAX_PER_EMAIL_HOUR) {
      return {
        ipAllowed: true,
        shouldDispatch: false,
        retryAfterSeconds: Math.ceil((emailBucket.windowStart + HOUR_MS - now) / 1000),
      };
    }
    forgotEmailBuckets.set(emailKey, {
      count: withinHour ? emailBucket.count + 1 : 1,
      windowStart: withinHour ? emailBucket.windowStart : now,
      blockedUntil: 0,
      lastSentAt: now,
    });
    return { ipAllowed: true, shouldDispatch: true, retryAfterSeconds: 60 };
  }

  forgotEmailBuckets.set(emailKey, {
    count: 1,
    windowStart: now,
    blockedUntil: 0,
    lastSentAt: now,
  });
  return { ipAllowed: true, shouldDispatch: true, retryAfterSeconds: 60 };
}

// ── Password Reset OTP (CSPRNG + Hashed + TTL + Max Attempts) ───────────────
interface ResetOtpRecord {
  userId: string;
  otpHash: string;
  expiresAt: number;
  attempts: number;
}

const RESET_OTP_TTL_MS = 10 * 60 * 1000;
const RESET_OTP_MAX_ATTEMPTS = 5;
const passwordResetOtps = new Map<string, ResetOtpRecord>(); // normalized email -> record

function hashOtpCode(code: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const digest = crypto.createHash('sha256').update(`${salt}:${code}`).digest('hex');
  return `${salt}:${digest}`;
}

function verifyOtpCode(code: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.createHash('sha256').update(`${salt}:${code}`).digest();
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function createPasswordResetOtp(userId: string, email: string): string {
  const now = Date.now();
  for (const [key, rec] of passwordResetOtps.entries()) {
    if (now > rec.expiresAt) passwordResetOtps.delete(key);
  }
  const code = String(crypto.randomInt(100000, 1000000));
  const otpHash = hashOtpCode(code);
  passwordResetOtps.set(email.trim().toLowerCase(), {
    userId,
    otpHash,
    expiresAt: now + RESET_OTP_TTL_MS,
    attempts: 0,
  });
  return code;
}

export function verifyAndConsumePasswordResetOtp(
  email: string,
  code: string,
): { ok: true; userId: string } | { ok: false; error: string } {
  const key = email.trim().toLowerCase();
  const record = passwordResetOtps.get(key);
  const now = Date.now();

  if (!record || now > record.expiresAt) {
    passwordResetOtps.delete(key);
    return {
      ok: false,
      error: 'Kode verifikasi tidak ditemukan atau sudah kedaluwarsa. Silakan minta kode baru.',
    };
  }

  if (!verifyOtpCode(code.trim(), record.otpHash)) {
    record.attempts += 1;
    if (record.attempts >= RESET_OTP_MAX_ATTEMPTS) {
      passwordResetOtps.delete(key);
      return {
        ok: false,
        error: 'Terlalu banyak percobaan salah. Kode telah dibatalkan, silakan minta kode baru.',
      };
    }
    const left = RESET_OTP_MAX_ATTEMPTS - record.attempts;
    return {
      ok: false,
      error: `Kode verifikasi tidak sesuai. Sisa percobaan: ${left}.`,
    };
  }

  passwordResetOtps.delete(key);
  return { ok: true, userId: record.userId };
}

export function extractClientIp(req: Request): string {
  const raw = req.ip || req.socket.remoteAddress || 'unknown';
  return raw.replace(/^::ffff:/, '').trim() || 'unknown';
}

export interface AuthenticatedRequest extends Request {
  authUser?: PublicUser;
}

export function createAuthMiddleware(getUserById: (id: string) => Promise<PublicUser | null>) {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Sesi login diperlukan untuk mengakses halaman ini.' });
      return;
    }
    const token = authHeader.slice(7).trim();
    const payload = verifySessionToken(token);
    if (!payload) {
      res.status(401).json({ error: 'Sesi login tidak valid atau sudah berakhir.' });
      return;
    }
    const user = await getUserById(payload.sub);
    if (!user || !user.isActive) {
      res.status(401).json({ error: 'Akun pengguna tidak ditemukan atau dinonaktifkan.' });
      return;
    }
    req.authUser = user;
    next();
  };
}

export function requireRole(allowedRoles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Autentikasi diperlukan.' });
      return;
    }
    if (!allowedRoles.includes(req.authUser.role)) {
      res.status(403).json({ error: 'Anda tidak memiliki hak akses untuk tindakan ini.' });
      return;
    }
    next();
  };
}
