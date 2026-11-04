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
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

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

    if (!token) {
      return NextResponse.json({ error: 'ফেসবুক অ্যাক্সেস টোকেন পাওয়া যায়নি।' }, { status: 400 });
    }

    // 2. Fetch conversations from Facebook Graph API
    const convUrl = `https://graph.facebook.com/v19.0/${pageId}/conversations?fields=id,snippet,updated_time,senders,messages{id,message,created_time,from}&limit=30&access_token=${token}`;
    const res = await fetch(convUrl);
    const data = await res.json();

    if (!data.data || !Array.isArray(data.data)) {
      return NextResponse.json({
        error: data.error?.message || 'মেটা থেকে ইনবক্স আনা সম্ভব হয়নি।',
      }, { status: 400 });
    }

    let syncedConvCount = 0;
    let syncedMsgCount = 0;

    for (const conv of data.data) {
      const senders = conv.senders?.data || [];
      const customerSender = senders.find((s: any) => s.id !== pageId) || senders[0] || { id: conv.id, name: 'Facebook Customer' };
      const customerId = customerSender.id;
      const customerName = customerSender.name || 'Facebook Customer';
      const updatedAt = conv.updated_time ? new Date(conv.updated_time) : new Date();

      const convQuery = `
        INSERT INTO conversations (
          tenant_id,
          channel_id,
          customer_identifier,
          customer_name,
          created_at,
          updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6)
        ON CONFLICT (channel_id, customer_identifier)
        DO UPDATE SET
          customer_name = COALESCE(EXCLUDED.customer_name, conversations.customer_name),
          updated_at = EXCLUDED.updated_at
        RETURNING id;
      `;

      const convRes = await query(convQuery, [
        tenantId,
        channel.id,
        customerId,
        customerName,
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
      message: `${syncedConvCount}টি ফেসবুক কনভারসেশন ও ${syncedMsgCount}টি মেসেজ সফলভাবে সিঙ্ক হয়েছে!`,
      syncedConversations: syncedConvCount,
      syncedMessages: syncedMsgCount,
    });
  } catch (error: any) {
    console.error('Inbox sync error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

