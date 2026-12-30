import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { verifyAccessToken } from '@/lib/auth';
import {
  ensureConversationLeadColumns,
  inferLeadStageFromMetaLabels,
  MetaLabel,
} from '@/lib/lead-labels';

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
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    await ensureConversationLeadColumns();

    const tenantId = auth.tenantId;

    // 1. Fetch Facebook channel
    const chRes = await query(
      `SELECT id, channel_identifier, access_token 
       FROM channels 
       WHERE tenant_id = $1 AND platform = 'facebook' 
       ORDER BY updated_at DESC LIMIT 1;`,
      [tenantId]
    );

    if (chRes.rows.length === 0) {
      return NextResponse.json({ error: 'ফেসবুক চ্যানেল কানেক্ট করা নেই।' }, { status: 400 });
    }

    const channel = chRes.rows[0];
    const pageId = channel.channel_identifier;
    const token = channel.access_token || process.env.META_ACCESS_TOKEN;

    if (!token || token === 'mock_token') {
      return NextResponse.json({ error: 'ফেসবুক অ্যাক্সেস টোকেন পাওয়া যায়নি।' }, { status: 400 });
    }

    // 2. Fetch conversations INCLUDING Meta Business Suite labels{id,name}
    let labelsSupported = true;
    let labelsWarning: string | null = null;
    const convWithLabelsUrl = `https://graph.facebook.com/v19.0/${pageId}/conversations?fields=id,snippet,updated_time,senders,labels{id,name},messages{id,message,created_time,from}&limit=30&access_token=${encodeURIComponent(token)}`;
    let res = await fetch(convWithLabelsUrl);
    let data = await res.json().catch(() => ({}));

    // Fallback gracefully if Meta rejects the `labels` field due to token permissions
    if (!res.ok || !Array.isArray(data?.data)) {
      const errMsg = String(data?.error?.message || '');
      if (errMsg.toLowerCase().includes('label') || res.status === 400) {
        labelsSupported = false;
        labelsWarning = errMsg || 'মেটা টোকেনে labels পড়ার পারমিশন নেই।';
        const fallbackUrl = `https://graph.facebook.com/v19.0/${pageId}/conversations?fields=id,snippet,updated_time,senders,messages{id,message,created_time,from}&limit=30&access_token=${encodeURIComponent(token)}`;
        res = await fetch(fallbackUrl);
        data = await res.json().catch(() => ({}));
      }
    }

    if (!data.data || !Array.isArray(data.data)) {
      return NextResponse.json(
        { error: data.error?.message || 'মেটা থেকে ইনবক্স আনা সম্ভব হয়নি।' },
        { status: 400 }
      );
    }

    let syncedConvCount = 0;
    let syncedMsgCount = 0;
    let labeledConvCount = 0;
    const stageCounts: Record<string, number> = {
      qualified: 0,
      follow_up: 0,
      converted: 0,
      intake: 0,
    };

    for (const conv of data.data) {
      const senders = conv.senders?.data || [];
      const customerSender =
        senders.find((s: any) => s.id !== pageId) ||
        senders[0] || { id: conv.id, name: 'Facebook Customer' };
      const customerId = customerSender.id;
      const customerName = customerSender.name || 'Facebook Customer';
      const updatedAt = conv.updated_time ? new Date(conv.updated_time) : new Date();

      // Extract Meta Business Suite labels directly from Facebook
      const metaLabels: MetaLabel[] = Array.isArray(conv.labels?.data)
        ? conv.labels.data
            .filter((l: any) => l && (l.name || l.page_label_name))
            .map((l: any) => ({
              id: String(l.id || ''),
              name: String(l.name || l.page_label_name).trim(),
            }))
        : [];

      const inferredStage = inferLeadStageFromMetaLabels(metaLabels);
      if (metaLabels.length > 0) labeledConvCount++;
      if (inferredStage !== 'none') stageCounts[inferredStage] = (stageCounts[inferredStage] || 0) + 1;

      const convQuery = `
        INSERT INTO conversations (
          tenant_id,
          channel_id,
          customer_identifier,
          customer_name,
          fb_labels,
          lead_stage,
          created_at,
          updated_at
        ) VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8)
        ON CONFLICT (channel_id, customer_identifier)
        DO UPDATE SET
          customer_name = COALESCE(EXCLUDED.customer_name, conversations.customer_name),
          fb_labels = CASE
            WHEN jsonb_array_length(EXCLUDED.fb_labels) > 0 THEN EXCLUDED.fb_labels
            ELSE conversations.fb_labels
          END,
          lead_stage = CASE
            WHEN EXCLUDED.lead_stage != 'none' THEN EXCLUDED.lead_stage
            ELSE conversations.lead_stage
          END,
          updated_at = EXCLUDED.updated_at
        RETURNING id;
      `;

      const convRes = await query(convQuery, [
        tenantId,
        channel.id,
        customerId,
        customerName,
        JSON.stringify(metaLabels),
        inferredStage,
        updatedAt,
        updatedAt,
      ]);

      const dbConvId = convRes.rows[0]?.id;
      syncedConvCount++;

      const messages = conv.messages?.data || [];
      for (const msg of messages) {
        if (!msg.message || !msg.message.trim()) continue;

        const isFromCustomer = msg.from?.id === customerId;
        const senderType = isFromCustomer ? 'customer' : 'agent';
        const msgTime = msg.created_time ? new Date(msg.created_time) : new Date();

        const checkMsg = await query(
          'SELECT id FROM messages WHERE conversation_id = $1 AND content = $2 LIMIT 1;',
          [dbConvId, msg.message]
        );

        if (checkMsg.rows.length === 0) {
          await query(
            `INSERT INTO messages (conversation_id, sender_type, content, created_at)
             VALUES ($1, $2, $3, $4);`,
            [dbConvId, senderType, msg.message, msgTime]
          );
          syncedMsgCount++;
        }
      }
    }

    return NextResponse.json({
      success: true,
      message: `${syncedConvCount}টি ফেসবুক কনভারসেশন, ${syncedMsgCount}টি মেসেজ এবং ${labeledConvCount}টি লেবেলযুক্ত লিড সিঙ্ক হয়েছে!`,
      syncedConversations: syncedConvCount,
      syncedMessages: syncedMsgCount,
      labeledConversations: labeledConvCount,
      labelsSupported,
      labelsWarning,
      stageCounts,
    });
  } catch (error: any) {
    console.error('Inbox sync error:', error);
    return NextResponse.json({ error: error.message || 'Internal server error' }, { status: 500 });
  }
}
