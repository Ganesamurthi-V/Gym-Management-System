/**
 * WhatsApp Webhook Idempotency
 * 
 * Prevents duplicate processing of webhook events.
 * Meta may retry webhooks if they don't receive a 200 response quickly.
 */

import { getRedisClient } from '@/lib/redis'

const IDEMPOTENCY_TTL_SECONDS = 86400 // 24 hours
const IDEMPOTENCY_KEY_PREFIX = 'whatsapp:idempotency:'

/**
 * Check and mark an event in a single atomic operation
 * 
 * @param eventId - Unique event identifier
 * @param eventType - Event type for namespacing
 * @returns true if event is new and was marked, false if already processed
 */
export async function checkAndMarkEvent(
  eventId: string,
  eventType: 'message' | 'status'
): Promise<boolean> {
  const redis = getRedisClient()
  
  if (!redis) {
    console.warn('Redis unavailable - idempotency check/mark skipped for event:', eventId)
    return true // Allow processing
  }

  try {
    const key = `${IDEMPOTENCY_KEY_PREFIX}${eventType}:${eventId}`
    
    // Use SET NX EX for atomic check-and-set
    const result = await redis.set(
      key,
      new Date().toISOString(),
      {
        nx: true, // Only set if key doesn't exist
        ex: IDEMPOTENCY_TTL_SECONDS,
      }
    )
    
    // Result will be 'OK' if set was successful (key didn't exist)
    // Result will be null if key already existed
    return result === 'OK'
  } catch (error) {
    console.error('Atomic idempotency check failed:', error)
    return true // Allow processing on error
  }
}
