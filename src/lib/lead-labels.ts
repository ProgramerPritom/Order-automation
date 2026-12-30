import { query } from './db';

export type LeadStage = 'none' | 'intake' | 'qualified' | 'follow_up' | 'converted';

export interface MetaLabel {
  id: string;
  name: string;
}

export const VALID_LEAD_STAGES: LeadStage[] = [
  'none',
  'intake',
  'qualified',
  'follow_up',
  'converted',
];

let columnsEnsured = false;

/**
 * Safely adds lead_stage and fb_labels columns to conversations table if not already present.
 */
export async function ensureConversationLeadColumns(): Promise<void> {
  if (columnsEnsured) return;

  await query(`
    ALTER TABLE conversations
    ADD COLUMN IF NOT EXISTS lead_stage VARCHAR(30) NOT NULL DEFAULT 'none',
    ADD COLUMN IF NOT EXISTS fb_labels JSONB NOT NULL DEFAULT '[]'::jsonb;
  `);

  await query(`
    CREATE INDEX IF NOT EXISTS idx_conversations_tenant_lead_stage
    ON conversations (tenant_id, lead_stage);
  `);

  columnsEnsured = true;
}

/**
 * Maps Meta Business Suite custom label names into normalized CRM lead stages.
 */
export function inferLeadStageFromMetaLabels(labels: MetaLabel[]): LeadStage {
  if (!Array.isArray(labels) || labels.length === 0) return 'none';

  const names = labels.map((l) => (l?.name || '').toLowerCase());

  if (names.some((n) => /(converted|ordered|order\s*confirm|paid|completed|done|অর্ডার)/.test(n))) {
    return 'converted';
  }
  if (names.some((n) => /(qualified|hot|vip|ready|কোয়ালিফাইড|আগ্রহী)/.test(n))) {
    return 'qualified';
  }
  if (names.some((n) => /(follow[\s\-_]*up|followup|pending|remind|ফলো\s*আপ|ফলোআপ)/.test(n))) {
    return 'follow_up';
  }
  if (names.some((n) => /(intake|new\s*lead|new|ইনটেক|নতুন)/.test(n))) {
    return 'intake';
  }

  return 'none';
}

export function normalizeLeadStage(stage?: string | null): LeadStage {
  const s = (stage || '').trim().toLowerCase() as LeadStage;
  return VALID_LEAD_STAGES.includes(s) ? s : 'none';
}
