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
 * POST /api/content/publish
 * Publishes a new post, saved draft/ad post, or re-posts a previous Facebook post directly to the live Facebook Page.
 * Strictly checks Meta Graph API response before marking as published.
 */
export async function POST(req: NextRequest) {
  try {
    const auth = await getAuthTenant(req);
    if (!auth) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    await ensureContentPostsTable();

    const body = await req.json();
    const {
      contentPostId,
      facebookPostId,
      productId = null,
      title = null,
      source = 'studio',
    } = body;

    let content = (body.content || '').toString().trim();
    let mediaUrl = body.mediaUrl ? body.mediaUrl.toString().trim() : null;
    let mediaType = normalizeMediaType(mediaUrl, body.mediaType);
    let postType = normalizePostType(body.postType);
    let existingStudioId: string | null = null;
    let originalFbPostId: string | null = null;

    // 1. Load content from saved studio post if contentPostId provided
    if (contentPostId) {
      const studioRes = await query(
        `SELECT * FROM content_posts WHERE id = $1 AND tenant_id = $2 LIMIT 1;`,
        [contentPostId, auth.tenantId]
      );
      if (studioRes.rows.length === 0) {
        return NextResponse.json({ error: 'নির্বাচিত কন্টেন্টটি খুঁজে পাওয়া যায়নি।' }, { status: 404 });
      }
      const row = studioRes.rows[0];
      existingStudioId = row.id;
      originalFbPostId = row.fb_post_id || null;
      if (!content) content = (row.content || '').trim();
      if (!mediaUrl && row.media_url) mediaUrl = row.media_url;
      mediaType = normalizeMediaType(mediaUrl, body.mediaType || row.media_type);
      postType = normalizePostType(body.postType || row.post_type);
    }

    // 2. Or load content from existing facebook_posts item for 1-click Re-post
    if (facebookPostId) {
      const fbPostRes = await query(
        `SELECT id, post_id, message, media_url FROM facebook_posts WHERE id = $1 AND tenant_id = $2 LIMIT 1;`,
        [facebookPostId, auth.tenantId]
      );
      if (fbPostRes.rows.length === 0) {
        return NextResponse.json({ error: 'পূর্বের ফেসবুক পোস্টটি খুঁজে পাওয়া যায়নি।' }, { status: 404 });
      }
      const row = fbPostRes.rows[0];
      originalFbPostId = row.post_id || null;
      if (!content) content = (row.message || '').trim();
      if (!mediaUrl && row.media_url) mediaUrl = row.media_url;
      mediaType = normalizeMediaType(mediaUrl, body.mediaType);
    }

    if (!content && !mediaUrl) {
      return NextResponse.json(
        { error: 'পোস্ট করার জন্য ক্যাপশন অথবা মিডিয়া URL প্রয়োজন।' },
        { status: 400 }
      );
    }

    // 3. Resolve tenant's connected Facebook channel & valid access token
    const chRes = await query(
      `SELECT id, channel_identifier, channel_name, access_token
       FROM channels
       WHERE tenant_id = $1 AND platform = 'facebook'
       ORDER BY updated_at DESC
       LIMIT 1;`,
      [auth.tenantId]
    );

    if (chRes.rows.length === 0) {
      return NextResponse.json(
        {
          error:
            'আপনার কোনো ফেসবুক পেজ কানেক্ট করা নেই। অনুগ্রহ করে প্রথমে "Social Channels" থেকে ফেসবুক পেজ কানেক্ট করুন।',
        },
        { status: 400 }
      );
    }

    const channel = chRes.rows[0];
    const pageId = channel.channel_identifier;
    const accessToken = channel.access_token || process.env.META_ACCESS_TOKEN;

    if (!accessToken || accessToken === 'mock_token') {
      return NextResponse.json(
        { error: 'ফেসবুক পেজের অ্যাক্সেস টোকেন পাওয়া যায়নি বা অবৈধ।' },
        { status: 502 }
      );
    }

    // 3b. When re-posting an existing Facebook post, fetch fresh live attachments from Graph API
    //     so videos (including videos inside album posts) are re-posted as REAL videos instead of thumbnails!
    if (originalFbPostId) {
      try {
        const attachUrl = `https://graph.facebook.com/v19.0/${encodeURIComponent(originalFbPostId)}?fields=attachments{media_type,type,media,subattachments{media_type,type,media}}&access_token=${encodeURIComponent(accessToken)}`;
        const attachRes = await fetch(attachUrl);
        if (attachRes.ok) {
          const attachData = await attachRes.json().catch(() => ({}));
          const topAttachments = Array.isArray(attachData?.attachments?.data)
            ? attachData.attachments.data
            : [];

          let resolvedVideoSource: string | null = null;
          let resolvedImageUrl: string | null = null;

          for (const att of topAttachments) {
            if (att?.media?.source && (att.media_type === 'video' || att.type === 'video_inline' || att.type === 'video')) {
              resolvedVideoSource = att.media.source;
              break;
            }
            const subs = Array.isArray(att?.subattachments?.data) ? att.subattachments.data : [];
            for (const sub of subs) {
              if (sub?.media?.source && (sub.media_type === 'video' || sub.type === 'video' || sub.type === 'video_inline')) {
                resolvedVideoSource = sub.media.source;
                break;
              }
              if (!resolvedImageUrl && sub?.media?.image?.src && sub.media_type === 'photo') {
                resolvedImageUrl = sub.media.image.src;
              }
            }
            if (resolvedVideoSource) break;
            if (!resolvedImageUrl && att?.media?.image?.src) {
              resolvedImageUrl = att.media.image.src;
            }
          }

          if (resolvedVideoSource) {
            mediaUrl = resolvedVideoSource;
            mediaType = 'video';
          } else if (resolvedImageUrl && !mediaUrl) {
            mediaUrl = resolvedImageUrl;
            mediaType = 'image';
          }
        }
      } catch (attErr: any) {
        console.warn('Could not resolve fresh Facebook attachments for repost:', attErr.message);
      }
    }

    // 4. Dispatch to Facebook Graph API (text feed, photo, or video)
    let graphEndpoint = `https://graph.facebook.com/v19.0/${pageId}/feed`;
    let graphPayload: Record<string, any> = {
      message: content,
      access_token: accessToken,
    };

    if (mediaUrl && mediaType === 'video') {
      graphEndpoint = `https://graph.facebook.com/v19.0/${pageId}/videos`;
      graphPayload = {
        file_url: mediaUrl,
        description: content,
        ...(title ? { title } : {}),
        access_token: accessToken,
      };
    } else if (mediaUrl && mediaType === 'image') {
      graphEndpoint = `https://graph.facebook.com/v19.0/${pageId}/photos`;
      graphPayload = {
        url: mediaUrl,
        caption: content,
        access_token: accessToken,
      };
    }

    let fbRes: Response;
    try {
      fbRes = await fetch(graphEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(graphPayload),
      });
    } catch (netErr: any) {
      const errMsg = netErr.message || 'মেটা গ্রাফ এপিআই-তে সংযোগ করা যায়নি।';
      if (existingStudioId) {
        await query(
          `UPDATE content_posts SET status = 'failed', last_error = $1, updated_at = NOW() WHERE id = $2 AND tenant_id = $3;`,
          [errMsg, existingStudioId, auth.tenantId]
        );
      }
      return NextResponse.json({ error: errMsg }, { status: 502 });
    }

    const fbData = await fbRes.json().catch(() => ({}));
    if (!fbRes.ok) {
      const errMsg = fbData?.error?.message || `Meta Graph API error (${fbRes.status})`;
      console.error('Facebook publish failed:', fbData);
      if (existingStudioId) {
        await query(
          `UPDATE content_posts SET status = 'failed', last_error = $1, updated_at = NOW() WHERE id = $2 AND tenant_id = $3;`,
          [errMsg, existingStudioId, auth.tenantId]
        );
      }
      return NextResponse.json(
        { error: `ফেসবুকে পোস্ট করতে ব্যর্থ হয়েছে: ${errMsg}` },
        { status: 502 }
      );
    }

    const publishedFbId = fbData.post_id || fbData.id || null;
    const permalinkUrl = publishedFbId
      ? `https://www.facebook.com/${publishedFbId}`
      : null;

    // 5. Persist published record ONLY after Graph API succeeded
    let savedItem: any;
    if (existingStudioId) {
      const updRes = await query(
        `UPDATE content_posts
         SET channel_id = $1,
             content = $2,
             media_url = $3,
             media_type = $4,
             post_type = $5,
             status = 'published',
             fb_post_id = $6,
             permalink_url = COALESCE($7, permalink_url),
             last_error = NULL,
             published_at = NOW(),
             updated_at = NOW()
         WHERE id = $8 AND tenant_id = $9
         RETURNING *;`,
        [channel.id, content, mediaUrl, mediaType, postType, publishedFbId, permalinkUrl, existingStudioId, auth.tenantId]
      );
      savedItem = updRes.rows[0];
    } else {
      const insRes = await query(
        `INSERT INTO content_posts (
          tenant_id, channel_id, product_id, title, content, media_url, media_type,
          post_type, status, source, fb_post_id, permalink_url, published_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'published', $9, $10, $11, NOW())
        RETURNING *;`,
        [
          auth.tenantId,
          channel.id,
          productId,
          title,
          content,
          mediaUrl,
          mediaType,
          postType,
          source === 'ai' ? 'ai' : facebookPostId ? 'facebook_sync' : 'studio',
          publishedFbId,
          permalinkUrl,
        ]
      );
      savedItem = insRes.rows[0];
    }

    return NextResponse.json({
      success: true,
      fbPostId: publishedFbId,
      permalinkUrl,
      channelName: channel.channel_name,
      item: savedItem,
    });
  } catch (error: any) {
    console.error('POST /api/content/publish error:', error);
    return NextResponse.json(
      { error: error.message || 'পাবলিশ করার সময় অপ্রত্যাশিত ত্রুটি ঘটেছে।' },
      { status: 500 }
    );
  }
}
