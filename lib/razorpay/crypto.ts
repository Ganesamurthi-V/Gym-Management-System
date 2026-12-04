import 'server-only'
import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

/**
 * OAuth tokens at rest: AES-256-GCM, a fresh 12-byte IV per value, and the gym id as additional
 * authenticated data. The AAD binds a ciphertext to its gym: a token row copied onto another gym (a
 * bad UPDATE, a restore mistake) fails to decrypt instead of letting one gym charge through another
 * gym's Razorpay account.
 *
 * Format: "v1.<iv b64url>.<tag b64url>.<ciphertext b64url>".
 */
const VERSION = 'v1'

export function encryptToken(plaintext: string, gymId: string, key: Buffer): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  cipher.setAAD(Buffer.from(gymId, 'utf8'))
  const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return [VERSION, iv.toString('base64url'), tag.toString('base64url'), ct.toString('base64url')].join('.')
}

/** Throws on any tampering, a wrong key or a different gym id. */
export function decryptToken(payload: string, gymId: string, key: Buffer): string {
  const parts = payload.split('.')
  if (parts.length !== 4 || parts[0] !== VERSION) throw new Error('Unsupported token format')
  const iv = Buffer.from(parts[1], 'base64url')
  const tag = Buffer.from(parts[2], 'base64url')
  const ct = Buffer.from(parts[3], 'base64url')
  if (iv.length !== 12 || tag.length !== 16) throw new Error('Unsupported token format')
  const decipher = createDecipheriv('aes-256-gcm', key, iv)
  decipher.setAAD(Buffer.from(gymId, 'utf8'))
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8')
}

/**
 * X-Razorpay-Signature is the hex HMAC-SHA256 of the RAW request body with the webhook secret.
 * Compared in constant time; a missing or malformed header is simply false.
 */
export function verifyWebhookSignature(rawBody: string, signature: string | null, secret: string): boolean {
  if (!signature || !secret || !/^[0-9a-f]{64}$/i.test(signature)) return false
  const expected = createHmac('sha256', secret).update(rawBody, 'utf8').digest()
  const given = Buffer.from(signature, 'hex')
  return given.length === expected.length && timingSafeEqual(given, expected)
}

/** Random URL-safe value for the OAuth state. */
export function randomState(): string {
  return randomBytes(32).toString('base64url')
}
