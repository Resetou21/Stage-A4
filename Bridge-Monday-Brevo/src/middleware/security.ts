import crypto from 'crypto';
import { NextFunction, Request, Response } from 'express';
import { getOptionalSecret } from '../config/secrets';
import { logger } from '../utils/logger';

export interface RequestWithRawBody extends Request {
  rawBody?: Buffer;
  mondayAuth?: {
    method: 'jwt_verified' | 'jwt_structural_origin' | 'api_secret' | 'origin_transition';
    userId?: string;
    accountId?: string;
  };
}

/**
 * Liste blanche stricte des origines Groupe Facility (Hub Global PROD/TEST + 6 Hubs métiers + Bridge + compte Monday).
 * Empêche toute app Monday tierce (d'un autre compte) d'appeler ce backend via navigateur.
 */
const FACILITY_EXACT_ORIGINS = new Set<string>([
  'https://v298446e1525d36d3d322f957b4290909.cdn2.monday.app', // Hub Global PROD (20500380)
  'https://vbbad862eb2c1d8d8a932f2b363c3673c.cdn2.monday.app', // Hub Global TEST (20993868)
  'https://v4f02898b5089caaa1aab8b5114da62ee.cdn2.monday.app', // Hub Responsables de Secteur (19760498)
  'https://vb0e51dbd8fbf57664b5ec275468cb683.cdn2.monday.app', // ERP Parc Matériel (20004306)
  'https://v22ee6623695ca4f24afdcef705ad37ad.cdn2.monday.app', // Hub Christine (20267872)
  'https://v35f08750a3aaae38eb0904b41deaf718.cdn2.monday.app', // Hub Léa (20377620)
  'https://veb2db5fe34ecc3e1c1519f91c8d97c5a.cdn2.monday.app', // Hub Vincent (20428306)
  'https://v601f152e4b1e5df6456f985d655ecf0f.cdn2.monday.app', // Hub Fiona QHSE (21006513)
  'https://d9981-service-29717078-ec134457.eu.monday.app',     // Bridge lui-même (pages QR publiques)
  'https://groupefacility.monday.com',
]);

function getExtraAllowedOrigins(): Set<string> {
  const raw = getOptionalSecret('EXTRA_ALLOWED_ORIGINS') || '';
  const out = new Set<string>();
  for (const part of raw.split(',')) {
    const clean = part.trim().replace(/\/+$/, '').toLowerCase();
    if (clean) out.add(clean);
  }
  return out;
}

export function isAllowedFacilityOrigin(origin?: string): boolean {
  if (!origin) return false;
  const clean = origin.trim().replace(/\/+$/, '').toLowerCase();
  if (FACILITY_EXACT_ORIGINS.has(clean)) return true;
  if (getExtraAllowedOrigins().has(clean)) return true;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(clean)) return true;
  return false;
}

function safeCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function decodeBase64UrlJson(segment: string): Record<string, any> | null {
  try {
    const b64 = segment.replace(/-/g, '+').replace(/_/g, '/');
    const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
    const json = Buffer.from(b64 + pad, 'base64').toString('utf8');
    const parsed = JSON.parse(json);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

interface JwtCheckResult {
  valid: boolean;
  cryptographicallyVerified: boolean;
  reason?: string;
  userId?: string;
  accountId?: string;
}

/**
 * Vérifie un JWT sessionToken émis par monday.get('sessionToken').
 * Supporte plusieurs secrets séparés par virgules (ex: Hub Global PROD + Hub Global TEST + Bridge).
 */
function verifyMondaySessionJwt(token: string): JwtCheckResult {
  const parts = token.split('.');
  if (parts.length !== 3) return { valid: false, cryptographicallyVerified: false, reason: 'malformed_jwt' };
  const [headerSeg, payloadSeg, sigSeg] = parts;
  const header = decodeBase64UrlJson(headerSeg);
  const payload = decodeBase64UrlJson(payloadSeg);
  if (!header || !payload) {
    return { valid: false, cryptographicallyVerified: false, reason: 'invalid_jwt_json' };
  }

  // Vérification expiration (tolérance horloge 60s)
  if (typeof payload.exp === 'number') {
    const nowSec = Math.floor(Date.now() / 1000);
    if (payload.exp + 60 < nowSec) {
      return { valid: false, cryptographicallyVerified: false, reason: 'jwt_expired' };
    }
  }

  const dat = payload.dat && typeof payload.dat === 'object' ? payload.dat : payload;
  const userId = dat.user_id !== undefined ? String(dat.user_id) : undefined;
  const accountId = dat.account_id !== undefined ? String(dat.account_id) : undefined;

  const rawSecrets = getOptionalSecret('MONDAY_SIGNING_SECRET') || '';
  const secrets = rawSecrets
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (secrets.length > 0) {
    if (String(header.alg || '').toUpperCase() !== 'HS256') {
      return { valid: false, cryptographicallyVerified: false, reason: 'unsupported_alg' };
    }
    const signingInput = `${headerSeg}.${payloadSeg}`;
    for (const secret of secrets) {
      const expected = crypto
        .createHmac('sha256', secret)
        .update(signingInput)
        .digest('base64')
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/g, '');
      if (safeCompare(sigSeg, expected)) {
        return { valid: true, cryptographicallyVerified: true, userId, accountId };
      }
    }
    return { valid: false, cryptographicallyVerified: false, reason: 'invalid_jwt_signature' };
  }

  // Si MONDAY_SIGNING_SECRET n'est pas encore renseigné dans Monday Code Secrets :
  // contrôle structurel du token Monday (contient bien account_id / user_id) + exige Origin Groupe Facility côté appelant.
  if (userId || accountId) {
    return { valid: true, cryptographicallyVerified: false, userId, accountId };
  }
  return { valid: false, cryptographicallyVerified: false, reason: 'missing_monday_claims' };
}

function extractBearerToken(req: Request): string {
  const auth = String(req.headers.authorization || '').trim();
  if (/^Bearer\s+/i.test(auth)) return auth.replace(/^Bearer\s+/i, '').trim();
  const xApiKey = String(req.headers['x-bridge-secret'] || '').trim();
  if (xApiKey) return xApiKey;
  return '';
}

function matchesSharedAdminSecret(token: string, allowLegacyWhatsAppVerify = false): boolean {
  if (!token) return false;
  const bridgeApiSecret = getOptionalSecret('BRIDGE_API_SECRET');
  const brevoWebhookSecret = getOptionalSecret('BREVO_WEBHOOK_SECRET');
  const hasDedicatedBridgeSecret = Boolean(bridgeApiSecret && bridgeApiSecret.length >= 8);

  // Dès que BRIDGE_API_SECRET est configuré, WHATSAPP_VERIFY_TOKEN n'est plus accepté comme Bearer admin :
  // il reste dédié exclusivement au handshake GET /whatsapp-webhook de Meta.
  const candidates = [
    bridgeApiSecret,
    brevoWebhookSecret,
    ...(allowLegacyWhatsAppVerify && !hasDedicatedBridgeSecret
      ? [getOptionalSecret('WHATSAPP_VERIFY_TOKEN')]
      : []),
  ].filter((v): v is string => Boolean(v && v.length >= 8));

  return candidates.some((secret) => safeCompare(token, secret));
}

/**
 * En-têtes HTTP de sécurité (équivalent léger de helmet, zéro dépendance externe).
 */
export function securityHeadersMiddleware(req: Request, res: Response, next: NextFunction) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-XSS-Protection', '0');
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), payment=()');

  // Les pages QR mobiles (/sanitaire, /trousse) peuvent être ouvertes sur téléphone ; on empêche tout clickjacking tiers
  const isHtmlQrPage =
    req.path === '/sanitaire' ||
    req.path.startsWith('/sanitaire/') ||
    req.path === '/trousse' ||
    req.path.startsWith('/trousse/');
  res.setHeader('X-Frame-Options', isHtmlQrPage ? 'SAMEORIGIN' : 'DENY');
  return next();
}

/**
 * Middleware CORS strict réservé aux origines Groupe Facility.
 */
export function facilityCorsMiddleware(req: Request, res: Response, next: NextFunction) {
  const origin = req.headers.origin;
  if (isAllowedFacilityOrigin(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin!);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Bridge-Secret');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition, X-Pdf-Filename');
  }
  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  return next();
}

/**
 * Limiteur de débit par IP (fenêtre glissante en mémoire, zéro dépendance externe).
 */
export function createRateLimiter(options: {
  name: string;
  windowMs: number;
  maxRequests: number;
}) {
  const buckets = new Map<string, { count: number; resetAt: number }>();

  // Nettoyage périodique anti-fuite mémoire
  setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of buckets.entries()) {
      if (entry.resetAt <= now) buckets.delete(key);
    }
  }, Math.max(60_000, options.windowMs)).unref();

  return (req: Request, res: Response, next: NextFunction) => {
    if (req.method === 'OPTIONS') return next();
    const xff = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    const ip = xff || req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const existing = buckets.get(ip);

    if (!existing || existing.resetAt <= now) {
      buckets.set(ip, { count: 1, resetAt: now + options.windowMs });
      return next();
    }

    existing.count += 1;
    if (existing.count > options.maxRequests) {
      const retrySec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retrySec));
      logger.warn('Rate-limit atteint', {
        limiter: options.name,
        path: req.path,
        method: req.method,
        count: existing.count,
      });
      return res.status(429).json({
        ok: false,
        error: 'Trop de requêtes. Veuillez patienter quelques instants avant de réessayer.',
      });
    }

    return next();
  };
}

/**
 * Authentification pour les routes internes appelées par le Hub Global (Brevo, Prospection, Admin Sanitaire, Chantiers, Indicateurs).
 *
 * - Bloque immédiatement les appels directs hors-navigateur (curl/scripts externes) sans jeton valide (`401`).
 * - Vérifie cryptographiquement le `sessionToken` JWT Monday dès que `MONDAY_SIGNING_SECRET` est configuré.
 * - Maintient 100 % de compatibilité avec Hub Global PROD pendant la transition (via liste blanche stricte d'Origin Groupe Facility)
 *   jusqu'à l'activation optionnelle de `BRIDGE_STRICT_JWT=true`.
 */
export function requireMondayAppAuth(req: RequestWithRawBody, res: Response, next: NextFunction) {
  if (req.method === 'OPTIONS') return next();

  const token = extractBearerToken(req);
  const origin = req.headers.origin;
  const originAllowed = isAllowedFacilityOrigin(origin);
  const strictJwtMode = (getOptionalSecret('BRIDGE_STRICT_JWT') || '').toLowerCase() === 'true';

  // 1. Secret d'administration / cron partagé (ex: automatisations autorisées)
  if (token && matchesSharedAdminSecret(token, false)) {
    req.mondayAuth = { method: 'api_secret' };
    return next();
  }

  // 2. JWT sessionToken Monday envoyé par le Hub
  if (token) {
    const jwtCheck = verifyMondaySessionJwt(token);
    if (jwtCheck.valid && jwtCheck.cryptographicallyVerified) {
      req.mondayAuth = {
        method: 'jwt_verified',
        userId: jwtCheck.userId,
        accountId: jwtCheck.accountId,
      };
      return next();
    }
    if (jwtCheck.valid && !jwtCheck.cryptographicallyVerified && originAllowed && !strictJwtMode) {
      req.mondayAuth = {
        method: 'jwt_structural_origin',
        userId: jwtCheck.userId,
        accountId: jwtCheck.accountId,
      };
      return next();
    }
    // Si un token a été envoyé mais est invalide/expiré -> refus explicite (sauf si origin PROD légitime hors mode strict)
    logger.warn('Requête rejetée : jeton Authorization invalide', {
      path: req.path,
      reason: jwtCheck.reason || 'invalid_token',
      hasAllowedOrigin: originAllowed,
    });
    return res.status(401).json({ ok: false, error: 'Unauthorized: invalid session token' });
  }

  // 3. Mode transition zéro-casse pour Hub Global PROD (avant son prochain déploiement) :
  // uniquement si Origin appartient à la liste blanche stricte Groupe Facility et hors mode strict.
  if (!strictJwtMode && originAllowed) {
    req.mondayAuth = { method: 'origin_transition' };
    return next();
  }

  logger.warn('Accès non authentifié bloqué sur route interne', {
    path: req.path,
    method: req.method,
    hasOrigin: Boolean(origin),
  });
  return res.status(401).json({
    ok: false,
    error: 'Unauthorized: Monday session token or authorized Bridge secret required',
  });
}

/**
 * Protection stricte pour les routes très sensibles (envoi WhatsApp payant, diagnostic payloads bruts).
 * Exige TOUJOURS un jeton (secret partagé ou JWT Monday valide), jamais d'accès anonyme.
 */
export function requireStrictAdminAuth(req: RequestWithRawBody, res: Response, next: NextFunction) {
  if (req.method === 'OPTIONS') return next();
  const token = extractBearerToken(req);
  const originAllowed = isAllowedFacilityOrigin(req.headers.origin);

  if (token && matchesSharedAdminSecret(token, true)) {
    req.mondayAuth = { method: 'api_secret' };
    return next();
  }

  if (token) {
    const jwtCheck = verifyMondaySessionJwt(token);
    if (jwtCheck.valid && (jwtCheck.cryptographicallyVerified || originAllowed)) {
      req.mondayAuth = {
        method: jwtCheck.cryptographicallyVerified ? 'jwt_verified' : 'jwt_structural_origin',
        userId: jwtCheck.userId,
        accountId: jwtCheck.accountId,
      };
      return next();
    }
  }

  logger.warn('Accès refusé sur route sensible WhatsApp', {
    path: req.path,
    method: req.method,
  });
  return res.status(401).json({
    ok: false,
    error: 'Unauthorized: valid Bearer token required for this sensitive endpoint',
  });
}

/**
 * Vérifie la signature cryptographique HMAC-SHA256 `X-Hub-Signature-256` envoyée par Meta sur POST /whatsapp-webhook.
 * S'active automatiquement dès que `WHATSAPP_APP_SECRET` est configuré dans les secrets Monday Code.
 */
export function verifyMetaWebhookSignature(req: RequestWithRawBody, res: Response, next: NextFunction) {
  const appSecret = getOptionalSecret('WHATSAPP_APP_SECRET');
  if (!appSecret) {
    // Non bloquant tant que WHATSAPP_APP_SECRET n'a pas encore été ajouté dans Monday Code Secrets
    return next();
  }

  const signatureHeader = String(req.headers['x-hub-signature-256'] || '').trim();
  if (!signatureHeader.startsWith('sha256=') || !req.rawBody) {
    logger.warn('Webhook WhatsApp rejeté : en-tête X-Hub-Signature-256 absent ou invalide');
    return res.status(403).json({ ok: false, error: 'Missing or invalid Meta webhook signature' });
  }

  const providedHex = signatureHeader.slice('sha256='.length);
  const expectedHex = crypto.createHmac('sha256', appSecret).update(req.rawBody).digest('hex');

  if (!safeCompare(providedHex, expectedHex)) {
    logger.warn('Webhook WhatsApp rejeté : signature HMAC Meta invalide');
    return res.status(403).json({ ok: false, error: 'Invalid Meta webhook signature' });
  }

  return next();
}
