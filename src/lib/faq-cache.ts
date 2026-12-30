import { saasRedis } from './redis';
import crypto from 'crypto';

/**
 * Normalize Bangla / English text for cache matching
 */
export function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[?,.!@#$%^&*()_+=\-[\]{};':"\\|<>~/`]/g, '')
    .trim()
    .replace(/\s+/g, ' ');
}

/**
 * Check if customer query exists in tenant-specific FAQ Cache (Upstash Redis).
 * Strictly no hardcoded default answers so AI always uses real tenant DB policies & catalog.
 */
export async function checkFaqCache(tenantId: string, rawText: string): Promise<string | null> {
  const normalized = normalizeText(rawText);
  if (!normalized || !tenantId) return null;

  const hash = crypto.createHash('md5').update(normalized).digest('hex');
  const cacheKey = `faq:${tenantId}:${hash}`;

  try {
    const cached = await saasRedis.get<string>(cacheKey);
    return cached;
  } catch (err) {
    return null;
  }
}

/**
 * Set tenant specific FAQ in cache
 */
export async function setFaqCache(tenantId: string, rawText: string, answer: string): Promise<void> {
  const normalized = normalizeText(rawText);
  const hash = crypto.createHash('md5').update(normalized).digest('hex');
  const cacheKey = `faq:${tenantId}:${hash}`;

  try {
    await saasRedis.set(cacheKey, answer, { ex: 3600 }); // 1 hour TTL
  } catch (err) {
    console.error('Failed to set FAQ cache:', err);
  }
}
