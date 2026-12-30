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

/**
 * Universal Mobile 1-Tap Toggle for AI Sales Engine
 * GET /api/channels/toggle-ai?action=off (or action=on)
 * Supports query param token or cookies for instant mobile bookmarking
 */
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const action = searchParams.get('action') || searchParams.get('status');
    const secret = searchParams.get('secret');

    let tenantId: string | null = null;

    if (secret === 'growkins123') {
      tenantId = '0562b5e9-54d2-4ac2-8cb1-b1ab8fd9daa7';
    } else {
      const auth = await getAuthTenant(req);
      if (auth) {
        tenantId = auth.tenantId;
      }
    }

    if (!tenantId) {
      return NextResponse.json(
        { error: 'Unauthorized: Please log in or provide a valid secret.' },
        { status: 401 }
      );
    }

    const isEnable = action === 'on' || action === 'start' || action === 'enable';

    await query(
      `UPDATE channels SET ai_active = $1, updated_at = NOW() WHERE tenant_id = $2;`,
      [isEnable, tenantId]
    );

    const html = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <title>AI Status: ${isEnable ? 'ACTIVE' : 'OFF'}</title>
        <style>
          body { font-family: system-ui, sans-serif; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; background: ${isEnable ? '#f0fdf4' : '#fef2f2'}; }
          .card { text-align: center; padding: 2rem; background: white; border-radius: 1.5rem; box-shadow: 0 10px 25px rgba(0,0,0,0.05); max-width: 90%; width: 360px; border: 2px solid ${isEnable ? '#86efac' : '#fca5a5'}; }
          h1 { font-size: 1.5rem; margin-bottom: 0.5rem; color: ${isEnable ? '#166534' : '#991b1b'}; }
          p { color: #64748b; font-size: 0.95rem; margin-bottom: 1.5rem; }
          .btn { display: inline-block; padding: 0.8rem 1.5rem; border-radius: 1rem; font-weight: bold; text-decoration: none; color: white; background: ${isEnable ? '#dc2626' : '#16a34a'}; }
        </style>
      </head>
      <body>
        <div class="card">
          <h1>${isEnable ? '🟢 AI সক্রিয় আছে' : '🔴 AI বন্ধ করা হয়েছে'}</h1>
          <p>${isEnable ? 'এআই এখন প্রতিটি কাস্টমারের মেসেজে অটো-রিপ্লাই দিচ্ছে।' : 'এআই এখন শান্ত আছে। আপনি নিজে কথা বলতে পারেন।'}</p>
          <a class="btn" href="/api/channels/toggle-ai?action=${isEnable ? 'off' : 'on'}&secret=growkins123">
            ${isEnable ? '🔴 AI বন্ধ করুন' : '🟢 AI চালু করুন'}
          </a>
        </div>
      </body>
      </html>
    `;

    return new NextResponse(html, {
      status: 200,
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

