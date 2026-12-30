import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { verifyAccessToken } from '@/lib/auth';
import { ensureLearningTables, maskPII } from '@/lib/inbox-learning';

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
 * GET /api/knowledge/skills
 * Returns tenant's learned skills and AI style profile.
 */
export async function GET(req: NextRequest) {
  try {
    const auth = await getAuthTenant(req);
    if (!auth) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    await ensureLearningTables();

    const [skillsRes, styleRes] = await Promise.all([
      query(
        `SELECT * FROM ai_learned_skills
         WHERE tenant_id = $1
         ORDER BY is_approved DESC, confidence_score DESC, updated_at DESC;`,
        [auth.tenantId]
      ),
      query(
        `SELECT * FROM ai_style_profiles WHERE tenant_id = $1 LIMIT 1;`,
        [auth.tenantId]
      ),
    ]);

    const skills = skillsRes.rows;
    return NextResponse.json({
      skills,
      styleProfile: styleRes.rows[0] || null,
      stats: {
        total: skills.length,
        approved: skills.filter((s: any) => s.is_approved).length,
        pending: skills.filter((s: any) => !s.is_approved).length,
      },
    });
  } catch (error: any) {
    console.error('GET /api/knowledge/skills error:', error);
    return NextResponse.json(
      { error: error.message || 'স্কিল লোড করতে সমস্যা হয়েছে।' },
      { status: 500 }
    );
  }
}

/**
 * PATCH /api/knowledge/skills
 * Approve/pause or edit a learned skill.
 */
export async function PATCH(req: NextRequest) {
  try {
    const auth = await getAuthTenant(req);
    if (!auth) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    await ensureLearningTables();

    const body = await req.json();
    const { id } = body;
    if (!id) {
      return NextResponse.json({ error: 'Skill ID is required' }, { status: 400 });
    }

    const existing = await query(
      `SELECT * FROM ai_learned_skills WHERE id = $1 AND tenant_id = $2 LIMIT 1;`,
      [id, auth.tenantId]
    );
    if (existing.rows.length === 0) {
      return NextResponse.json({ error: 'স্কিলটি খুঁজে পাওয়া যায়নি।' }, { status: 404 });
    }
    const row = existing.rows[0];

    const isApproved =
      typeof body.is_approved === 'boolean' ? body.is_approved : row.is_approved;
    const skillName =
      body.skill_name !== undefined ? String(body.skill_name).trim().slice(0, 255) : row.skill_name;
    const triggerIntent =
      body.trigger_intent !== undefined ? maskPII(String(body.trigger_intent).trim()) : row.trigger_intent;
    const instructionPrompt =
      body.instruction_prompt !== undefined
        ? maskPII(String(body.instruction_prompt).trim())
        : row.instruction_prompt;
    const category =
      body.category !== undefined ? String(body.category).trim().slice(0, 100) : row.category;

    const updRes = await query(
      `UPDATE ai_learned_skills
       SET is_approved = $1,
           skill_name = $2,
           trigger_intent = $3,
           instruction_prompt = $4,
           category = $5,
           updated_at = NOW()
       WHERE id = $6 AND tenant_id = $7
       RETURNING *;`,
      [isApproved, skillName, triggerIntent, instructionPrompt, category, id, auth.tenantId]
    );

    return NextResponse.json({
      success: true,
      skill: updRes.rows[0],
    });
  } catch (error: any) {
    console.error('PATCH /api/knowledge/skills error:', error);
    return NextResponse.json(
      { error: error.message || 'স্কিল আপডেট করতে সমস্যা হয়েছে।' },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/knowledge/skills?id=...
 */
export async function DELETE(req: NextRequest) {
  try {
    const auth = await getAuthTenant(req);
    if (!auth) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    await ensureLearningTables();

    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');
    if (!id) {
      return NextResponse.json({ error: 'Skill ID is required' }, { status: 400 });
    }

    const delRes = await query(
      `DELETE FROM ai_learned_skills WHERE id = $1 AND tenant_id = $2 RETURNING id;`,
      [id, auth.tenantId]
    );
    if (delRes.rows.length === 0) {
      return NextResponse.json({ error: 'স্কিলটি খুঁজে পাওয়া যায়নি।' }, { status: 404 });
    }

    return NextResponse.json({ success: true, deletedId: delRes.rows[0].id });
  } catch (error: any) {
    console.error('DELETE /api/knowledge/skills error:', error);
    return NextResponse.json(
      { error: error.message || 'স্কিল মুছে ফেলতে সমস্যা হয়েছে।' },
      { status: 500 }
    );
  }
}
