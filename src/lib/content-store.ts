import { query } from './db';

let tableInitialized = false;

/**
 * Ensures the content_posts table exists for storing studio drafts, AI-generated copy,
 * ad posts, and published/re-posted Facebook content per tenant.
 */
export async function ensureContentPostsTable(): Promise<void> {
  if (tableInitialized) return;

  await query(`
    CREATE TABLE IF NOT EXISTS content_posts (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id UUID NOT NULL,
      channel_id UUID,
      product_id UUID,
      title VARCHAR(255),
      content TEXT NOT NULL,
      media_url TEXT,
      media_type VARCHAR(20) NOT NULL DEFAULT 'text',
      post_type VARCHAR(20) NOT NULL DEFAULT 'regular',
      status VARCHAR(20) NOT NULL DEFAULT 'draft',
      source VARCHAR(20) NOT NULL DEFAULT 'studio',
      fb_post_id VARCHAR(255),
      permalink_url TEXT,
      last_error TEXT,
      published_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await query(`
    CREATE INDEX IF NOT EXISTS idx_content_posts_tenant_created
    ON content_posts (tenant_id, created_at DESC);
  `);

  tableInitialized = true;
}

export function normalizeMediaType(mediaUrl?: string | null, requested?: string | null): 'text' | 'image' | 'video' {
  const cleanUrl = (mediaUrl || '').trim();
  if (!cleanUrl) return 'text';
  if (requested === 'video') return 'video';
  if (requested === 'image') return 'image';
  if (/\.(mp4|mov|webm|mkv)(\?|$)/i.test(cleanUrl)) return 'video';
  return 'image';
}

export function normalizePostType(postType?: string | null): 'regular' | 'ad' {
  return postType === 'ad' ? 'ad' : 'regular';
}
