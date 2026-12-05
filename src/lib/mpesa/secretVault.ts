/**
 * Server-side authenticated envelope encryption vault for per-organization
 * M-Pesa Daraja credentials.
 *
 * Security model:
 * - Primary KEK/DEK comes from Cloud Secret Manager / App Hosting `secret:` via
 *   `process.env.MPESA_VAULT_MASTER_KEY` (and optional comma-separated
 *   `process.env.MPESA_VAULT_PREVIOUS_KEYS` for zero-downtime key rotation).
 * - If `MPESA_VAULT_MASTER_KEY` has not been provisioned yet in an environment
 *   that already has `FIREBASE_PRIVATE_KEY`, an isolated 256-bit key is derived
 *   via HKDF-SHA256 with domain separation (`cycleflow-mpesa-vault-v1`) so
 *   credentials are NEVER stored in plaintext in Firestore.
 * - Every field is encrypted with AES-256-GCM, a fresh 96-bit random IV, and
 *   Additional Authenticated Data (`mpesa:${businessId}:${fieldName}`), binding
 *   each ciphertext to its owning organization and field to prevent cross-tenant
 *   ciphertext substitution.
 */

import crypto from 'node:crypto';

const ENVELOPE_PREFIX = 'v1';
const HKDF_INFO = Buffer.from('cycleflow-mpesa-vault-v1', 'utf8');
const HKDF_SALT = Buffer.from('cycleflow-secret-vault-salt-2026', 'utf8');
const CALLBACK_HASH_DOMAIN = 'cycleflow-mpesa-callback-v1:';

export type TenantSecretFieldName =
  | 'consumerKey'
  | 'consumerSecret'
  | 'passkey'
  | 'callbackToken';

interface VaultKeyEntry {
  kid: string;
  key: Buffer;
}

export interface VaultRuntimeStatus {
  mode: 'dedicated_master_key' | 'derived_server_key' | 'unconfigured';
  activeKid: string | null;
  rotationKeysCount: number;
}

function normalizeSecretMaterialToAesKey(raw: string): Buffer {
  const trimmed = raw.trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, 'hex');
  }
  if (/^[A-Za-z0-9+/=]{43,44}$/.test(trimmed)) {
    const decoded = Buffer.from(trimmed, 'base64');
    if (decoded.length === 32) {
      return decoded;
    }
  }
  const derived = crypto.hkdfSync(
    'sha256',
    Buffer.from(trimmed, 'utf8'),
    HKDF_SALT,
    HKDF_INFO,
    32
  );
  return Buffer.from(derived);
}

function computeKid(key: Buffer): string {
  return crypto.createHash('sha256').update(key).digest('hex').slice(0, 8);
}

function loadVaultKeys(): {
  mode: VaultRuntimeStatus['mode'];
  keys: VaultKeyEntry[];
} {
  const keys: VaultKeyEntry[] = [];
  const seenKids = new Set<string>();
  let mode: VaultRuntimeStatus['mode'] = 'unconfigured';

  const primaryRaw = process.env.MPESA_VAULT_MASTER_KEY?.trim();
  if (primaryRaw) {
    mode = 'dedicated_master_key';
    const key = normalizeSecretMaterialToAesKey(primaryRaw);
    const kid = computeKid(key);
    seenKids.add(kid);
    keys.push({ kid, key });
  }

  const prevRaw = process.env.MPESA_VAULT_PREVIOUS_KEYS?.trim();
  if (prevRaw) {
    for (const candidate of prevRaw.split(',')) {
      const part = candidate.trim();
      if (!part) continue;
      const key = normalizeSecretMaterialToAesKey(part);
      const kid = computeKid(key);
      if (!seenKids.has(kid)) {
        seenKids.add(kid);
        keys.push({ kid, key });
      }
    }
  }

  // Fallback derivation when Cloud Secret Manager MPESA_VAULT_MASTER_KEY is not
  // yet configured — ensures zero plaintext storage while keeping rotation possible
  // when MPESA_VAULT_MASTER_KEY is later added alongside keeping FIREBASE_PRIVATE_KEY.
  const fbKeyRaw = process.env.FIREBASE_PRIVATE_KEY?.trim();
  if (fbKeyRaw) {
    const derived = Buffer.from(
      crypto.hkdfSync(
        'sha256',
        Buffer.from(fbKeyRaw.replace(/\\n/g, '\n'), 'utf8'),
        HKDF_SALT,
        HKDF_INFO,
        32
      )
    );
    const kid = computeKid(derived);
    if (!seenKids.has(kid)) {
      seenKids.add(kid);
      keys.push({ kid, key: derived });
    }
    if (mode === 'unconfigured') {
      mode = 'derived_server_key';
    }
  }

  return { mode, keys };
}

export function getVaultRuntimeStatus(): VaultRuntimeStatus {
  const { mode, keys } = loadVaultKeys();
  return {
    mode,
    activeKid: keys[0]?.kid ?? null,
    rotationKeysCount: Math.max(0, keys.length - 1),
  };
}

export function isEncryptedVaultValue(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith(`${ENVELOPE_PREFIX}:`);
}

function buildAad(businessId: string, fieldName: TenantSecretFieldName): Buffer {
  return Buffer.from(`mpesa:${businessId}:${fieldName}`, 'utf8');
}

export function encryptTenantMpesaField(
  businessId: string,
  fieldName: TenantSecretFieldName,
  plaintext: string
): string {
  const clean = plaintext.trim();
  if (!clean) {
    throw new Error(`Cannot encrypt empty M-Pesa field: ${fieldName}`);
  }
  const { keys } = loadVaultKeys();
  const primary = keys[0];
  if (!primary) {
    throw new Error(
      'M-Pesa secret vault master key is not configured (set MPESA_VAULT_MASTER_KEY).'
    );
  }

  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', primary.key, iv);
  cipher.setAAD(buildAad(businessId, fieldName));
  const encrypted = Buffer.concat([
    cipher.update(clean, 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();

  return [
    ENVELOPE_PREFIX,
    primary.kid,
    iv.toString('base64url'),
    tag.toString('base64url'),
    encrypted.toString('base64url'),
  ].join(':');
}

export function decryptTenantMpesaField(
  businessId: string,
  fieldName: TenantSecretFieldName,
  storedValue: unknown
): string {
  if (typeof storedValue !== 'string') return '';
  const trimmed = storedValue.trim();
  if (!trimmed) return '';

  // Legacy plaintext compatibility for rows not yet re-encrypted on write.
  if (!isEncryptedVaultValue(trimmed)) {
    return trimmed;
  }

  const parts = trimmed.split(':');
  if (parts.length !== 5 || parts[0] !== ENVELOPE_PREFIX) {
    throw new Error(`Invalid encrypted envelope format for ${fieldName}`);
  }
  const [, kid, ivB64, tagB64, cipherB64] = parts;
  const iv = Buffer.from(ivB64, 'base64url');
  const tag = Buffer.from(tagB64, 'base64url');
  const ciphertext = Buffer.from(cipherB64, 'base64url');

  const { keys } = loadVaultKeys();
  if (keys.length === 0) {
    throw new Error(
      'M-Pesa secret vault master key is unavailable to decrypt credentials.'
    );
  }

  // Try matching kid first, then fall back to remaining keys in case kid changed.
  const orderedKeys = [
    ...keys.filter((k) => k.kid === kid),
    ...keys.filter((k) => k.kid !== kid),
  ];

  const aad = buildAad(businessId, fieldName);
  for (const entry of orderedKeys) {
    try {
      const decipher = crypto.createDecipheriv('aes-256-gcm', entry.key, iv);
      decipher.setAAD(aad);
      decipher.setAuthTag(tag);
      const decrypted = Buffer.concat([
        decipher.update(ciphertext),
        decipher.final(),
      ]);
      return decrypted.toString('utf8').trim();
    } catch {
      // Try next key in rotation ring
    }
  }

  throw new Error(
    `Unable to decrypt M-Pesa ${fieldName} for organization ${businessId}.`
  );
}

/**
 * Deterministic cryptographic digest of an isolated webhook callback token so
 * incoming webhook tokens can be indexed/audited without storing plaintext.
 */
export function hashCallbackToken(token: string): string {
  return crypto
    .createHash('sha256')
    .update(`${CALLBACK_HASH_DOMAIN}${token.trim()}`, 'utf8')
    .digest('hex');
}

/**
 * Constant-time token comparison to avoid timing side channels on webhook auth.
 */
export function safeTokenEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a.trim(), 'utf8');
  const bufB = Buffer.from(b.trim(), 'utf8');
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}
