import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

let cachedProjectId = null;
let cachedKeys = null;
let cachedKeysExpiresAt = 0;

function getFirebaseProjectId() {
  if (cachedProjectId) return cachedProjectId;
  if (process.env.FIREBASE_PROJECT_ID?.trim()) {
    cachedProjectId = process.env.FIREBASE_PROJECT_ID.trim();
    return cachedProjectId;
  }
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      if (typeof parsed?.projectId === 'string' && parsed.projectId.trim()) {
        cachedProjectId = parsed.projectId.trim();
        return cachedProjectId;
      }
    }
  } catch {
    // Fallback below
  }
  return '';
}

function decodeBase64Url(segment) {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  return Buffer.from(normalized + '='.repeat(padLen), 'base64');
}

async function getGoogleSecureTokenKeys(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && cachedKeys && now < cachedKeysExpiresAt) {
    return cachedKeys;
  }

  const response = await fetch(JWKS_URL, {
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) {
    throw new Error(`Unable to fetch Google Auth public keys (HTTP ${response.status}).`);
  }

  const data = await response.json();
  const keysList = Array.isArray(data?.keys) ? data.keys : [];
  const nextMap = new Map();
  for (const jwk of keysList) {
    if (jwk?.kid && jwk?.kty) {
      nextMap.set(
        jwk.kid,
        crypto.createPublicKey({
          key: jwk,
          format: 'jwk',
        })
      );
    }
  }

  let ttlMs = 30 * 60 * 1000;
  const cacheControl = response.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  if (maxAgeMatch) {
    ttlMs = Math.max(60, Math.min(3600, Number(maxAgeMatch[1]) || 1800)) * 1000;
  }

  cachedKeys = nextMap;
  cachedKeysExpiresAt = now + ttlMs;
  return cachedKeys;
}

export async function verifyFirebaseIdToken(token) {
  if (typeof token !== 'string' || !token.trim()) {
    throw new Error('Missing Firebase authentication token.');
  }

  const parts = token.trim().split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed Firebase authentication token.');
  }

  const [headerSeg, payloadSeg, sigSeg] = parts;
  let header;
  let payload;
  try {
    header = JSON.parse(decodeBase64Url(headerSeg).toString('utf8'));
    payload = JSON.parse(decodeBase64Url(payloadSeg).toString('utf8'));
  } catch {
    throw new Error('Invalid authentication token encoding.');
  }

  if (header?.alg !== 'RS256' || typeof header?.kid !== 'string') {
    throw new Error('Unsupported authentication token algorithm.');
  }

  const projectId = getFirebaseProjectId();
  if (!projectId) {
    throw new Error('Firebase project configuration missing on server.');
  }

  let keysMap = await getGoogleSecureTokenKeys(false);
  let publicKey = keysMap.get(header.kid);
  if (!publicKey) {
    keysMap = await getGoogleSecureTokenKeys(true);
    publicKey = keysMap.get(header.kid);
  }
  if (!publicKey) {
    throw new Error('Unknown authentication signing key.');
  }

  const signedContent = Buffer.from(`${headerSeg}.${payloadSeg}`, 'utf8');
  const signature = decodeBase64Url(sigSeg);
  const validSig = crypto.verify('RSA-SHA256', signedContent, publicKey, signature);
  if (!validSig) {
    throw new Error('Authentication signature check failed.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Session token has expired. Please refresh or sign in again.');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new Error('Authentication token issued-at claim is invalid.');
  }
  if (payload.aud !== projectId) {
    throw new Error('Authentication token audience mismatch.');
  }
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error('Authentication token issuer mismatch.');
  }
  if (typeof payload.sub !== 'string' || !payload.sub.trim() || payload.sub.length > 128) {
    throw new Error('Authentication token subject is invalid.');
  }

  return {
    uid: payload.sub.trim(),
    email: typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '',
    emailVerified: Boolean(payload.email_verified),
    name: typeof payload.name === 'string' ? payload.name.trim().slice(0, 120) : '',
  };
}

export function extractBearerToken(req) {
  const authHeader = req.header('authorization') || '';
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    return authHeader.slice(7).trim();
  }
  return '';
}

export async function requireFirebaseAuth(req, res, next) {
  try {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({
        error: 'Sign in with your verified Google account to access or modify personal alert schedules.',
      });
      return;
    }

    const verified = await verifyFirebaseIdToken(token);
    if (!verified.emailVerified) {
      res.status(403).json({
        error: 'A verified Google email account is required for this action.',
      });
      return;
    }

    req.authUser = verified;
    next();
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Unauthorized request.';
    res.status(401).json({ error: msg });
  }
}

export async function requireCronOrFirebaseAuth(req, res, next) {
  const expectedSecret = process.env.RADAR_CRON_SECRET?.trim();
  const providedSecret = req.header('x-radar-cron-secret') ?? '';

  if (expectedSecret && providedSecret) {
    const a = Buffer.from(expectedSecret);
    const b = Buffer.from(providedSecret);
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      next();
      return;
    }
    res.status(401).json({ error: 'Unauthorized worker trigger.' });
    return;
  }

  const token = extractBearerToken(req);
  if (token) {
    try {
      const verified = await verifyFirebaseIdToken(token);
      if (verified.emailVerified) {
        req.authUser = verified;
        next();
        return;
      }
    } catch {
      // Fall through to 401
    }
  }

  res.status(401).json({
    error: 'Unauthorized worker trigger. Provide a valid x-radar-cron-secret header or verified user session.',
  });
}
