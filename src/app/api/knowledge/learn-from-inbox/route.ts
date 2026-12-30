import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { verifyAccessToken } from '@/lib/auth';
import {
  ensureLearningTables,
  filterValidConversations,
  maskPII,
} from '@/lib/inbox-learning';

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
 * POST /api/knowledge/learn-from-inbox
 * Analyzes valid/order-confirmed past inbox conversations (with PII masked),
 * extracts merchant communication style + reusable sales skills via Gemini,
 * and saves them into ai_style_profiles & ai_learned_skills (pending merchant approval).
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
        { error: 'GEMINI_API_KEY কনফিগার করা নেই।' },
        { status: 502 }
      );
    }

    await ensureLearningTables();

    // 1. Load orders phones so we prioritize order-confirmed conversations
    const ordersRes = await query(
      `SELECT customer_phone FROM orders WHERE tenant_id = $1 AND customer_phone IS NOT NULL;`,
      [auth.tenantId]
    );
    const orderPhones = new Set<string>(
      ordersRes.rows
        .map((r: any) => String(r.customer_phone || '').replace(/\D/g, '').slice(-10))
        .filter((p: string) => p.length >= 10)
    );

    // 2. Load recent conversations & their messages
    const convRes = await query(
      `SELECT c.id, c.customer_phone, c.customer_identifier,
              COALESCE(
                json_agg(
                  json_build_object(
                    'sender_type', m.sender_type,
                    'content', m.content,
                    'created_at', m.created_at
                  ) ORDER BY m.created_at ASC
                ) FILTER (WHERE m.id IS NOT NULL), '[]'
              ) AS messages
       FROM conversations c
       LEFT JOIN messages m ON c.id = m.conversation_id
       WHERE c.tenant_id = $1
       GROUP BY c.id
       ORDER BY c.updated_at DESC
       LIMIT 60;`,
      [auth.tenantId]
    );

    const validConvs = filterValidConversations(convRes.rows, orderPhones);

    if (validConvs.length === 0) {
      return NextResponse.json(
        {
          error:
            'শেখার মতো পর্যাপ্ত ভ্যালিড ইনবক্স কনভারসেশন পাওয়া যায়নি। আগে "Live Inbox" থেকে ফেসবুক সিঙ্ক করে অন্তত কিছু বাস্তব প্রশ্ন-উত্তর বা অর্ডার কনফার্মড চ্যাট নিয়ে আসুন।',
        },
        { status: 400 }
      );
    }

    // Take top 20 highest-signal conversations for analysis
    const batch = validConvs.slice(0, 20);
    const orderConfirmedCount = batch.filter((c) => c.isOrderConfirmed).length;

    const transcriptsText = batch
      .map(
        (c, idx) =>
          `--- Conversation #${idx + 1} (${c.isOrderConfirmed ? 'ORDER CONFIRMED' : 'MULTI-TURN Q&A'}) ---\n${c.transcript}`
      )
      .join('\n\n');

    const prompt = `তুমি একজন দক্ষ AI Sales Trainer। নিচে একটি ই-কমার্স মার্চেন্টের ইনবক্সের বাস্তব (PII-মাস্ক করা) কনভারসেশন দেওয়া হলো।
এগুলো গভীরভাবে বিশ্লেষণ করে শুধুই valid JSON আকারে নিচের স্ট্রাকচারে আউটপুট দাও (কোনো markdown backtick বা অতিরিক্ত কথা নয়):

{
  "style_profile": {
    "greeting_style": "মার্চেন্ট কীভাবে কথা শুরু করে (যেমন: আসসালামু আলাইকুম ভাইয়া/আপু!)",
    "tone_summary": "মার্চেন্টের কথা বলার মূল ভঙ্গি সংক্ষেপে",
    "language_mix": "বাংলা / বাংলিশ / ইংরেজির মিশ্রণ কেমন",
    "emoji_style": "কী ধরনের ইমোজি ও কতটুকু ব্যবহার করে",
    "closing_style": "কীভাবে অর্ডার ক্লোজ করতে নাম, ফোন ও ঠিকানা চায়",
    "do_rules": ["নিয়ম ১", "নিয়ম ২"],
    "avoid_rules": ["যা এড়িয়ে চলে ১", "যা এড়িয়ে চলে ২"]
  },
  "skills": [
    {
      "skill_name": "সংক্ষিপ্ত ও স্পষ্ট স্কিলের নাম (যেমন: Price Inquiry Handling)",
      "category": "pricing | delivery | objection | product_info | order_closing | greeting | follow_up",
      "trigger_intent": "কখন এই স্কিলটি ব্যবহার করবে",
      "instruction_prompt": "মার্চেন্টের স্টাইলে কীভাবে উত্তর দেবে তার সুনির্দিষ্ট নির্দেশনা",
      "example_pairs": [
        { "customer": "মাস্ক করা কাস্টমার প্রশ্ন", "reply": "মার্চেন্টের স্টাইলে সেরা উত্তর" }
      ],
      "confidence_score": 85
    }
  ]
}

নিয়মাবলি:
- কনভারসেশন থেকে ৩ থেকে ৭টি সবচেয়ে গুরুত্বপূর্ণ ও কার্যকরী সেলস স্কিল তৈরি করো।
- কোনো আসল ফোন নম্বর, ইমেইল বা ঠিকানা লিখবে না।
- যা শুধু কনভারসেশনে সত্যিই দেখা গেছে তার ওপর ভিত্তি করে স্কিল বানাও।

কনভারসেশনসমূহ:
${transcriptsText}`;

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`;
    const geminiRes = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.3,
          maxOutputTokens: 2500,
          responseMimeType: 'application/json',
        },
      }),
    });

    const geminiData = await geminiRes.json().catch(() => ({}));
    const rawText = geminiData?.candidates?.[0]?.content?.parts?.[0]?.text;

    if (!geminiRes.ok || !rawText) {
      const errMsg = geminiData?.error?.message || `Gemini API error (${geminiRes.status})`;
      console.error('Learn from inbox Gemini error:', errMsg);
      return NextResponse.json(
        { error: `ইনবক্স বিশ্লেষণে AI ব্যর্থ হয়েছে: ${errMsg}` },
        { status: 502 }
      );
    }

    let parsed: any;
    try {
      const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
      parsed = JSON.parse(cleaned);
    } catch (parseErr) {
      console.error('Failed to parse Gemini learning JSON:', rawText);
      return NextResponse.json(
        { error: 'AI থেকে সঠিক ফরম্যাটে স্কিল পাওয়া যায়নি। আবার চেষ্টা করুন।' },
        { status: 502 }
      );
    }

    // 3. Upsert Style Profile
    const sp = parsed.style_profile || {};
    await query(
      `INSERT INTO ai_style_profiles (
        tenant_id, greeting_style, tone_summary, language_mix, emoji_style, closing_style,
        do_rules, avoid_rules, analyzed_conversations, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9, NOW())
      ON CONFLICT (tenant_id) DO UPDATE SET
        greeting_style = EXCLUDED.greeting_style,
        tone_summary = EXCLUDED.tone_summary,
        language_mix = EXCLUDED.language_mix,
        emoji_style = EXCLUDED.emoji_style,
        closing_style = EXCLUDED.closing_style,
        do_rules = EXCLUDED.do_rules,
        avoid_rules = EXCLUDED.avoid_rules,
        analyzed_conversations = EXCLUDED.analyzed_conversations,
        updated_at = NOW();`,
      [
        auth.tenantId,
        maskPII(String(sp.greeting_style || '')),
        maskPII(String(sp.tone_summary || '')),
        maskPII(String(sp.language_mix || '')),
        maskPII(String(sp.emoji_style || '')),
        maskPII(String(sp.closing_style || '')),
        JSON.stringify(Array.isArray(sp.do_rules) ? sp.do_rules.map((r: any) => maskPII(String(r))) : []),
        JSON.stringify(Array.isArray(sp.avoid_rules) ? sp.avoid_rules.map((r: any) => maskPII(String(r))) : []),
        batch.length,
      ]
    );

    // 4. Upsert Learned Skills (deduplicated by tenant + LOWER(skill_name))
    const rawSkills = Array.isArray(parsed.skills) ? parsed.skills : [];
    const savedSkills: any[] = [];

    for (const sk of rawSkills) {
      const skillName = String(sk.skill_name || '').trim().slice(0, 255);
      const triggerIntent = maskPII(String(sk.trigger_intent || '').trim());
      const instructionPrompt = maskPII(String(sk.instruction_prompt || '').trim());
      if (!skillName || !instructionPrompt) continue;

      const examplePairs = Array.isArray(sk.example_pairs)
        ? sk.example_pairs
            .filter((ex: any) => ex && ex.customer && ex.reply)
            .slice(0, 3)
            .map((ex: any) => ({
              customer: maskPII(String(ex.customer).trim().slice(0, 250)),
              reply: maskPII(String(ex.reply).trim().slice(0, 350)),
            }))
        : [];

      const confidence = Math.max(0, Math.min(100, Math.round(Number(sk.confidence_score) || 75)));
      const category = String(sk.category || 'sales').trim().slice(0, 100);

      const upRes = await query(
        `INSERT INTO ai_learned_skills (
          tenant_id, skill_name, category, trigger_intent, instruction_prompt,
          example_pairs, confidence_score, is_approved, source_conv_count, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, FALSE, $8, NOW())
        ON CONFLICT (tenant_id, LOWER(skill_name)) DO UPDATE SET
          category = EXCLUDED.category,
          trigger_intent = EXCLUDED.trigger_intent,
          instruction_prompt = EXCLUDED.instruction_prompt,
          example_pairs = EXCLUDED.example_pairs,
          confidence_score = EXCLUDED.confidence_score,
          source_conv_count = EXCLUDED.source_conv_count,
          updated_at = NOW()
        RETURNING *;`,
        [
          auth.tenantId,
          skillName,
          category,
          triggerIntent || skillName,
          instructionPrompt,
          JSON.stringify(examplePairs),
          confidence,
          batch.length,
        ]
      );
      if (upRes.rows[0]) savedSkills.push(upRes.rows[0]);
    }

    return NextResponse.json({
      success: true,
      analyzedConversations: batch.length,
      orderConfirmedCount,
      skillsCreated: savedSkills.length,
      skills: savedSkills,
      styleProfile: sp,
    });
  } catch (error: any) {
    console.error('POST /api/knowledge/learn-from-inbox error:', error);
    return NextResponse.json(
      { error: error.message || 'ইনবক্স বিশ্লেষণের সময় ত্রুটি ঘটেছে।' },
      { status: 500 }
    );
  }
}
