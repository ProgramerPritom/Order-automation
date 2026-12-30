import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { verifyAccessToken } from '@/lib/auth';
import { ensureContentPostsTable, normalizeMediaType, normalizePostType } from '@/lib/content-store';

export const dynamic = 'force-dynamic';

async function getAuthTenant(req: NextRequest) {
  const authHeader = req.headers.get('authorization');
  const token =
    authHeader?.startsWith('Bearer ') && authHeader.split(' ')[1] !== 'null'
      ? authHeader.split(' ')[1]
      : req.cookies.get('accessToken')?.value || req.cookies.get('token')?.value;

  if (!token) return null;
  return verifyAccessToken(token);
}

/**
 * GET /api/content
 * Returns studio/AI/ad posts from content_posts plus synced live posts from facebook_posts
 */
export async function GET(req: NextRequest) {
  try {
    const auth = await getAuthTenant(req);
    if (!auth) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    await ensureContentPostsTable();

    const { searchParams } = new URL(req.url);
    const filter = (searchParams.get('filter') || 'all').toLowerCase();
    const rawSearch = (searchParams.get('q') || '').trim().toLowerCase();
    const normalizedSearch = rawSearch.replace(/^#+/, '');
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
    const limit = Math.min(48, Math.max(6, parseInt(searchParams.get('limit') || '12', 10) || 12));

    const [studioRes, fbRes, chRes] = await Promise.all([
      query(
        `SELECT cp.id, cp.title, cp.content, cp.media_url, cp.media_type, cp.post_type,
                cp.status, cp.source, cp.fb_post_id, cp.permalink_url, cp.last_error,
                cp.product_id, cp.published_at, cp.created_at, cp.updated_at,
                p.title AS product_title
         FROM content_posts cp
         LEFT JOIN products p ON cp.product_id = p.id
         WHERE cp.tenant_id = $1
         ORDER BY cp.updated_at DESC, cp.created_at DESC
         LIMIT 1000;`,
        [auth.tenantId]
      ),
      query(
        `SELECT fp.id, fp.post_id AS fb_post_id, fp.message AS content, fp.media_url,
                fp.permalink_url, fp.comment_count, fp.created_time AS created_at, fp.updated_at
         FROM facebook_posts fp
         WHERE fp.tenant_id = $1
         ORDER BY fp.updated_at DESC, fp.created_time DESC
         LIMIT 1000;`,
        [auth.tenantId]
      ),
      query(
        `SELECT id, channel_name, channel_identifier,
                (access_token IS NOT NULL AND access_token != '' AND access_token != 'mock_token') AS has_token
         FROM channels
         WHERE tenant_id = $1 AND platform = 'facebook'
         ORDER BY updated_at DESC
         LIMIT 1;`,
        [auth.tenantId]
      ),
    ]);

    const studioItems = studioRes.rows.map((row: any) => ({
      id: row.id,
      origin: 'studio' as const,
      title: row.title || null,
      content: row.content || '',
      media_url: row.media_url || null,
      media_type: row.media_type || normalizeMediaType(row.media_url),
      post_type: row.post_type || 'regular',
      status: row.status || 'draft',
      source: row.source || 'studio',
      fb_post_id: row.fb_post_id || null,
      permalink_url: row.permalink_url || null,
      last_error: row.last_error || null,
      product_id: row.product_id || null,
      product_title: row.product_title || null,
      comment_count: 0,
      published_at: row.published_at || null,
      created_at: row.created_at,
      updated_at: row.updated_at,
    }));

    const existingFbIds = new Set(
      studioItems.map((i: any) => i.fb_post_id).filter(Boolean)
    );

    const fbItems = fbRes.rows
      .filter((row: any) => !existingFbIds.has(row.fb_post_id))
      .map((row: any) => ({
        id: row.id,
        origin: 'facebook_posts' as const,
        title: null,
        content: row.content || '',
        media_url: row.media_url || null,
        media_type: normalizeMediaType(row.media_url),
        post_type: 'regular' as const,
        status: 'published' as const,
        source: 'facebook_sync' as const,
        fb_post_id: row.fb_post_id || null,
        permalink_url: row.permalink_url || null,
        last_error: null,
        product_id: null,
        product_title: null,
        comment_count: Number(row.comment_count || 0),
        published_at: row.created_at,
        created_at: row.created_at,
        updated_at: row.updated_at || row.created_at,
      }));

    const allItems = [...studioItems, ...fbItems].sort(
      (a, b) => new Date(b.updated_at || b.created_at).getTime() - new Date(a.updated_at || a.created_at).getTime()
    );

    const byTab = allItems.filter((item) => {
      if (filter === 'draft') return item.status === 'draft' || item.status === 'failed';
      if (filter === 'published') return item.status === 'published';
      if (filter === 'ad') return item.post_type === 'ad';
      if (filter === 'facebook') return item.source === 'facebook_sync';
      return true;
    });

    // Search across title, full description/caption, hashtags/tags, and linked product title
    const matched = normalizedSearch
      ? byTab.filter((item) => {
          const tags = (item.content.match(/#[^\s#]+/g) || []).join(' ').toLowerCase();
          const haystack = `${item.title || ''} ${item.content || ''} ${tags} ${item.product_title || ''}`.toLowerCase();
          return haystack.includes(rawSearch) || haystack.includes(normalizedSearch);
        })
      : byTab;

    const totalItems = matched.length;
    const totalPages = Math.max(1, Math.ceil(totalItems / limit));
    const safePage = Math.min(page, totalPages);
    const startIdx = (safePage - 1) * limit;
    const paginatedItems = matched.slice(startIdx, startIdx + limit);

    const stats = {
      total: allItems.length,
      draft: allItems.filter((i) => i.status === 'draft' || i.status === 'failed').length,
      published: allItems.filter((i) => i.status === 'published').length,
      ad: allItems.filter((i) => i.post_type === 'ad').length,
      facebook: allItems.filter((i) => i.source === 'facebook_sync').length,
    };

    return NextResponse.json({
      items: paginatedItems,
      stats,
      pagination: {
        page: safePage,
        limit,
        totalItems,
        totalPages,
        hasMore: safePage < totalPages,
      },
      facebookChannel: chRes.rows[0] || null,
    });
  } catch (error: any) {
    console.error('GET /api/content error:', error);
    return NextResponse.json(
      { error: error.message || 'কন্টেন্ট লোড করতে সমস্যা হয়েছে।' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/content - Create a new draft or ad post
 */
export async function POST(req: NextRequest) {
  try {
    const auth = await getAuthTenant(req);
    if (!auth) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    await ensureContentPostsTable();

    const body = await req.json();
    const content = (body.content || '').toString().trim();
    if (!content) {
      return NextResponse.json(
        { error: 'পোস্টের ক্যাপশন বা কন্টেন্ট লিখুন।' },
        { status: 400 }
      );
    }

    const title = body.title ? body.title.toString().trim().slice(0, 255) : null;
    const mediaUrl = body.mediaUrl ? body.mediaUrl.toString().trim() : null;
    const mediaType = normalizeMediaType(mediaUrl, body.mediaType);
    const postType = normalizePostType(body.postType);
    const source = body.source === 'ai' ? 'ai' : 'studio';
    const productId = body.productId || null;

    const insertRes = await query(
      `INSERT INTO content_posts (
        tenant_id, product_id, title, content, media_url, media_type, post_type, status, source
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'draft', $8)
      RETURNING *;`,
      [auth.tenantId, productId, title, content, mediaUrl, mediaType, postType, source]
    );

    return NextResponse.json({
      success: true,
      item: insertRes.rows[0],
    });
  } catch (error: any) {
    console.error('POST /api/content error:', error);
    return NextResponse.json(
      { error: error.message || 'পোস্ট সংরক্ষণ করতে সমস্যা হয়েছে।' },
      { status: 500 }
    );
  }
}

/**
 * PATCH /api/content - Update an existing studio/draft/ad post
 */
export async function PATCH(req: NextRequest) {
  try {
    const auth = await getAuthTenant(req);
    if (!auth) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    await ensureContentPostsTable();

    const body = await req.json();
    const { id } = body;
    const content = (body.content || '').toString().trim();

    if (!id) {
      return NextResponse.json({ error: 'Post ID is required' }, { status: 400 });
    }
    if (!content) {
      return NextResponse.json({ error: 'পোস্টের ক্যাপশন বা কন্টেন্ট লিখুন।' }, { status: 400 });
    }

    const title = body.title ? body.title.toString().trim().slice(0, 255) : null;
    const mediaUrl = body.mediaUrl ? body.mediaUrl.toString().trim() : null;
    const mediaType = normalizeMediaType(mediaUrl, body.mediaType);
    const postType = normalizePostType(body.postType);
    const productId = body.productId || null;

    const updateRes = await query(
      `UPDATE content_posts
       SET title = $1,
           content = $2,
           media_url = $3,
           media_type = $4,
           post_type = $5,
           product_id = $6,
           updated_at = NOW()
       WHERE id = $7 AND tenant_id = $8
       RETURNING *;`,
      [title, content, mediaUrl, mediaType, postType, productId, id, auth.tenantId]
    );

    if (updateRes.rows.length === 0) {
      return NextResponse.json({ error: 'কন্টেন্টটি খুঁজে পাওয়া যায়নি।' }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      item: updateRes.rows[0],
    });
  } catch (error: any) {
    console.error('PATCH /api/content error:', error);
    return NextResponse.json(
      { error: error.message || 'কন্টেন্ট আপডেট করতে সমস্যা হয়েছে।' },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/content?id=... - Delete a studio post belonging to the tenant
 */
export async function DELETE(req: NextRequest) {
  try {
    const auth = await getAuthTenant(req);
    if (!auth) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    await ensureContentPostsTable();

    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');
    if (!id) {
      return NextResponse.json({ error: 'Post ID is required' }, { status: 400 });
    }

    const delRes = await query(
      `DELETE FROM content_posts WHERE id = $1 AND tenant_id = $2 RETURNING id;`,
      [id, auth.tenantId]
    );

    if (delRes.rows.length === 0) {
      return NextResponse.json({ error: 'কন্টেন্টটি খুঁজে পাওয়া যায়নি বা মুছে ফেলা সম্ভব নয়।' }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      deletedId: delRes.rows[0].id,
    });
  } catch (error: any) {
    console.error('DELETE /api/content error:', error);
    return NextResponse.json(
      { error: error.message || 'কন্টেন্ট মুছে ফেলতে সমস্যা হয়েছে।' },
      { status: 500 }
    );
  }
}
