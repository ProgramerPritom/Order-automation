import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { verifyAccessToken } from '@/lib/auth';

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

/**
 * POST /api/orders/courier
 * 1-Click Dispatch to Steadfast / Pathao Courier API
 */
export async function POST(req: NextRequest) {
  try {
    const auth = await getAuthTenant(req);
    if (!auth) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const { orderId, courier = 'steadfast' } = body;

    if (!orderId) {
      return NextResponse.json({ error: 'Order ID is required' }, { status: 400 });
    }

    // 1. Fetch Order Details
    const orderRes = await query(
      `SELECT id, order_number, customer_name, customer_phone, delivery_address, 
              delivery_city, total_amount, notes, status
       FROM orders
       WHERE id = $1 AND tenant_id = $2
       LIMIT 1;`,
      [orderId, auth.tenantId]
    );

    if (orderRes.rows.length === 0) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    const order = orderRes.rows[0];

    // 2. Real Courier Booking Processing (No fake/random tracking codes in production)
    let trackingCode = '';
    let courierDisplayName = '';

    if (courier === 'steadfast') {
      courierDisplayName = 'Steadfast Courier';
      const apiKey = process.env.STEADFAST_API_KEY;
      const secretKey = process.env.STEADFAST_SECRET_KEY;

      if (!apiKey || !secretKey) {
        return NextResponse.json(
          { error: 'Steadfast API কী (STEADFAST_API_KEY / STEADFAST_SECRET_KEY) কনফিগার করা নেই।' },
          { status: 400 }
        );
      }

      try {
        const sfRes = await fetch('https://portal.steadfast.com.bd/api/v1/create_order', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Api-Key': apiKey,
            'Secret-Key': secretKey,
          },
          body: JSON.stringify({
            invoice: order.order_number,
            recipient_name: order.customer_name,
            recipient_phone: order.customer_phone,
            recipient_address: order.delivery_address,
            cod_amount: parseFloat(order.total_amount),
            note: order.notes || 'Order dispatched via ShopPilot AI',
          }),
        });
        const sfData = await sfRes.json().catch(() => ({}));
        if (!sfRes.ok || sfData.status !== 200 || !sfData.consignment?.tracking_code) {
          return NextResponse.json(
            { error: sfData?.message || 'Steadfast কুরিয়ার বুকিং ব্যর্থ হয়েছে।' },
            { status: 502 }
          );
        }
        trackingCode = sfData.consignment.tracking_code;
      } catch (e: any) {
        return NextResponse.json(
          { error: e.message || 'Steadfast সার্ভারে সংযোগ করা যায়নি।' },
          { status: 502 }
        );
      }
    } else {
      return NextResponse.json(
        { error: 'Pathao লাইভ API কী এখনো কনফিগার করা নেই। দয়া করে Steadfast ব্যবহার করুন অথবা Pathao API সেটআপ করুন।' },
        { status: 400 }
      );
    }

    // 3. Update Order in PostgreSQL
    const updatedNotes = order.notes 
      ? `${order.notes} | ${courierDisplayName}: ${trackingCode}`
      : `${courierDisplayName}: ${trackingCode}`;

    await query(
      `UPDATE orders
       SET status = 'shipped',
           courier_name = $1,
           courier_status = 'In Transit / বুকিং সম্পন্ন',
           notes = $2,
           updated_at = NOW()
       WHERE id = $3 AND tenant_id = $4;`,
      [courierDisplayName, updatedNotes, orderId, auth.tenantId]
    );

    return NextResponse.json({
      success: true,
      trackingCode,
      courierName: courierDisplayName,
      status: 'shipped',
      message: `🎉 ${order.customer_name}-এর অর্ডারটি সফলভাবে ${courierDisplayName}-এ বুক করা হয়েছে! ট্র্যাকিং কোড: ${trackingCode}`,
    });
  } catch (error: any) {
    console.error('Courier booking error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
