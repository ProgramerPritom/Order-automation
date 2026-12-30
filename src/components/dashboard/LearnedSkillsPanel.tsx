'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { getSessionToken } from '@/lib/session';
import { toast } from 'sonner';
import { useConfirm } from '@/components/providers/ConfirmProvider';
import {
  Brain,
  Sparkles,
  CheckCircle2,
  PauseCircle,
  Trash2,
  Edit3,
  Loader2,
  X,
  MessageSquareText,
  Save,
  ShieldCheck,
} from 'lucide-react';

interface LearnedSkill {
  id: string;
  skill_name: string;
  category: string;
  trigger_intent: string;
  instruction_prompt: string;
  example_pairs: Array<{ customer: string; reply: string }>;
  confidence_score: number;
  is_approved: boolean;
  source_conv_count: number;
  updated_at: string;
}

interface StyleProfile {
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

export default function LearnedSkillsPanel() {
  const { confirm } = useConfirm();
  const [skills, setSkills] = useState<LearnedSkill[]>([]);
  const [styleProfile, setStyleProfile] = useState<StyleProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [learning, setLearning] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Edit modal state
  const [editingSkill, setEditingSkill] = useState<LearnedSkill | null>(null);
  const [editName, setEditName] = useState('');
  const [editIntent, setEditIntent] = useState('');
  const [editInstruction, setEditInstruction] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const authHeaders = useCallback(() => {
    const token = getSessionToken();
    return {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
  }, []);

  const fetchSkills = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/knowledge/skills', { headers: authHeaders() });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data?.error || 'শেখা স্কিল লোড করতে সমস্যা হয়েছে।');
        return;
      }
      setSkills(Array.isArray(data.skills) ? data.skills : []);
      setStyleProfile(data.styleProfile || null);
    } catch (err: any) {
      toast.error(err?.message || 'নেটওয়ার্ক সমস্যার কারণে স্কিল লোড হয়নি।');
    } finally {
      setLoading(false);
    }
  }, [authHeaders]);

  useEffect(() => {
    fetchSkills();
  }, [fetchSkills]);

  const handleLearnFromInbox = async () => {
    const ok = await confirm({
      title: 'আগের ইনবক্স থেকে AI-কে শেখাবেন?',
      message:
        'সিস্টেম আপনার ভ্যালিড ও অর্ডার-কনফার্মড চ্যাটগুলো (ফোন/ঠিকানা মাস্ক করে) বিশ্লেষণ করে কথা বলার স্টাইল ও সেলস স্কিল তৈরি করবে। আপনি অনুমোদন না দেওয়া পর্যন্ত নতুন স্কিল লাইভ চ্যাটে ব্যবহার হবে না।',
      confirmText: 'হ্যাঁ, বিশ্লেষণ শুরু করুন',
      cancelText: 'বাতিল',
      type: 'info',
    });
    if (!ok) return;

    setLearning(true);
    const toastId = toast.loading('ইনবক্সের কনভারসেশন বিশ্লেষণ করে স্কিল তৈরি হচ্ছে...');
    try {
      const res = await fetch('/api/knowledge/learn-from-inbox', {
        method: 'POST',
        headers: authHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        toast.error(data?.error || 'ইনবক্স বিশ্লেষণ করতে ব্যর্থ হয়েছে।', { id: toastId });
        return;
      }
      toast.success(
        `${data.analyzedConversations}টি চ্যাট বিশ্লেষণ করে ${data.skillsCreated}টি স্কিল তৈরি হয়েছে! অনুমোদন করতে নিচে চেক করুন।`,
        { id: toastId }
      );
      await fetchSkills();
    } catch (err: any) {
      toast.error(err?.message || 'AI সার্ভারে সংযোগ করা যায়নি।', { id: toastId });
    } finally {
      setLearning(false);
    }
  };

  const handleToggleApprove = async (skill: LearnedSkill) => {
    setBusyId(skill.id);
    const nextApproved = !skill.is_approved;
    try {
      const res = await fetch('/api/knowledge/skills', {
        method: 'PATCH',
        headers: authHeaders(),
        body: JSON.stringify({ id: skill.id, is_approved: nextApproved }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data?.error || 'স্ট্যাটাস পরিবর্তন করতে সমস্যা হয়েছে।');
        return;
      }
      setSkills((prev) =>
        prev.map((s) => (s.id === skill.id ? { ...s, is_approved: nextApproved } : s))
      );
      toast.success(
        nextApproved
          ? `"${skill.skill_name}" অনুমোদিত — লাইভ AI এখন এটি ব্যবহার করবে!`
          : `"${skill.skill_name}" পজ করা হয়েছে।`
      );
    } catch (err: any) {
      toast.error(err?.message || 'আপডেট ব্যর্থ হয়েছে।');
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveEdit = async () => {
    if (!editingSkill) return;
    if (!editName.trim() || !editInstruction.trim()) {
      toast.error('স্কিলের নাম ও নির্দেশনা লিখুন।');
      return;
    }

    setSavingEdit(true);
    try {
      const res = await fetch('/api/knowledge/skills', {
        method: 'PATCH',
        headers: authHeaders(),
        body: JSON.stringify({
          id: editingSkill.id,
          skill_name: editName.trim(),
          trigger_intent: editIntent.trim(),
          instruction_prompt: editInstruction.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data?.error || 'স্কিল আপডেট করতে সমস্যা হয়েছে।');
        return;
      }
      setSkills((prev) =>
        prev.map((s) => (s.id === editingSkill.id ? data.skill : s))
      );
      toast.success('স্কিল সফলভাবে আপডেট হয়েছে!');
      setEditingSkill(null);
    } catch (err: any) {
      toast.error(err?.message || 'আপডেট ব্যর্থ হয়েছে।');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDelete = async (skill: LearnedSkill) => {
    const ok = await confirm({
      title: 'স্কিল মুছে ফেলুন',
      message: `আপনি কি নিশ্চিত যে "${skill.skill_name}" স্কিলটি মুছে ফেলতে চান?`,
      confirmText: 'হ্যাঁ, মুছে ফেলুন',
      cancelText: 'বাতিল',
      type: 'danger',
    });
    if (!ok) return;

    setBusyId(skill.id);
    try {
      const res = await fetch(`/api/knowledge/skills?id=${skill.id}`, {
        method: 'DELETE',
        headers: authHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data?.error || 'স্কিল মুছে ফেলতে সমস্যা হয়েছে।');
        return;
      }
      setSkills((prev) => prev.filter((s) => s.id !== skill.id));
      toast.success('স্কিলটি মুছে ফেলা হয়েছে।');
    } catch (err: any) {
      toast.error(err?.message || 'স্কিল মুছে ফেলতে সমস্যা হয়েছে।');
    } finally {
      setBusyId(null);
    }
  };

  const openEdit = (skill: LearnedSkill) => {
    setEditingSkill(skill);
    setEditName(skill.skill_name);
    setEditIntent(skill.trigger_intent);
    setEditInstruction(skill.instruction_prompt);
  };

  const approvedCount = skills.filter((s) => s.is_approved).length;
  const pendingCount = skills.length - approvedCount;

  return (
    <div className="p-6 rounded-3xl bg-white border border-slate-200 shadow-sm space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-violet-50 text-violet-600 flex items-center justify-center shrink-0">
            <Brain className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-extrabold text-slate-900">
              ৫. ইনবক্স থেকে শেখা AI স্কিল ও কথা বলার স্টাইল
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              আগের ভালো ও অর্ডার-কনফার্মড চ্যাটগুলো বিশ্লেষণ করে AI নিজে সেলস স্কিল তৈরি করবে (ফোন/ঠিকানা মাস্ক থাকে)
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleLearnFromInbox}
          disabled={learning}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-bold shadow-md shadow-violet-600/20 disabled:opacity-60 shrink-0"
        >
          {learning ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>বিশ্লেষণ চলছে...</span>
            </>
          ) : (
            <>
              <Sparkles className="w-4 h-4" />
              <span>ইনবক্স থেকে AI শেখান</span>
            </>
          )}
        </button>
      </div>

      {/* Privacy & Review Notice */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-xl bg-indigo-50/70 border border-indigo-100 text-[11px] text-indigo-800">
        <span className="inline-flex items-center gap-1.5 font-semibold">
          <ShieldCheck className="w-4 h-4 text-indigo-600" />
          শুধুমাত্র আপনার <strong>Approve</strong> করা স্কিলগুলোই লাইভ AI সেলস ইঞ্জিন ব্যবহার করবে।
        </span>
        <span className="font-bold">
          মোট: {skills.length} • অনুমোদিত: {approvedCount} • পেন্ডিং: {pendingCount}
        </span>
      </div>

      {/* Style Profile Card */}
      {styleProfile && (
        <div className="p-4 rounded-2xl bg-gradient-to-br from-violet-50 to-indigo-50 border border-violet-200/70 space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-extrabold text-violet-900">
              আপনার কথা বলার স্টাইল প্রোফাইল
            </h3>
            <span className="text-[10px] font-bold text-violet-700 bg-white px-2.5 py-0.5 rounded-full border border-violet-200">
              {styleProfile.analyzed_conversations}টি চ্যাট বিশ্লেষিত
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs text-slate-700">
            {styleProfile.greeting_style && (
              <p><strong>সম্ভাষণ:</strong> {styleProfile.greeting_style}</p>
            )}
            {styleProfile.tone_summary && (
              <p><strong>টোন:</strong> {styleProfile.tone_summary}</p>
            )}
            {styleProfile.language_mix && (
              <p><strong>ভাষা:</strong> {styleProfile.language_mix}</p>
            )}
            {styleProfile.closing_style && (
              <p><strong>ক্লোজিং স্টাইল:</strong> {styleProfile.closing_style}</p>
            )}
          </div>
        </div>
      )}

      {/* Skills List */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[1, 2].map((i) => (
            <div key={i} className="h-36 rounded-2xl bg-slate-100 animate-pulse" />
          ))}
        </div>
      ) : skills.length === 0 ? (
        <div className="p-8 rounded-2xl border border-dashed border-slate-300 text-center">
          <MessageSquareText className="w-8 h-8 text-slate-400 mx-auto mb-2" />
          <p className="text-xs font-bold text-slate-700">এখনো কোনো স্কিল শেখানো হয়নি</p>
          <p className="text-[11px] text-slate-500 mt-1">
            উপরের &ldquo;ইনবক্স থেকে AI শেখান&rdquo; বাটনে ক্লিক করে আপনার কনভারসেশন থেকে স্বয়ংক্রিয়ভাবে সেলস স্কিল তৈরি করুন।
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {skills.map((skill) => {
            const isBusy = busyId === skill.id;
            return (
              <div
                key={skill.id}
                className={`p-4 rounded-2xl border transition-all flex flex-col justify-between gap-3 ${
                  skill.is_approved
                    ? 'bg-emerald-50/40 border-emerald-200'
                    : 'bg-slate-50 border-slate-200'
                }`}
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h4 className="text-sm font-extrabold text-slate-900">{skill.skill_name}</h4>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1">
                        <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700 text-[10px] font-bold">
                          {skill.category}
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-600 text-[10px] font-bold">
                          Confidence {skill.confidence_score}%
                        </span>
                        {skill.is_approved ? (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-bold">
                            Active
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full bg-amber-500 text-white text-[10px] font-bold">
                            Pending Review
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <p className="text-[11px] text-slate-600">
                    <strong>কখন ব্যবহার করবে:</strong> {skill.trigger_intent}
                  </p>
                  <p className="text-xs text-slate-800 leading-relaxed bg-white p-2.5 rounded-xl border border-slate-200/80">
                    {skill.instruction_prompt}
                  </p>

                  {Array.isArray(skill.example_pairs) && skill.example_pairs.length > 0 && (
                    <div className="space-y-1">
                      <p className="text-[10px] font-bold text-slate-500 uppercase">উদাহরণ (মাস্ক করা):</p>
                      {skill.example_pairs.slice(0, 2).map((ex, i) => (
                        <div key={i} className="text-[11px] bg-white/80 p-2 rounded-lg border border-slate-100">
                          <p className="text-slate-600"><strong>Q:</strong> {ex.customer}</p>
                          <p className="text-emerald-700"><strong>A:</strong> {ex.reply}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2 pt-2 border-t border-slate-200/70">
                  <button
                    type="button"
                    onClick={() => handleToggleApprove(skill)}
                    disabled={isBusy}
                    className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition-colors disabled:opacity-50 ${
                      skill.is_approved
                        ? 'bg-amber-500 hover:bg-amber-600 text-white'
                        : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                    }`}
                  >
                    {isBusy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : skill.is_approved ? (
                      <PauseCircle className="w-3.5 h-3.5" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    )}
                    <span>{skill.is_approved ? 'পজ করুন' : 'অনুমোদন করুন'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openEdit(skill)}
                    className="p-2 rounded-xl bg-white border border-slate-200 text-slate-600 hover:text-indigo-600"
                    title="এডিট করুন"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(skill)}
                    disabled={isBusy}
                    className="p-2 rounded-xl bg-white border border-slate-200 text-slate-400 hover:text-red-600"
                    title="মুছে ফেলুন"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Edit Modal */}
      {editingSkill && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-900">স্কিল এডিট করুন</h3>
              <button onClick={() => setEditingSkill(null)} className="p-1.5 rounded-lg hover:bg-slate-100">
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">স্কিলের নাম</label>
                <input
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full p-2.5 rounded-xl border border-slate-200 text-xs"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">কখন ব্যবহার করবে (Trigger Intent)</label>
                <input
                  value={editIntent}
                  onChange={(e) => setEditIntent(e.target.value)}
                  className="w-full p-2.5 rounded-xl border border-slate-200 text-xs"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">AI নির্দেশনা</label>
                <textarea
                  rows={4}
                  value={editInstruction}
                  onChange={(e) => setEditInstruction(e.target.value)}
                  className="w-full p-2.5 rounded-xl border border-slate-200 text-xs"
                />
              </div>
            </div>
            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                onClick={() => setEditingSkill(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700"
              >
                বাতিল
              </button>
              <button
                onClick={handleSaveEdit}
                disabled={savingEdit}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold disabled:opacity-60"
              >
                {savingEdit ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                <span>সেভ করুন</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
