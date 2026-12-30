import { query } from './db';

export interface LearnedExamplePair {
  customer: string;
  reply: string;
}

export interface LearnedSkillRecord {
  id: string;
  tenant_id: string;
  skill_name: string;
  category: string;
  trigger_intent: string;
  instruction_prompt: string;
  example_pairs: LearnedExamplePair[];
  confidence_score: number;
  is_approved: boolean;
  source_conv_count: number;
  created_at: string;
  updated_at: string;
}

export interface StyleProfileRecord {
  tenant_id: string;
  greeting_style: string;
  tone_summary: string;
  language_mix: string;
  emoji_style: string;
  closing_style: string;
  do_rules: string[];
  avoid_rules: string[];
  analyzed_conversations: number;
  updated_at: string;
}

let learningTablesReady = false;

/**
 * Ensures ai_learned_skills and ai_style_profiles tables exist.
 */
export async function ensureLearningTables(): Promise<void> {
  if (learningTablesReady) return;

  await query(`
    CREATE TABLE IF NOT EXISTS ai_learned_skills (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id UUID NOT NULL,
      skill_name VARCHAR(255) NOT NULL,
      category VARCHAR(100) NOT NULL DEFAULT 'sales',
      trigger_intent TEXT NOT NULL,
      instruction_prompt TEXT NOT NULL,
      example_pairs JSONB NOT NULL DEFAULT '[]'::jsonb,
      confidence_score INT NOT NULL DEFAULT 75,
      is_approved BOOLEAN NOT NULL DEFAULT FALSE,
      source_conv_count INT NOT NULL DEFAULT 1,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_ai_learned_skills_tenant_name
    ON ai_learned_skills (tenant_id, LOWER(skill_name));
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS ai_style_profiles (
      tenant_id UUID PRIMARY KEY,
      greeting_style TEXT,
      tone_summary TEXT,
      language_mix TEXT,
      emoji_style TEXT,
      closing_style TEXT,
      do_rules JSONB NOT NULL DEFAULT '[]'::jsonb,
      avoid_rules JSONB NOT NULL DEFAULT '[]'::jsonb,
      analyzed_conversations INT NOT NULL DEFAULT 0,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  learningTablesReady = true;
}

/**
 * Masks sensitive customer PII (BD phone numbers, emails, explicit address labels)
 * before sending conversation snippets to Gemini or storing example pairs.
 */
export function maskPII(text: string): string {
  if (!text) return '';
  return text
    // Emails
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '[EMAIL]')
    // Bangladeshi mobile numbers (+8801..., 8801..., 01... with optional spaces/dashes)
    .replace(/(?:\+?88)?[\s\-]?01[3-9](?:[\s\-]?\d){8}\b/g, '[PHONE]')
    // Bengali digit phone numbers (০১...)
    .replace(/০১[৩-৯][\s\-]?[০-৯]{4}[\s\-]?[০-৯]{4}/g, '[PHONE]')
    // Explicit address lines
    .replace(/(?:বাসা|বাড়ি|রোড|ফ্ল্যাট|থানা|ঠিকানা|address)\s*[:\-]\s*[^\n।,]{4,80}/gi, '[ADDRESS]');
}

const NOISE_PATTERNS = [
  /^(?:pp|p|ok|okay|hmm|hm|hi|hello|assalamualaikum|salam|yes|no|👍|❤️|🙂)\.?$/i,
  /replied to a post\. view post/i,
  /you are responding to a user comment/i,
];

export interface RawConversationForLearning {
  id: string;
  customer_phone: string | null;
  customer_identifier: string | null;
  messages: Array<{
    sender_type: string;
    content: string;
    created_at?: string;
  }>;
}

/**
 * Filters raw inbox conversations down to valid, high-signal sales conversations:
 * - Order-confirmed conversations (matching order phones) OR
 * - Multi-turn conversations with real merchant/human replies (>= 4 meaningful messages).
 */
export function filterValidConversations(
  conversations: RawConversationForLearning[],
  orderPhones: Set<string>
): Array<{ id: string; isOrderConfirmed: boolean; transcript: string }> {
  const results: Array<{ id: string; isOrderConfirmed: boolean; transcript: string }> = [];

  for (const conv of conversations) {
    const cleanMsgs = (conv.messages || [])
      .map((m) => ({
        sender_type: m.sender_type,
        content: (m.content || '').trim(),
      }))
      .filter((m) => {
        if (!m.content || m.content.length < 2) return false;
        if (m.content.startsWith('[গ্রাহক পণ্যের ছবি পাঠিয়েছেন')) return false;
        // Skip very long broadcasted ad copy blobs
        if (m.sender_type !== 'customer' && m.content.length > 900) return false;
        if (NOISE_PATTERNS.some((re) => re.test(m.content))) return false;
        return true;
      });

    if (cleanMsgs.length === 0) continue;

    const normalizedPhone = (conv.customer_phone || '').replace(/\D/g, '').slice(-10);
    const hasConfirmedOrder = !!normalizedPhone && orderPhones.has(normalizedPhone);
    const hasMerchantReply = cleanMsgs.some(
      (m) => m.sender_type === 'human_agent' || m.sender_type === 'agent' || m.sender_type === 'ai'
    );
    const hasCustomerMsg = cleanMsgs.some((m) => m.sender_type === 'customer');

    if (!hasCustomerMsg || !hasMerchantReply) continue;
    if (!hasConfirmedOrder && cleanMsgs.length < 4) continue;

    const transcript = cleanMsgs
      .slice(-16)
      .map((m) => {
        const role = m.sender_type === 'customer' ? 'Customer' : 'Merchant';
        return `${role}: ${maskPII(m.content).slice(0, 350)}`;
      })
      .join('\n');

    results.push({
      id: conv.id,
      isOrderConfirmed: hasConfirmedOrder,
      transcript,
    });
  }

  // Prioritize order-confirmed conversations first
  return results.sort((a, b) => Number(b.isOrderConfirmed) - Number(a.isOrderConfirmed));
}

/**
 * Picks up to `limit` most relevant approved skills for the incoming customer message.
 */
export function selectRelevantSkillsForMessage(
  skills: LearnedSkillRecord[],
  messageText: string,
  limit: number = 3
): LearnedSkillRecord[] {
  const approved = skills.filter((s) => s.is_approved);
  if (approved.length <= limit) return approved;

  const msgLower = (messageText || '').toLowerCase();
  const msgTokens = msgLower.split(/[\s,।?!.;:()]+/).filter((t) => t.length >= 2);

  const scored = approved.map((skill) => {
    const haystack = `${skill.skill_name} ${skill.category} ${skill.trigger_intent} ${skill.instruction_prompt}`.toLowerCase();
    let score = skill.confidence_score / 100;
    for (const token of msgTokens) {
      if (haystack.includes(token)) score += 2;
    }
    return { skill, score };
  });

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((s) => s.skill);
}

/**
 * Formats the merchant's learned style profile & approved skills as a prompt block
 * for injection into the live AI sales engine.
 */
export function buildLearnedContextBlock(
  style: StyleProfileRecord | null,
  skills: LearnedSkillRecord[]
): string {
  const sections: string[] = [];

  if (style) {
    const lines: string[] = [];
    if (style.greeting_style) lines.push(`- সম্ভাষণ স্টাইল: ${style.greeting_style}`);
    if (style.tone_summary) lines.push(`- কথা বলার ভঙ্গি: ${style.tone_summary}`);
    if (style.language_mix) lines.push(`- ভাষা: ${style.language_mix}`);
    if (style.emoji_style) lines.push(`- ইমোজি ব্যবহার: ${style.emoji_style}`);
    if (style.closing_style) lines.push(`- অর্ডার ক্লোজিং স্টাইল: ${style.closing_style}`);
    if (Array.isArray(style.do_rules) && style.do_rules.length > 0) {
      lines.push(`- যা অবশ্যই করবে: ${style.do_rules.slice(0, 5).join('; ')}`);
    }
    if (Array.isArray(style.avoid_rules) && style.avoid_rules.length > 0) {
      lines.push(`- যা এড়িয়ে চলবে: ${style.avoid_rules.slice(0, 5).join('; ')}`);
    }
    if (lines.length > 0) {
      sections.push(`[মার্চেন্টের নিজস্ব কথা বলার স্টাইল (Learned Style Profile)]:\n${lines.join('\n')}`);
    }
  }

  if (skills.length > 0) {
    const skillBlocks = skills.map((s, idx) => {
      const exText = Array.isArray(s.example_pairs) && s.example_pairs.length > 0
        ? s.example_pairs
            .slice(0, 2)
            .map((ex) => `  • Customer: "${ex.customer}" -> Reply: "${ex.reply}"`)
            .join('\n')
        : '';
      return `${idx + 1}. **${s.skill_name}** (Intent: ${s.trigger_intent})\n   নির্দেশনা: ${s.instruction_prompt}${exText ? `\n${exText}` : ''}`;
    });
    sections.push(`[ইনবক্স থেকে শেখা অনুমোদিত স্কিলসমূহ (Approved Learned Skills)]:\n${skillBlocks.join('\n\n')}`);
  }

  return sections.join('\n\n');
}
