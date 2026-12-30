import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { verifyAccessToken } from '@/lib/auth';
import { saasRedis } from '@/lib/redis';
import { getWhatsAppService } from '@/lib/whatsapp-baileys-service';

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
import { ensureConversationLeadColumns, normalizeLeadStage } from '@/lib/lead-labels';

/**
 * GET /api/inbox - List active conversations with cursor-based pagination across FB, IG, WA
 */
export async function GET(req: NextRequest) {
  try {
    const auth = await getAuthTenant(req);
    if (!auth) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    await ensureConversationLeadColumns();

    const { searchParams } = new URL(req.url);
    const platform = searchParams.get('platform');
    const leadStageParam = (searchParams.get('leadStage') || 'all').toLowerCase();
    const { cursor, limit } = parsePaginationParams(req.url, 15, 50);
    const decodedCursor = decodeCursor(cursor);

    // 0. Lead stage counts for this tenant
    const leadStatsRes = await query(
      `SELECT lead_stage, COUNT(*)::int AS cnt
       FROM conversations
       WHERE tenant_id = $1
       GROUP BY lead_stage;`,
      [auth.tenantId]
    );
    const leadStats = { all: 0, intake: 0, qualified: 0, follow_up: 0, converted: 0 };
    for (const row of leadStatsRes.rows) {
      const cnt = Number(row.cnt || 0);
      leadStats.all += cnt;
      if (row.lead_stage === 'intake') leadStats.intake = cnt;
      if (row.lead_stage === 'qualified') leadStats.qualified = cnt;
      if (row.lead_stage === 'follow_up') leadStats.follow_up = cnt;
      if (row.lead_stage === 'converted') leadStats.converted = cnt;
    }

    // 1. Total conversations count (filtered)
    let countSql = `SELECT count(*) FROM conversations c JOIN channels ch ON c.channel_id = ch.id WHERE c.tenant_id = $1`;
    const countParams: any[] = [auth.tenantId];
    let countIdx = 2;
    if (platform && platform !== 'all') {
      countSql += ` AND ch.platform = $${countIdx}`;
      countParams.push(platform);
      countIdx++;
    }
    if (leadStageParam && leadStageParam !== 'all') {
      countSql += ` AND c.lead_stage = $${countIdx}`;
      countParams.push(normalizeLeadStage(leadStageParam));
      countIdx++;
    }
    const countRes = await query(countSql, countParams);
    const totalCount = parseInt(countRes.rows[0].count, 10);

    // 2. Paginated query
    let sql = `
      SELECT c.id, c.customer_identifier, c.customer_name, c.customer_phone, 
             c.ai_muted_until, c.updated_at, c.lead_stage, c.fb_labels,
             (c.ai_muted_until IS NOT NULL AND c.ai_muted_until > NOW()) as is_human_takeover_active,
             ch.platform as channel_platform, ch.channel_name,
             COALESCE(
               json_agg(
                 json_build_object(
                   'id', m.id,
                   'sender_type', m.sender_type,
                   'content', m.content,
                   'created_at', m.created_at
                 ) ORDER BY m.created_at ASC
               ) FILTER (WHERE m.id IS NOT NULL), '[]'
             ) as messages
      FROM conversations c
      JOIN channels ch ON c.channel_id = ch.id
      LEFT JOIN messages m ON c.id = m.conversation_id
      WHERE c.tenant_id = $1
    `;
    const params: any[] = [auth.tenantId];
    let paramIndex = 2;

    if (platform && platform !== 'all') {
      sql += ` AND ch.platform = $${paramIndex}`;
      params.push(platform);
      paramIndex++;
    }

    if (leadStageParam && leadStageParam !== 'all') {
      sql += ` AND c.lead_stage = $${paramIndex}`;
      params.push(normalizeLeadStage(leadStageParam));
      paramIndex++;
    }

    if (decodedCursor) {
      sql += ` AND (c.updated_at, c.id) < ($${paramIndex}, $${paramIndex + 1})`;
      params.push(decodedCursor.createdAt, decodedCursor.id);
      paramIndex += 2;
    }

    sql += `
      GROUP BY c.id, ch.platform, ch.channel_name
      ORDER BY c.updated_at DESC, c.id DESC
      LIMIT $${paramIndex};
    `;
    params.push(limit + 1);

    const res = await query(sql, params);
    const rows = res.rows;
    const hasMore = rows.length > limit;
    const conversations = hasMore ? rows.slice(0, limit) : rows;

    let nextCursor: string | null = null;
    if (hasMore && conversations.length > 0) {
      const last = conversations[conversations.length - 1];
      nextCursor = encodeCursor({
        id: last.id,
        createdAt: new Date(last.updated_at).toISOString(),
      });
    }

    return NextResponse.json({
      conversations,
      leadStats,
      pagination: {
        nextCursor,
        hasMore,
        limit,
        totalCount,
      },
    });
  } catch (error: any) {
    console.error('Fetch inbox error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

/**
 * POST /api/inbox - Send live human message from dashboard to customer Messenger / IG / WA
 */
export async function POST(req: NextRequest) {
  try {
    const auth = await getAuthTenant(req);
    if (!auth) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const { conversationId, messageText } = body;

    if (!conversationId || !messageText?.trim()) {
      return NextResponse.json(
        { error: 'Conversation ID and message text are required' },
        { status: 400 }
      );
    }

    // 1. Verify conversation belongs to this tenant and fetch channel details
    const convRes = await query(
      `SELECT c.id, c.customer_identifier, c.customer_phone, 
              ch.platform as channel_platform, ch.access_token, ch.channel_identifier
       FROM conversations c
       JOIN channels ch ON c.channel_id = ch.id
       WHERE c.id = $1 AND c.tenant_id = $2;`,
      [conversationId, auth.tenantId]
    );

    if (convRes.rows.length === 0) {
      return NextResponse.json({ error: 'Conversation not found' }, { status: 404 });
    }

    const conv = convRes.rows[0];
    const cleanText = messageText.trim();

    // 2. Dispatch to WhatsApp (Baileys Web or Cloud API) / Meta Messenger / Instagram FIRST
    //    Only persist to DB if delivery actually succeeds, so failed messages never appear in chat history.
    if (conv.channel_platform === 'whatsapp') {
      const rawTarget = (conv.customer_phone || conv.customer_identifier || '').replace(/\D/g, '');
      if (!rawTarget) {
        return NextResponse.json(
          { error: 'WhatsApp recipient phone number missing' },
          { status: 400 }
        );
      }

      let dispatched = false;
      let dispatchError: string | null = null;

      try {
        const wa = getWhatsAppService();
        if (wa && (wa.status === 'connected' || (wa as any).sock)) {
          const targetJid = `${rawTarget}@s.whatsapp.net`;
          await (wa as any).sock?.sendMessage(targetJid, { text: cleanText });
          dispatched = true;
          console.log(`📤 [Inbox Live Reply] Dispatched via Baileys WhatsApp to: +${rawTarget}`);
        }
      } catch (err: any) {
        dispatchError = err.message || 'WhatsApp Web send failed';
        console.warn('Live WhatsApp Baileys dispatch error:', dispatchError);
      }

      if (!dispatched) {
        const accessToken =
          conv.access_token ||
          process.env.META_ACCESS_TOKEN ||
          process.env.META_PAGE_ACCESS_TOKEN;
        const phoneNumberId = conv.channel_identifier || process.env.WHATSAPP_PHONE_NUMBER_ID;

        if (!accessToken || accessToken === 'mock_token' || !phoneNumberId) {
          return NextResponse.json(
            { error: dispatchError || 'WhatsApp channel is not connected or access token is missing' },
            { status: 502 }
          );
        }

        try {
          const waRes = await fetch(`https://graph.facebook.com/v19.0/${phoneNumberId}/messages`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${accessToken}`,
            },
            body: JSON.stringify({
              messaging_product: 'whatsapp',
              recipient_type: 'individual',
              to: rawTarget,
              type: 'text',
              text: { body: cleanText },
            }),
          });
          const waData = await waRes.json().catch(() => ({}));
          if (!waRes.ok) {
            return NextResponse.json(
              { error: waData?.error?.message || `WhatsApp Cloud API error (${waRes.status})` },
              { status: 502 }
            );
          }
          dispatched = true;
        } catch (err: any) {
          return NextResponse.json(
            { error: err.message || 'Failed to reach WhatsApp Cloud API' },
            { status: 502 }
          );
        }
      }
    } else {
      // Facebook Messenger & Instagram Direct via /me/messages
      const accessToken =
        conv.access_token ||
        process.env.META_ACCESS_TOKEN ||
        process.env.META_PAGE_ACCESS_TOKEN;

      if (!accessToken || accessToken === 'mock_token') {
        return NextResponse.json(
          { error: 'Channel access token is missing or invalid' },
          { status: 502 }
        );
      }

      try {
        const fbRes = await fetch(
          `https://graph.facebook.com/v19.0/me/messages?access_token=${encodeURIComponent(accessToken)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              recipient: { id: conv.customer_identifier },
              message: { text: cleanText },
            }),
          }
        );
        const fbData = await fbRes.json().catch(() => ({}));
        if (!fbRes.ok) {
          console.error('Meta Graph API send failed:', fbData);
          return NextResponse.json(
            { error: fbData?.error?.message || `Meta Graph API error (${fbRes.status})` },
            { status: 502 }
          );
        }
      } catch (err: any) {
        console.error('Meta Graph API network error:', err.message);
        return NextResponse.json(
          { error: err.message || 'Failed to reach Meta Graph API' },
          { status: 502 }
        );
      }
    }

    // 3. Persist message into PostgreSQL ONLY after successful delivery
    const msgRes = await query(
      `INSERT INTO messages (conversation_id, sender_type, content, created_at)
       VALUES ($1, 'human_agent', $2, NOW())
       RETURNING id, sender_type, content, created_at;`,
      [conversationId, cleanText]
    );

    // Update conversation timestamp
    await query(`UPDATE conversations SET updated_at = NOW() WHERE id = $1;`, [conversationId]);

    // 4. Best-effort Redis working memory update (never fail the request if Redis is unavailable)
    try {
      const historyCacheKey = `conv_history:${conversationId}`;
      let cachedHistory = await saasRedis.get<any[]>(historyCacheKey);
      if (!cachedHistory || !Array.isArray(cachedHistory)) {
        cachedHistory = [];
      }
      cachedHistory.push({ sender_type: 'human_agent', content: cleanText });
      await saasRedis.set(historyCacheKey, cachedHistory.slice(-8), { ex: 86400 });
    } catch (redisErr: any) {
      console.warn('[Inbox POST] Redis cache update skipped:', redisErr.message);
    }

    return NextResponse.json({
      success: true,
      message: msgRes.rows[0],
    });
  } catch (error: any) {
    console.error('Send inbox message error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

/**
 * DELETE /api/inbox - Delete a conversation and its messages
 */
export async function DELETE(req: NextRequest) {
  try {
    const auth = await getAuthTenant(req);
    if (!auth) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const conversationId = searchParams.get('id');

    if (!conversationId) {
      return NextResponse.json({ error: 'Conversation ID required' }, { status: 400 });
    }

    // Delete messages and conversation belonging to this tenant
    await query(`DELETE FROM messages WHERE conversation_id = $1;`, [conversationId]);
    await query(`DELETE FROM conversations WHERE id = $1 AND tenant_id = $2;`, [conversationId, auth.tenantId]);

    // Clear redis history cache (best-effort)
    try {
      await saasRedis.del(`conv_history:${conversationId}`);
    } catch (redisErr: any) {
      console.warn('[Inbox DELETE] Redis cache clear skipped:', redisErr.message);
    }

    return NextResponse.json({ success: true, message: 'চ্যাট সফলভাবে মুছে ফেলা হয়েছে' });
  } catch (error: any) {
    console.error('Delete conversation error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
