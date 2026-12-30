import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { verifyAccessToken } from '@/lib/auth';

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

export async function POST(req: NextRequest) {
  try {
    const auth = await getAuthTenant(req);
    if (!auth) {
      return NextResponse.json({ error: 'Unauthorized or expired session' }, { status: 401 });
    }

    // 1. Fetch active Facebook channel for this tenant
    const channelRes = await query(
      `SELECT id, channel_identifier, channel_name, access_token 
       FROM channels 
       WHERE tenant_id = $1 AND platform = 'facebook' AND ai_active = TRUE
       ORDER BY updated_at DESC LIMIT 1;`,
      [auth.tenantId]
    );

    if (channelRes.rows.length === 0) {
      // Check if any Facebook channel exists (even if ai_active is false)
      const anyFb = await query(
        `SELECT id, channel_identifier, channel_name, access_token 
         FROM channels 
         WHERE tenant_id = $1 AND platform = 'facebook'
         ORDER BY updated_at DESC LIMIT 1;`,
        [auth.tenantId]
      );

      if (anyFb.rows.length === 0) {
        return NextResponse.json(
          {
            error:
              'আপনার কোনো ফেসবুক পেজ কানেক্ট করা নেই। অনুগ্রহ করে প্রথমে "Social Channels" থেকে ফেসবুক পেজ কানেক্ট করুন।',
          },
          { status: 400 }
        );
      }
      channelRes.rows.push(anyFb.rows[0]);
    }

    const channel = channelRes.rows[0];
    const pageId = channel.channel_identifier;
    const pageToken = channel.access_token;

    if (!pageToken) {
      return NextResponse.json(
        {
          error: 'পেজের অ্যাক্সেস টোকেন পাওয়া যায়নি। অনুগ্রহ করে "Social Channels" থেকে পুনরায় পেজ কানেক্ট বা টোকেন আপডেট করুন।',
        },
        { status: 400 }
      );
    }

    // 2. Fetch ALL posts from Facebook Graph API via cursor pagination (up to 500 posts)
    const allPosts: any[] = [];
    let nextPostsUrl: string | null = `https://graph.facebook.com/v19.0/${pageId}/posts?fields=id,message,story,created_time,full_picture,permalink_url,attachments{media_type,url,media},reactions.type(LIKE).summary(total_count).as(like),reactions.type(LOVE).summary(total_count).as(love),reactions.type(CARE).summary(total_count).as(care),reactions.type(HAHA).summary(total_count).as(haha),reactions.type(WOW).summary(total_count).as(wow),reactions.type(SAD).summary(total_count).as(sad),reactions.type(ANGRY).summary(total_count).as(angry)&limit=50&access_token=${encodeURIComponent(pageToken)}`;
    let firstPostsError: string | null = null;
    let postPagesFetched = 0;

    while (nextPostsUrl && allPosts.length < 500 && postPagesFetched < 10) {
      const postsRes: Response = await fetch(nextPostsUrl);
      const postsData: any = await postsRes.json().catch(() => ({}));
      if (!postsRes.ok) {
        if (postPagesFetched === 0) {
          firstPostsError = postsData?.error?.message || 'মেটা গ্রাফ এপিআই কল ব্যর্থ হয়েছে';
          console.warn('Facebook posts fetch error from Meta:', postsData);
        }
        break;
      }
      if (Array.isArray(postsData.data)) {
        allPosts.push(...postsData.data);
      }
      nextPostsUrl = postsData?.paging?.next || null;
      postPagesFetched++;
    }

    if (firstPostsError) {
      return NextResponse.json(
        {
          error: `ফেসবুক থেকে পোস্ট রিফ্রেশ করতে সমস্যা হয়েছে: ${firstPostsError}`,
        },
        { status: 400 }
      );
    }

    // Filter out cover photo updates, profile picture uploads, day stories, and captionless posts
    const isDayStoryOrEmptyPost = (post: any): boolean => {
      const story: string = (post.story || '').toLowerCase();
      const message: string = (post.message || '').trim();
      const permalink: string = (post.permalink_url || '').toLowerCase();

      // Filter out posts with no caption/message (day stories / auto uploads)
      if (!message) return true;

      // Filter out substories / day stories
      if (permalink.includes('substory_index')) return true;

      const storyPhrases = [
        'updated their cover photo',
        'updated his cover photo',
        'updated her cover photo',
        'their cover',
        'cover photo',
        'profile picture',
        'updated their profile picture',
        'পরিচয় চিত্র',
        'কভার ফটো',
        'added a new photo',
        'shared a story',
      ];
      if (story && storyPhrases.some((p) => story.includes(p))) {
        if (!message || message.length < 5) return true;
      }
      return false;
    };

    const posts = allPosts.filter((p: any) => !isDayStoryOrEmptyPost(p));

    // 3. Optional: fetch ALL videos via cursor pagination (up to 300 videos)
    const videos: any[] = [];
    try {
      let nextVideosUrl: string | null = `https://graph.facebook.com/v19.0/${pageId}/videos?fields=id,description,created_time,picture,permalink_url&limit=50&access_token=${encodeURIComponent(pageToken)}`;
      let videoPagesFetched = 0;
      while (nextVideosUrl && videos.length < 300 && videoPagesFetched < 6) {
        const vRes: Response = await fetch(nextVideosUrl);
        const vData: any = await vRes.json().catch(() => ({}));
        if (!vRes.ok || !Array.isArray(vData.data)) break;
        const withDesc = vData.data.filter((v: any) => (v.description || '').trim().length > 0);
        videos.push(...withDesc);
        nextVideosUrl = vData?.paging?.next || null;
        videoPagesFetched++;
      }
    } catch (e) {
      console.warn('Video fetch skipped:', e);
    }

    // 4. Upsert posts into facebook_posts
    let syncedCount = 0;
    for (const post of posts) {
      const postId = post.id;
      const message = (post.message || '').trim();
      const mediaUrl =
        post.full_picture || post.attachments?.data?.[0]?.media?.image?.src || null;
      let permalinkUrl = post.permalink_url || `https://www.facebook.com/${postId}`;
      if (permalinkUrl.startsWith('/')) {
        permalinkUrl = `https://www.facebook.com${permalinkUrl}`;
      }
      const createdTime = post.created_time ? new Date(post.created_time) : new Date();

      const likeCount = post.like?.summary?.total_count || 0;
      const loveCount = post.love?.summary?.total_count || 0;
      const careCount = post.care?.summary?.total_count || 0;
      const hahaCount = post.haha?.summary?.total_count || 0;
      const wowCount = post.wow?.summary?.total_count || 0;
      const sadCount = post.sad?.summary?.total_count || 0;
      const angryCount = post.angry?.summary?.total_count || 0;
      const totalCount =
        likeCount + loveCount + careCount + hahaCount + wowCount + sadCount + angryCount;

      const reactionSummary = {
        total: totalCount,
        like: likeCount,
        love: loveCount,
        care: careCount,
        haha: hahaCount,
        wow: wowCount,
        sad: sadCount,
        angry: angryCount,
      };

      await query(
        `INSERT INTO facebook_posts (tenant_id, channel_id, post_id, message, media_url, permalink_url, created_time, reaction_summary, last_reaction_sync, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), NOW())
         ON CONFLICT (tenant_id, post_id)
         DO UPDATE SET 
           message = COALESCE(NULLIF(EXCLUDED.message, ''), facebook_posts.message),
           media_url = COALESCE(EXCLUDED.media_url, facebook_posts.media_url),
           permalink_url = COALESCE(EXCLUDED.permalink_url, facebook_posts.permalink_url),
           created_time = EXCLUDED.created_time,
           reaction_summary = EXCLUDED.reaction_summary,
           last_reaction_sync = NOW(),
           updated_at = NOW();`,
        [auth.tenantId, channel.id, postId, message, mediaUrl, permalinkUrl, createdTime, JSON.stringify(reactionSummary)]
      );
      syncedCount++;
    }

    // 5. Upsert videos
    for (const vid of videos) {
      const vidId = vid.id;
      const postId = vidId.includes('_') ? vidId : `${pageId}_${vidId}`;
      const message = (vid.description || '').trim();
      const mediaUrl = vid.picture || null;
      let permalinkUrl = vid.permalink_url || `https://www.facebook.com/${postId}`;
      if (permalinkUrl.startsWith('/')) {
        permalinkUrl = `https://www.facebook.com${permalinkUrl}`;
      }
      const createdTime = vid.created_time ? new Date(vid.created_time) : new Date();

      await query(
        `INSERT INTO facebook_posts (tenant_id, channel_id, post_id, message, media_url, permalink_url, created_time, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
         ON CONFLICT (tenant_id, post_id)
         DO UPDATE SET 
           message = COALESCE(NULLIF(EXCLUDED.message, ''), facebook_posts.message),
           media_url = COALESCE(EXCLUDED.media_url, facebook_posts.media_url),
           permalink_url = COALESCE(EXCLUDED.permalink_url, facebook_posts.permalink_url),
           created_time = EXCLUDED.created_time,
           updated_at = NOW();`,
        [auth.tenantId, channel.id, postId, message, mediaUrl, permalinkUrl, createdTime]
      );
      syncedCount++;
    }

    // 6. Query updated posts with linked products (sorted by created_time DESC - latest first)
    const updatedPostsRes = await query(
      `SELECT p.id, p.post_id, p.message, p.media_url, p.permalink_url, p.comment_count, 
              p.created_time, p.updated_at,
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
       GROUP BY p.id, c.channel_name, c.platform, pr.id, pr.title, pr.price, pr.stock, pr.image_url, pr.sku
       ORDER BY p.created_time DESC
       LIMIT 50;`,
      [auth.tenantId]
    );

    return NextResponse.json({
      success: true,
      message: `🎉 "${channel.channel_name}" থেকে ${syncedCount} টি পোস্ট ও ভিডিও সফলভাবে সিঙ্ক করা হয়েছে!`,
      syncedCount,
      posts: updatedPostsRes.rows,
      totalCount: updatedPostsRes.rows.length,
    });
  } catch (err: any) {
    console.error('Facebook sync-posts exception:', err);
    return NextResponse.json(
      { error: err.message || 'পোস্ট সিঙ্ক করার সময় একটি অপ্রত্যাশিত ত্রুটি ঘটেছে।' },
      { status: 500 }
    );
  }
}
