import { createHmac, timingSafeEqual } from 'node:crypto';

const COOKIE_NAME = 'solar_auth';
const TOKEN_VERSION = 'v1';
const MAX_AGE_SECONDS = 7776000; // 90 Tage
const SHA256_HEX_RE = /^[0-9a-f]{64}$/i;
const DIGITS_RE = /^\d+$/;

function getPassword() {
  return (process.env.APP_PASSWORD || '').trim();
}

function getSecret() {
  return (process.env.SESSION_SECRET || process.env.APP_PASSWORD || '').trim();
}

function safeEqualString(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') {
    return false;
  }
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return timingSafeEqual(bufA, bufB);
}

function signPayload(payload, secret) {
  return createHmac('sha256', secret).update(payload).digest('hex');
}

function parseCookie(headerValue, name) {
  if (typeof headerValue !== 'string' || headerValue.length === 0) {
    return null;
  }
  const parts = headerValue.split(';');
  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) {
      continue;
    }
    const key = part.slice(0, eqIdx).trim();
    if (key !== name) {
      continue;
    }
    const rawValue = part.slice(eqIdx + 1).trim();
    try {
      return decodeURIComponent(rawValue);
    } catch {
      return rawValue;
    }
  }
  return null;
}

function isSecureRequest(request) {
  if (process.env.VERCEL === '1') {
    return true;
  }
  if (request && typeof request.url === 'string' && request.url.startsWith('https:')) {
    return true;
  }
  const forwardedProto = request?.headers?.get?.('x-forwarded-proto');
  if (typeof forwardedProto === 'string') {
    const firstProto = forwardedProto.split(',')[0].trim().toLowerCase();
    if (firstProto === 'https') {
      return true;
    }
  }
  return false;
}

function buildCookieHeader(value, maxAgeSeconds, request) {
  const attributes = [
    `${COOKIE_NAME}=${value}`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (isSecureRequest(request)) {
    attributes.push('Secure');
  }
  return attributes.join('; ');
}

export function isAuthRequired() {
  return Boolean(getPassword());
}

export function verifyPassword(input) {
  const expected = getPassword();
  if (!expected || typeof input !== 'string') {
    return false;
  }
  return safeEqualString(input, expected);
}

export function isAuthenticated(request) {
  if (!isAuthRequired()) {
    return true;
  }
  const secret = getSecret();
  if (!secret) {
    return false;
  }
  const cookieHeader = request?.headers?.get?.('cookie') || '';
  const token = parseCookie(cookieHeader, COOKIE_NAME);
  if (!token) {
    return false;
  }
  const parts = token.split('.');
  if (parts.length !== 3) {
    return false;
  }
  const [version, expiresStr, signature] = parts;
  if (version !== TOKEN_VERSION || !DIGITS_RE.test(expiresStr) || !SHA256_HEX_RE.test(signature)) {
    return false;
  }
  const expiresMs = Number(expiresStr);
  if (!Number.isFinite(expiresMs) || expiresMs <= Date.now()) {
    return false;
  }
  const expectedSignature = signPayload(`${TOKEN_VERSION}.${expiresStr}`, secret);
  return safeEqualString(signature.toLowerCase(), expectedSignature);
}

export function createSessionCookie(request) {
  const secret = getSecret();
  if (!secret) {
    throw new Error('Kein Session-Secret konfiguriert.');
  }
  const expiresMs = Date.now() + MAX_AGE_SECONDS * 1000;
  const payload = `${TOKEN_VERSION}.${expiresMs}`;
  const signature = signPayload(payload, secret);
  const token = `${payload}.${signature}`;
  return buildCookieHeader(token, MAX_AGE_SECONDS, request);
}

export function clearSessionCookie(request) {
  return buildCookieHeader('', 0, request);
}
