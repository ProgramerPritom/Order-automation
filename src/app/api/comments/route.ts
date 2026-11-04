import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { verifyAccessToken } from '@/lib/auth';
import { sendPrivateReplyToComment, syncAndProcessUnrepliedFacebookComments } from '@/lib/ai-comment-engine';

export const dynamic = 'force-dynamic';

async function getAuthTenant(req: NextRequest) {
  const authHeader = req.headers.get('authorization');
  const token =
    (authHeader?.startsWith('Bearer ') && authHeader.split(' ')[1] !== 'null')
      ? authHeader.split(' ')[1]
      : req.cookies.get('accessToken')?.value || req.cookies.get('token')?.value;

  if (!token) return null;
  return verifyAccessToken(token);
}

import { parsePaginationParams, decodeCursor, encodeCursor } from '@/lib/pagination';

/**
 * GET /api/comments - List Facebook posts and comments with cursor-based pagination
 */
export async function GET(req: NextRequest) {
  try {
    const auth = await getAuthTenant(req);
    if (!auth) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Trigger auto-healer: detects and processes any unreplied Facebook comments
    syncAndProcessUnrepliedFacebookComments(auth.tenantId).catch((err) =>
      console.warn('Background comment sync warning:', err.message)
    );

    const { searchParams } = new URL(req.url);
    const postId = searchParams.get('postId');
    const platform = searchParams.get('platform');
    const { cursor, limit } = parsePaginationParams(req.url, 15, 50);
    const decodedCursor = decodeCursor(cursor);

    // 1. Total posts count (excluding stories / captionless posts)
    let countSql = `SELECT count(*) FROM facebook_posts p LEFT JOIN channels c ON p.channel_id = c.id WHERE p.tenant_id = $1 AND p.message IS NOT NULL AND trim(p.message) != '' AND (p.permalink_url IS NULL OR p.permalink_url NOT LIKE '%substory_index%')`;
    const countParams: any[] = [auth.tenantId];
    if (postId) {
      countParams.push(postId);
      countSql += ` AND p.post_id = $${countParams.length}`;
    }
    if (platform && platform !== 'all') {
      countParams.push(platform);
      countSql += ` AND COALESCE(c.platform, 'facebook') = $${countParams.length}`;
    }
    const countRes = await query(countSql, countParams);
    const totalPostsCount = parseInt(countRes.rows[0].count, 10);

    // 2. Paginated posts query
    let postsSql = `
      SELECT p.id, p.post_id, p.message, p.media_url, p.permalink_url, p.comment_count, 
             p.created_time, p.updated_at, COALESCE(p.is_ad_campaign, FALSE) as is_ad_campaign,
             c.channel_name, COALESCE(c.platform, 'facebook') as platform,
             CASE 
               WHEN pr.id IS NOT NULL THEN json_build_object(
                 'id', pr.id,
                 'title', pr.title,
                 'price', pr.price,
                 'stock', pr.stock,
                 'image_url', pr.image_url,
                 'sku', pr.sku
               )
               ELSE NULL 
             END as linked_product,
             COALESCE(
               json_agg(
                 json_build_object(
                   'id', cm.id,
                   'comment_id', cm.comment_id,
                   'customer_name', cm.customer_name,
                   'customer_id', cm.customer_id,
                   'comment_text', cm.comment_text,
                   'ai_reply_text', cm.ai_reply_text,
                   'ai_replied', cm.ai_replied,
                   'private_reply_sent', cm.private_reply_sent,
                   'created_at', cm.created_at
                 ) ORDER BY cm.created_at DESC
               ) FILTER (WHERE cm.id IS NOT NULL), '[]'
             ) as comments
      FROM facebook_posts p
      LEFT JOIN channels c ON p.channel_id = c.id
      LEFT JOIN facebook_comments cm ON p.post_id = cm.post_id
      LEFT JOIN post_product_mappings ppm ON p.post_id = ppm.post_id AND p.tenant_id = ppm.tenant_id
      LEFT JOIN products pr ON ppm.product_id = pr.id
      WHERE p.tenant_id = $1 AND p.message IS NOT NULL AND trim(p.message) != '' AND (p.permalink_url IS NULL OR p.permalink_url NOT LIKE '%substory_index%')
    `;
    const params: any[] = [auth.tenantId];

    if (postId) {
      params.push(postId);
      postsSql += ` AND p.post_id = $${params.length}`;
    }

    if (platform && platform !== 'all') {
      params.push(platform);
      postsSql += ` AND COALESCE(c.platform, 'facebook') = $${params.length}`;
    }

    if (decodedCursor) {
      params.push(decodedCursor.createdAt, decodedCursor.id);
      postsSql += ` AND (p.created_time, p.id) < ($${params.length - 1}, $${params.length})`;
    }

    postsSql += ` GROUP BY p.id, p.is_ad_campaign, c.channel_name, c.platform, pr.id, pr.title, pr.price, pr.stock, pr.image_url, pr.sku ORDER BY p.created_time DESC, p.id DESC LIMIT $${params.length + 1};`;
    params.push(limit + 1);

    const res = await query(postsSql, params);
    const rows = res.rows;
    const hasMore = rows.length > limit;
    const rawPosts = hasMore ? rows.slice(0, limit) : rows;

    // Sanitize permalink_url to ensure full absolute Facebook URL
    const posts = rawPosts.map((p: any) => {
      let link = p.permalink_url || '';
      if (link && link.startsWith('/')) {
        link = `https://www.facebook.com${link}`;
      } else if (!link) {
        link = `https://www.facebook.com/${p.post_id}`;
      }
      return { ...p, permalink_url: link };
    });

    let nextCursor: string | null = null;
    if (hasMore && posts.length > 0) {
      const last = posts[posts.length - 1];
      nextCursor = encodeCursor({
        id: last.id,
        createdAt: new Date(last.created_time).toISOString(),
      });
    }

    // Calculate aggregated metrics
    const statsRes = await query(
      `SELECT 
         count(*) as total_comments,
         count(*) FILTER (WHERE ai_replied = TRUE) as ai_replied_count,
         count(*) FILTER (WHERE private_reply_sent = TRUE) as private_replied_count
       FROM facebook_comments 
       WHERE tenant_id = $1;`,
      [auth.tenantId]
    );
    const stats = statsRes.rows[0];

    return NextResponse.json({
      posts,
      pagination: {
        nextCursor,
        hasMore,
        limit,
        totalCount: totalPostsCount,
      },
      metrics: {
        totalPosts: totalPostsCount,
        totalComments: parseInt(stats.total_comments || '0', 10),
        aiRepliedCount: parseInt(stats.ai_replied_count || '0', 10),
        privateRepliedCount: parseInt(stats.private_replied_count || '0', 10),
      },
    });
  } catch (error: any) {
    console.error('Fetch comments error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

/**
 * POST /api/comments - Send 1-Click Private Message to Commenter
 */
export async function POST(req: NextRequest) {
  try {
    const auth = await getAuthTenant(req);
    if (!auth) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const { action, commentId, messageText } = body;

    if (action === 'private_reply') {
      if (!commentId || !messageText?.trim()) {
        return NextResponse.json(
          { error: 'commentId and messageText are required' },
          { status: 400 }
        );
      }

      // Look up channel access token
      const commentRes = await query(
        `SELECT fc.comment_id, fc.channel_id, fc.private_reply_sent, c.access_token
         FROM facebook_comments fc
         JOIN channels c ON fc.channel_id = c.id
         WHERE fc.comment_id = $1 AND fc.tenant_id = $2
         LIMIT 1;`,
        [commentId, auth.tenantId]
      );

      if (commentRes.rows.length === 0) {
        return NextResponse.json({ error: 'Comment not found' }, { status: 404 });
      }

      if (commentRes.rows[0].private_reply_sent) {
        return NextResponse.json(
          { error: 'মেটার পলিসি অনুযায়ী এই কমেন্টের বিপরীতে ইতিমধ্যে ইনবক্সে ১টি প্রাইভেট বার্তা পাঠানো হয়েছে।' },
          { status: 400 }
        );
      }

      const accessToken = commentRes.rows[0].access_token || process.env.META_PAGE_ACCESS_TOKEN || '';

      const result = await sendPrivateReplyToComment({
        commentId,
        messageText,
        accessToken,
        tenantId: auth.tenantId,
      });

      if (!result.success) {
        return NextResponse.json(
          { error: 'Failed to send private reply', details: result.error },
          { status: 500 }
        );
      }

      return NextResponse.json({
        success: true,
        message: 'Private message sent successfully to commenter',
      });
    }

    if (action === 'map_product') {
      const { postId, productId } = body;
      if (!postId) {
        return NextResponse.json({ error: 'postId is required' }, { status: 400 });
      }

      if (!productId) {
        // Unlink post from product
        await query(
          `DELETE FROM post_product_mappings WHERE tenant_id = $1 AND post_id = $2;`,
          [auth.tenantId, postId]
        );
        return NextResponse.json({
          success: true,
          message: 'প্রোডাক্ট লিংক সফলভাবে সরানো হয়েছে',
          linkedProduct: null,
        });
      }

      // Verify product belongs to current tenant
      const prodRes = await query(
        `SELECT id, title, price, stock, image_url, sku 
         FROM products 
         WHERE id = $1 AND tenant_id = $2;`,
        [productId, auth.tenantId]
      );

      if (prodRes.rows.length === 0) {
        return NextResponse.json({ error: 'Product not found for this store' }, { status: 404 });
      }

      const product = prodRes.rows[0];

      // Upsert mapping into post_product_mappings
      await query(
        `INSERT INTO post_product_mappings (tenant_id, post_id, product_id, is_primary, updated_at)
         VALUES ($1, $2, $3, TRUE, NOW())
         ON CONFLICT (tenant_id, post_id)
         DO UPDATE SET product_id = $3, updated_at = NOW();`,
        [auth.tenantId, postId, productId]
      );

      return NextResponse.json({
        success: true,
        message: `"${product.title}" সফলভাবে এই পোস্টের সাথে লিংক করা হয়েছে`,
        linkedProduct: product,
      });
    }

    if (action === 'set_ad_campaign') {
      const { postId } = body;
      if (!postId) {
        return NextResponse.json({ error: 'postId is required' }, { status: 400 });
      }

      // Clear previous ad campaign for tenant
      await query(`UPDATE facebook_posts SET is_ad_campaign = FALSE WHERE tenant_id = $1;`, [auth.tenantId]);

      // Set selected post as primary ad campaign
      await query(
        `UPDATE facebook_posts SET is_ad_campaign = TRUE, updated_at = NOW() WHERE tenant_id = $1 AND post_id = $2;`,
        [auth.tenantId, postId]
      );

      return NextResponse.json({
        success: true,
        message: 'বিজ্ঞাপনের মূল পোস্টটি সফলভাবে সিলেক্ট করা হয়েছে',
        activeCampaignPostId: postId,
      });
    }

    return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
  } catch (error: any) {
    console.error('Comments POST action error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
