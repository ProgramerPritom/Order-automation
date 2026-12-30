import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { verifyAccessToken } from '@/lib/auth';
import { ensureConversationLeadColumns, normalizeLeadStage } from '@/lib/lead-labels';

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
 * PATCH /api/inbox/lead-stage
 * Updates a conversation's CRM lead stage (none | intake | qualified | follow_up | converted).
 */
export async function PATCH(req: NextRequest) {
  try {
    const auth = await getAuthTenant(req);
    if (!auth) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    await ensureConversationLeadColumns();

    const body = await req.json();
    const { conversationId, leadStage } = body;

    if (!conversationId) {
      return NextResponse.json({ error: 'conversationId is required' }, { status: 400 });
    }

    const stage = normalizeLeadStage(leadStage);

    const res = await query(
      `UPDATE conversations
       SET lead_stage = $1, updated_at = NOW()
       WHERE id = $2 AND tenant_id = $3
       RETURNING id, customer_name, lead_stage, fb_labels;`,
      [stage, conversationId, auth.tenantId]
    );

    if (res.rows.length === 0) {
      return NextResponse.json({ error: 'Conversation not found' }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      conversation: res.rows[0],
    });
  } catch (error: any) {
    console.error('PATCH /api/inbox/lead-stage error:', error);
    return NextResponse.json(
      { error: error.message || 'লিড স্টেজ আপডেট করতে সমস্যা হয়েছে।' },
      { status: 500 }
    );
  }
}
