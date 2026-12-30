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
 * POST /api/content/generate
 * Generates Facebook post / ad copy using Gemini based on store knowledge + optional product.
 * Strictly returns real errors (never returns canned/fake fallback copy).
 */
export async function POST(req: NextRequest) {
  try {
    const auth = await getAuthTenant(req);
    if (!auth) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return NextResponse.json(
        { error: 'GEMINI_API_KEY কনফিগার করা নেই। দয়া করে অ্যাডমিনের সাথে যোগাযোগ করুন।' },
        { status: 502 }
      );
    }

    const body = await req.json();
    const {
      productId,
      topic = '',
      postType = 'regular',
      tone = 'friendly',
      cta = 'inbox',
      language = 'bn',
    } = body;

    if (!productId && !String(topic).trim()) {
      return NextResponse.json(
        { error: 'AI কন্টেন্ট তৈরির জন্য একটি প্রোডাক্ট নির্বাচন করুন অথবা বিষয়/অফার লিখুন।' },
        { status: 400 }
      );
    }

    // Load tenant info
    const tenantRes = await query(
      `SELECT name, about_shop, support_phone, delivery_inside_dhaka, delivery_outside_dhaka
       FROM tenants WHERE id = $1 LIMIT 1;`,
      [auth.tenantId]
    );
    const shop = tenantRes.rows[0] || { name: 'আমাদের পেজ' };

    // Optional product info
    let product: any = null;
    if (productId) {
      const prodRes = await query(
        `SELECT id, title, price, category, description, rag_knowledge, image_url
         FROM products
         WHERE id = $1 AND tenant_id = $2
         LIMIT 1;`,
        [productId, auth.tenantId]
      );
      if (prodRes.rows.length > 0) {
        product = prodRes.rows[0];
      }
    }

    const toneMap: Record<string, string> = {
      friendly: 'বন্ধুত্বপূর্ণ, ভদ্র ও আন্তরিক',
      urgent: 'অফার ও জরুরি কল-টু-অ্যাকশনসহ আকর্ষণীয়',
      professional: 'পেশাদার, বিশ্বাসযোগ্য ও তথ্যনির্ভর',
      storytelling: 'গল্পের মতো আবেগপূর্ণ ও অভিভাবক/গ্রাহক-বান্ধব',
    };

    const ctaMap: Record<string, string> = {
      inbox: 'অর্ডার করতে বা বিস্তারিত জানতে এখনই পেজে ইনবক্স করুন।',
      comment: 'প্রাইস জানতে কমেন্টে "PP" লিখুন অথবা ইনবক্স করুন।',
      call: shop.support_phone
        ? `অর্ডার করতে ইনবক্স করুন অথবা কল/WhatsApp করুন: ${shop.support_phone}`
        : 'অর্ডার করতে এখনই ইনবক্স করুন।',
    };

    const systemPrompt = `তুমি "${shop.name}"-এর একজন অভিজ্ঞ সোশ্যাল মিডিয়া কপিরাইটার।
দোকানের তথ্য: ${shop.about_shop || 'একটি বিশ্বস্ত অনলাইন শপ'}
ডেলিভারি চার্জ: ঢাকায় ৳${shop.delivery_inside_dhaka || 70}, ঢাকার বাইরে ৳${shop.delivery_outside_dhaka || 130}
ভাষা: ${language === 'en' ? 'ইংরেজি' : language === 'banglish' ? 'সহজ বাংলিশ' : 'প্রমিত ও সাবলীল বাংলা'}
পোস্টের ধরন: ${postType === 'ad' ? 'Facebook Ad Post (শক্তিশালী হুক, মূল সুবিধা, স্পষ্ট CTA)' : 'Facebook Page Organic Post'}
টোন: ${toneMap[tone] || toneMap.friendly}
CTA নির্দেশনা: ${ctaMap[cta] || ctaMap.inbox}

শুধুমাত্র সরাসরি ফেসবুকে পোস্ট করার উপযোগী চূড়ান্ত ক্যাপশনটি লেখো (কোনো ভূমিকা, কোটেশন বা অতিরিক্ত ব্যাখ্যা নয়)। উপযুক্ত ইমোজি ও শেষে ৪-৬টি প্রাসঙ্গিক হ্যাশট্যাগ যুক্ত করো।`;

    const userPromptParts: string[] = [];
    if (product) {
      userPromptParts.push(`প্রোডাক্টের নাম: ${product.title}`);
      userPromptParts.push(`দাম: ৳${product.price}`);
      if (product.category) userPromptParts.push(`ক্যাটাগরি: ${product.category}`);
      if (product.description) userPromptParts.push(`বিবরণ: ${product.description}`);
      if (product.rag_knowledge) userPromptParts.push(`অতিরিক্ত তথ্য: ${product.rag_knowledge.slice(0, 800)}`);
    }
    if (String(topic).trim()) {
      userPromptParts.push(`বিশেষ নির্দেশনা / অফার / বিষয়: ${String(topic).trim()}`);
    }

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`;
    const geminiRes = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [{ text: `${systemPrompt}\n\n---\n${userPromptParts.join('\n')}` }],
          },
        ],
        generationConfig: {
          temperature: 0.7,
          maxOutputTokens: 900,
        },
      }),
    });

    const data = await geminiRes.json().catch(() => ({}));
    if (!geminiRes.ok || !data?.candidates?.[0]?.content?.parts?.[0]?.text) {
      const errMsg = data?.error?.message || `Gemini API error (${geminiRes.status})`;
      console.error('Content generate Gemini error:', errMsg);
      return NextResponse.json(
        { error: `AI কন্টেন্ট তৈরি করতে ব্যর্থ হয়েছে: ${errMsg}` },
        { status: 502 }
      );
    }

    const generatedText = data.candidates[0].content.parts[0].text.trim();
    const suggestedTitle = product
      ? `${product.title}${postType === 'ad' ? ' (Ad Post)' : ''}`
      : String(topic).trim().slice(0, 80);

    return NextResponse.json({
      success: true,
      content: generatedText,
      suggestedTitle,
      suggestedImageUrl: product?.image_url || null,
      productTitle: product?.title || null,
    });
  } catch (error: any) {
    console.error('POST /api/content/generate error:', error);
    return NextResponse.json(
      { error: error.message || 'AI কন্টেন্ট তৈরির সময় ত্রুটি ঘটেছে।' },
      { status: 500 }
    );
  }
}
