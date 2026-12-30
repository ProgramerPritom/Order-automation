'use client';

import React, { useState, useEffect, useRef } from 'react';
import PaginationControl from '@/components/ui/PaginationControl';
import { getSessionToken } from '@/lib/session';
import { toast } from 'sonner';
import { useConfirm } from '@/components/providers/ConfirmProvider';
import {
  MessageSquare,
  Bot,
  User,
  ShieldAlert,
  Send,
  Sparkles,
  Phone,
  CheckCircle2,
  Clock,
  UserCheck,
  Trash2,
  RefreshCw,
} from 'lucide-react';

interface ChatMessage {
  id: string;
  sender_type: 'customer' | 'ai' | 'human_agent';
  content: string;
  created_at: string;
}

interface MetaLabel {
  id: string;
  name: string;
}

type LeadStage = 'none' | 'intake' | 'qualified' | 'follow_up' | 'converted';

interface Conversation {
  id: string;
  customer_name: string;
  customer_phone: string;
  channel_platform: string;
  channel_name: string;
  last_message: string;
  is_human_takeover_active: boolean;
  lead_stage: LeadStage;
  fb_labels: MetaLabel[];
  time: string;
  messages: ChatMessage[];
}

const LEAD_STAGE_META: Record<LeadStage, { label: string; badgeClass: string }> = {
  none: { label: 'Unlabeled', badgeClass: 'bg-slate-100 text-slate-600' },
  intake: { label: 'Intake', badgeClass: 'bg-sky-100 text-sky-700' },
  qualified: { label: 'Qualified', badgeClass: 'bg-emerald-100 text-emerald-700' },
  follow_up: { label: 'Follow Up', badgeClass: 'bg-amber-100 text-amber-800' },
  converted: { label: 'Converted', badgeClass: 'bg-violet-100 text-violet-700' },
};

export default function LiveInboxPage() {
  const { confirm } = useConfirm();
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selectedConv, setSelectedConv] = useState<Conversation | null>(null);
  const [replyText, setReplyText] = useState('');
  const [toggling, setToggling] = useState(false);
  const [sending, setSending] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [loading, setLoading] = useState(true);
  const [activePlatform, setActivePlatform] = useState<'all' | 'facebook' | 'instagram' | 'whatsapp'>('all');
  const [activeLeadStage, setActiveLeadStage] = useState<'all' | LeadStage>('all');
  const [leadStats, setLeadStats] = useState({ all: 0, intake: 0, qualified: 0, follow_up: 0, converted: 0 });
  const [updatingStage, setUpdatingStage] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const handleSyncFacebook = async () => {
    try {
      setSyncing(true);
      const token = getSessionToken();
      const res = await fetch('/api/inbox/sync', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      const data = await res.json();
      if (res.ok && data.success) {
        toast.success(data.message || 'ফেসবুক ইনবক্স সফলভাবে সিঙ্ক হয়েছে!');
        if (data.labelsWarning) {
          toast.info(`লেবেল নোট: ${data.labelsWarning}`);
        }
        await fetchInbox(activePlatform, null, 1, activeLeadStage);
      } else {
        toast.error(data.error || 'সিঙ্ক করতে সমস্যা হয়েছে');
      }
    } catch (e) {
      toast.error('সিঙ্ক করতে সমস্যা হয়েছে');
    } finally {
      setSyncing(false);
    }
  };
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Pagination states
  const [currentPage, setCurrentPage] = useState(1);
  const [cursorStack, setCursorStack] = useState<(string | null)[]>([null]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [totalCount, setTotalCount] = useState(0);
  const pageSize = 15;

  // Auto-scroll to latest message
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [selectedConv?.messages]);

  useEffect(() => {
    setCurrentPage(1);
    setCursorStack([null]);
    fetchInbox(activePlatform, null, 1, activeLeadStage);
  }, [activePlatform, activeLeadStage]);

  const fetchInbox = async (
    platform = activePlatform,
    cursorParam?: string | null,
    targetPage: number = 1,
    leadStage: 'all' | LeadStage = activeLeadStage
  ) => {
    setLoading(true);
    try {
      const token = getSessionToken();
      let url = platform === 'all' ? `/api/inbox?limit=${pageSize}` : `/api/inbox?platform=${platform}&limit=${pageSize}`;
      if (leadStage && leadStage !== 'all') url += `&leadStage=${encodeURIComponent(leadStage)}`;
      if (cursorParam) url += `&cursor=${encodeURIComponent(cursorParam)}`;

      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (data.leadStats) {
        setLeadStats(data.leadStats);
      }
      if (data.conversations && Array.isArray(data.conversations)) {
        const mapped = data.conversations.map((c: any) => {
          const msgs: ChatMessage[] = c.messages || [];
          const lastMsg = msgs.length > 0 ? msgs[msgs.length - 1].content : 'কথোপকথন শুরু হয়েছে';
          return {
            id: c.id,
            customer_name: c.customer_name || 'গ্রাহক',
            customer_phone: c.customer_phone || c.customer_identifier || 'N/A',
            channel_platform: c.channel_platform || 'facebook',
            channel_name: c.channel_name || 'Social Channel',
            last_message: lastMsg,
            is_human_takeover_active: !!c.is_human_takeover_active,
            lead_stage: (c.lead_stage || 'none') as LeadStage,
            fb_labels: Array.isArray(c.fb_labels) ? c.fb_labels : [],
            time: new Date(c.updated_at || Date.now()).toLocaleTimeString('bn-BD', {
              hour: '2-digit',
              minute: '2-digit',
            }),
            messages: msgs,
          };
        });
        setConversations(mapped);
        if (mapped.length > 0) {
          setSelectedConv(mapped[0]);
        } else {
          setSelectedConv(null);
        }
        if (data.pagination) {
          setNextCursor(data.pagination.nextCursor);
          setHasMore(data.pagination.hasMore);
          setTotalCount(data.pagination.totalCount || 0);
        }
        setCurrentPage(targetPage);
      } else {
        setConversations([]);
        setSelectedConv(null);
      }
    } catch (e) {
      console.error('Fetch inbox error:', e);
    } finally {
      setLoading(false);
    }
  };

  const handleNextPage = () => {
    if (!nextCursor || loading) return;
    setCursorStack((prev) => [...prev, nextCursor]);
    fetchInbox(activePlatform, nextCursor, currentPage + 1);
  };

  const handlePrevPage = () => {
    if (currentPage <= 1 || loading) return;
    const prevCursor = cursorStack[currentPage - 2] || null;
    setCursorStack((prev) => prev.slice(0, currentPage - 1));
    fetchInbox(activePlatform, prevCursor, currentPage - 1);
  };

  const handleLeadStageChange = async (conv: Conversation, nextStage: LeadStage) => {
    setUpdatingStage(true);
    try {
      const token = getSessionToken();
      const res = await fetch('/api/inbox/lead-stage', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          conversationId: conv.id,
          leadStage: nextStage,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data?.error || 'লিড স্টেজ পরিবর্তন করতে সমস্যা হয়েছে।');
        return;
      }
      setConversations((prev) =>
        prev.map((c) => (c.id === conv.id ? { ...c, lead_stage: nextStage } : c))
      );
      setSelectedConv((prev) => (prev && prev.id === conv.id ? { ...prev, lead_stage: nextStage } : prev));
      toast.success(`লিড স্টেজ "${LEAD_STAGE_META[nextStage].label}" করা হয়েছে!`);
      await fetchInbox(activePlatform, null, 1, activeLeadStage);
    } catch (err: any) {
      toast.error(err?.message || 'লিড স্টেজ আপডেট ব্যর্থ হয়েছে।');
    } finally {
      setUpdatingStage(false);
    }
  };

  const toggleTakeover = async (conv: Conversation) => {
    setToggling(true);
    const newStatus = !conv.is_human_takeover_active;

    // Optimistic UI update
    setConversations((prev) =>
      prev.map((c) => (c.id === conv.id ? { ...c, is_human_takeover_active: newStatus } : c))
    );
    setSelectedConv((prev) => (prev ? { ...prev, is_human_takeover_active: newStatus } : null));

    try {
      const token = localStorage.getItem('accessToken');
      await fetch('/api/inbox/takeover', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          conversationId: conv.id,
          action: newStatus ? 'takeover' : 'release',
        }),
      });
      toast.info(
        newStatus
          ? 'হিউম্যান টেকওভার চালু: এআই এখন স্বয়ংক্রিয় উত্তর দেবে না'
          : 'এআই অটোমেশন পুনরায় চালু হয়েছে'
      );
    } catch (e) {
      console.error(e);
      toast.error('হিউম্যান টেকওভার পরিবর্তন করতে সমস্যা হয়েছে');
    } finally {
      setToggling(false);
    }
  };

  const handleDeleteConversation = async (convId: string) => {
    const confirmed = await confirm({
      title: 'চ্যাট মুছে ফেলুন',
      message: 'আপনি কি নিশ্চিত যে এই কথোপকথনটি মুছে ফেলতে চান? সমস্ত মেসেজ হিস্টোরি মুছে যাবে।',
      confirmText: 'হ্যাঁ, মুছে ফেলুন',
      cancelText: 'বাতিল',
      type: 'danger',
    });
    if (!confirmed) return;

    setDeleting(true);
    try {
      const token = getSessionToken();
      const res = await fetch(`/api/inbox?id=${convId}`, {
        method: 'DELETE',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (res.ok) {
        setConversations((prev) => prev.filter((c) => c.id !== convId));
        if (selectedConv?.id === convId) {
          setSelectedConv(null);
        }
        toast.success('কথোপকথনটি সফলভাবে মুছে ফেলা হয়েছে');
      } else {
        toast.error('কথোপকথন ডিলিট করতে সমস্যা হয়েছে');
      }
    } catch (e) {
      console.error('Delete conversation error:', e);
      toast.error('কথোপকথন ডিলিট করতে সমস্যা হয়েছে');
    } finally {
      setDeleting(false);
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedConv || !replyText.trim() || sending) return;

    const textToSend = replyText.trim();
    const targetConvId = selectedConv.id;
    const prevLastMessage = selectedConv.last_message;
    const tempId = `temp_${Date.now()}`;

    const tempMessage: ChatMessage = {
      id: tempId,
      sender_type: 'human_agent',
      content: textToSend,
      created_at: new Date().toISOString(),
    };

    const rollbackOptimistic = () => {
      setSelectedConv((prev) =>
        prev && prev.id === targetConvId
          ? {
              ...prev,
              last_message: prevLastMessage,
              messages: (prev.messages || []).filter((m) => m.id !== tempId),
            }
          : prev
      );
      setConversations((prev) =>
        prev.map((c) =>
          c.id === targetConvId
            ? {
                ...c,
                last_message: prevLastMessage,
                messages: (c.messages || []).filter((m) => m.id !== tempId),
              }
            : c
        )
      );
      setReplyText(textToSend);
    };

    setReplyText('');
    setSending(true);

    // Optimistic append (rolled back immediately if the API fails)
    setSelectedConv((prev) =>
      prev && prev.id === targetConvId
        ? { ...prev, last_message: textToSend, messages: [...(prev.messages || []), tempMessage] }
        : prev
    );
    setConversations((prev) =>
      prev.map((c) =>
        c.id === targetConvId
          ? { ...c, last_message: textToSend, messages: [...(c.messages || []), tempMessage] }
          : c
      )
    );

    try {
      const token = getSessionToken();
      const res = await fetch('/api/inbox', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          conversationId: targetConvId,
          messageText: textToSend,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        rollbackOptimistic();
        toast.error(data?.error || 'মেসেজ পাঠাতে সমস্যা হয়েছে');
        return;
      }

      if (data.message) {
        setSelectedConv((prev) =>
          prev && prev.id === targetConvId
            ? {
                ...prev,
                messages: (prev.messages || []).map((m) => (m.id === tempId ? data.message : m)),
              }
            : prev
        );
        setConversations((prev) =>
          prev.map((c) =>
            c.id === targetConvId
              ? {
                  ...c,
                  messages: (c.messages || []).map((m) => (m.id === tempId ? data.message : m)),
                }
              : c
          )
        );
      }
    } catch (err: any) {
      console.error('Failed to send live message:', err);
      rollbackOptimistic();
      toast.error(err?.message || 'মেসেজ পাঠাতে সমস্যা হয়েছে');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-6 w-full">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-700 text-xs font-bold mb-2">
            <Sparkles className="w-3.5 h-3.5 text-amber-500" />
            <span>Unified Omnichannel Inbox</span>
          </div>
          <h1 className="text-2xl font-black text-slate-900">লাইভ ইনবক্স ও হিউম্যান টেকওভার</h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            গ্রাহকদের সাথে রিয়েল-টাইম চ্যাট দেখুন এবং প্রয়োজন হলে ১ ক্লিকে এআই মিউট করে নিজে কথা বলুন
          </p>
        </div>

        {/* Platform Switcher Tabs */}
        <div className="flex items-center gap-1.5 bg-slate-100 p-1.5 rounded-2xl border border-slate-200 shadow-sm w-fit self-start sm:self-auto">
          <button
            onClick={() => setActivePlatform('all')}
            className={`px-4 py-2 rounded-xl font-bold text-xs transition-all border ${
              activePlatform === 'all'
                ? 'bg-white text-indigo-600 border-slate-200/90 shadow-sm'
                : 'text-slate-600 border-transparent hover:text-slate-900 hover:bg-white/60 hover:border-slate-200/50'
            }`}
          >
            সকল মেসেজ
          </button>
          <button
            onClick={() => setActivePlatform('facebook')}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl font-bold text-xs transition-all border ${
              activePlatform === 'facebook'
                ? 'bg-blue-600 text-white border-blue-500 shadow-sm shadow-blue-500/20'
                : 'text-slate-600 border-transparent hover:text-blue-600 hover:bg-white/60 hover:border-blue-200'
            }`}
          >
            <span className="font-bold">f</span>
            <span>মেসেঞ্জার</span>
          </button>
          <button
            onClick={() => setActivePlatform('instagram')}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl font-bold text-xs transition-all border ${
              activePlatform === 'instagram'
                ? 'bg-gradient-to-r from-purple-600 to-pink-600 text-white border-pink-400 shadow-sm shadow-pink-500/20'
                : 'text-slate-600 border-transparent hover:text-pink-600 hover:bg-white/60 hover:border-pink-200'
            }`}
          >
            <span>📸</span>
            <span>ইনস্টাগ্রাম</span>
          </button>
          <button
            onClick={() => setActivePlatform('whatsapp')}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl font-bold text-xs transition-all border ${
              activePlatform === 'whatsapp'
                ? 'bg-emerald-600 text-white border-emerald-500 shadow-sm shadow-emerald-500/20'
                : 'text-slate-600 border-transparent hover:text-emerald-600 hover:bg-white/60 hover:border-emerald-200'
            }`}
          >
            <span>💬</span>
            <span>হোয়াটসঅ্যাপ</span>
          </button>
        </div>
      </div>

      {/* Main Grid: Chat List + Active Thread (Viewport-Adaptive Height) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-0 h-[calc(100vh-210px)] min-h-[500px] bg-white rounded-3xl border border-slate-200/80 shadow-sm overflow-hidden">
        {/* Conversations List (4 cols) */}
        <div className="lg:col-span-4 border-r border-slate-200 flex flex-col h-full overflow-hidden">
          <div className="p-4 border-b border-slate-100 bg-slate-50/70 flex items-center justify-between shrink-0">
            <h3 className="font-extrabold text-xs text-slate-900 uppercase tracking-wider">
              {activePlatform === 'all'
                ? 'সকল ইনবক্স চ্যাট'
                : activePlatform === 'facebook'
                ? 'ফেসবুক মেসেঞ্জার'
                : activePlatform === 'instagram'
                ? 'ইনস্টাগ্রাম ডিএম'
                : 'হোয়াটসঅ্যাপ চ্যাট'}{' '}
              ({loading ? '...' : conversations.length})
            </h3>
            <div className="flex items-center gap-2">
              <button
                onClick={handleSyncFacebook}
                disabled={syncing}
                title="ফেসবুক পেজ থেকে সব লাইভ কাস্টমার চ্যাট সিঙ্ক করুন"
                className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 hover:text-emerald-800 bg-emerald-50 hover:bg-emerald-100 px-2.5 py-1 rounded-lg border border-emerald-300 transition-all shadow-sm disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className={`w-3 h-3 ${syncing ? 'animate-spin' : ''}`} />
                <span>{syncing ? 'সিঙ্ক হচ্ছে...' : 'ফেসবুক সিঙ্ক'}</span>
              </button>
              <button
                onClick={() => fetchInbox(activePlatform)}
                className="text-[11px] font-bold text-indigo-600 hover:text-indigo-800"
              >
                রিফ্রেশ
              </button>
            </div>
          </div>

          {/* Lead Stage Filter Pills (Synced from Meta Business Suite) */}
          <div className="px-3 py-2 border-b border-slate-100 bg-white flex flex-wrap gap-1.5 shrink-0">
            {(
              [
                { id: 'all', label: `সব (${leadStats.all})` },
                { id: 'qualified', label: `Qualified (${leadStats.qualified})` },
                { id: 'follow_up', label: `Follow Up (${leadStats.follow_up})` },
                { id: 'intake', label: `Intake (${leadStats.intake})` },
                { id: 'converted', label: `Converted (${leadStats.converted})` },
              ] as { id: 'all' | LeadStage; label: string }[]
            ).map((stageTab) => (
              <button
                key={stageTab.id}
                onClick={() => setActiveLeadStage(stageTab.id)}
                className={`px-2 py-1 rounded-lg text-[10px] font-bold transition-all border ${
                  activeLeadStage === stageTab.id
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {stageTab.label}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
            {loading && (
              <div className="p-4 space-y-3">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="p-3 rounded-2xl bg-slate-50 animate-pulse space-y-2">
                    <div className="h-3 bg-slate-200 rounded w-1/3" />
                    <div className="h-3.5 bg-slate-200 rounded w-full" />
                    <div className="h-2.5 bg-slate-200 rounded w-1/4" />
                  </div>
                ))}
              </div>
            )}

            {!loading &&
              conversations.map((conv) => {
                const isSelected = selectedConv?.id === conv.id;
                return (
                  <div
                    key={conv.id}
                    onClick={() => setSelectedConv(conv)}
                    className={`p-4 cursor-pointer transition-colors ${
                      isSelected ? 'bg-indigo-50/70 border-l-4 border-indigo-600' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-bold text-xs text-slate-900">{conv.customer_name}</span>
                      <span className="text-[10px] text-slate-400">{conv.time}</span>
                    </div>
                    <p className="text-xs text-slate-600 line-clamp-1 mb-2">{conv.last_message}</p>

                    {(conv.lead_stage !== 'none' || (conv.fb_labels && conv.fb_labels.length > 0)) && (
                      <div className="flex flex-wrap gap-1 mb-2">
                        {conv.lead_stage !== 'none' && (
                          <span className={`px-1.5 py-0.5 rounded-full text-[9px] font-extrabold ${LEAD_STAGE_META[conv.lead_stage]?.badgeClass || 'bg-slate-100 text-slate-600'}`}>
                            {LEAD_STAGE_META[conv.lead_stage]?.label}
                          </span>
                        )}
                        {(conv.fb_labels || []).slice(0, 2).map((lbl) => (
                          <span
                            key={lbl.id || lbl.name}
                            className="px-1.5 py-0.5 rounded-full bg-blue-50 border border-blue-200 text-blue-700 text-[9px] font-bold"
                          >
                            {lbl.name}
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="flex items-center justify-between text-[10px]">
                      <span
                        className={`px-1.5 py-0.5 rounded font-bold ${
                          conv.channel_platform === 'facebook'
                            ? 'bg-blue-50 text-blue-700'
                            : conv.channel_platform === 'instagram'
                            ? 'bg-pink-50 text-pink-700'
                            : 'bg-emerald-50 text-emerald-700'
                        }`}
                      >
                        {conv.channel_platform.toUpperCase()}
                      </span>
                      {conv.is_human_takeover_active ? (
                        <span className="px-2 py-0.5 rounded-full font-bold bg-amber-100 text-amber-800">
                          Human Takeover
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full font-bold bg-emerald-50 text-emerald-700">
                          AI Active
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}

            {conversations.length === 0 && !loading && (
              <div className="p-8 text-center text-slate-400 text-xs flex flex-col items-center justify-center h-full">
                <MessageSquare className="w-8 h-8 mx-auto text-slate-300 mb-2" />
                <p className="font-bold text-slate-700">এখনো কোনো ইনবক্স মেসেজ নেই</p>
                <p className="text-[11px] text-slate-400 mt-1 max-w-[200px] leading-relaxed">
                  ফেসবুক বা হোয়াটসঅ্যাপে কেউ মেসেজ দিলে সাথে সাথে এখানে লাইভ চ্যাট দেখা যাবে।
                </p>
              </div>
            )}
          </div>

          {/* Cursor Pagination Controls */}
          <div className="shrink-0 border-t border-slate-100">
            <PaginationControl
              currentPage={currentPage}
              pageSize={pageSize}
              totalCount={totalCount}
              hasMore={hasMore}
              onNextPage={handleNextPage}
              onPrevPage={handlePrevPage}
              loading={loading}
              itemLabel="চ্যাট"
            />
          </div>
        </div>

        {/* Active Conversation Thread (8 cols) */}
        {selectedConv ? (
          <div className="lg:col-span-8 flex flex-col justify-between h-full bg-slate-50/30 overflow-hidden">
            {/* Thread Header */}
            <div className="p-4 bg-white border-b border-slate-200 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-indigo-600/10 text-indigo-600 flex items-center justify-center font-bold">
                  <User className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-extrabold text-sm text-slate-900">{selectedConv.customer_name}</h3>
                  <p className="text-[11px] text-slate-500 font-mono">
                    {selectedConv.customer_phone} • {selectedConv.channel_name}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {/* Lead Stage Selector */}
                <select
                  value={selectedConv.lead_stage || 'none'}
                  disabled={updatingStage}
                  onChange={(e) => handleLeadStageChange(selectedConv, e.target.value as LeadStage)}
                  className="px-2.5 py-2 rounded-xl border border-slate-200 bg-white text-[11px] font-bold text-slate-700 disabled:opacity-60"
                  title="লিড স্টেজ পরিবর্তন করুন"
                >
                  <option value="none">Stage: None</option>
                  <option value="intake">Intake</option>
                  <option value="qualified">Qualified</option>
                  <option value="follow_up">Follow Up</option>
                  <option value="converted">Converted</option>
                </select>

                {/* Delete Conversation Button */}
                <button
                  onClick={() => handleDeleteConversation(selectedConv.id)}
                  disabled={deleting}
                  className="p-2.5 rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50 border border-slate-200 transition-all"
                  title="এই চ্যাটটি মুছে ফেলুন"
                >
                  <Trash2 className="w-4 h-4" />
                </button>

                {/* Human Takeover Action Button */}
                <button
                  onClick={() => toggleTakeover(selectedConv)}
                  disabled={toggling}
                  className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 ${
                    selectedConv.is_human_takeover_active
                      ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-md'
                      : 'bg-amber-500 hover:bg-amber-600 text-white shadow-md'
                  }`}
                >
                  {selectedConv.is_human_takeover_active ? (
                    <>
                      <Bot className="w-4 h-4" />
                      <span>Resume AI (এআই আবার চালু করুন)</span>
                    </>
                  ) : (
                    <>
                      <ShieldAlert className="w-4 h-4" />
                      <span>Take Over Chat (২৪ ঘণ্টার জন্য বট মিউট করুন)</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Takeover Notice Banner */}
            {selectedConv.is_human_takeover_active && (
              <div className="px-4 py-2 bg-amber-50 border-b border-amber-200 text-xs text-amber-800 flex items-center gap-2 shrink-0">
                <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0" />
                <span>
                  <strong>হিউম্যান টেকওভার সক্রিয়:</strong> এআই এই গ্রাহকের জন্য মিউট আছে। আপনি নিচে সরাসরি বাংলায় উত্তর পাঠাতে পারেন।
                </span>
              </div>
            )}

            {/* Messages Area (Real Multi-Turn Messages) */}
            <div className="flex-1 p-4 sm:p-6 overflow-y-auto space-y-4">
              {selectedConv.messages && selectedConv.messages.length > 0 ? (
                <>
                  {selectedConv.messages.map((msg) => {
                    const isCustomer = msg.sender_type === 'customer';
                    const isHuman = msg.sender_type === 'human_agent';
                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${isCustomer ? 'items-start' : 'items-end ml-auto'} max-w-md`}
                      >
                        <div
                          className={`p-4 rounded-2xl text-xs leading-relaxed shadow-xs ${
                            isCustomer
                              ? 'bg-white text-slate-800 rounded-tl-none border border-slate-200'
                              : isHuman
                              ? 'bg-emerald-600 text-white rounded-tr-none'
                              : 'bg-indigo-600 text-white rounded-tr-none'
                          }`}
                        >
                          {msg.content}
                        </div>
                        <div className="flex items-center gap-1 text-[10px] text-slate-400 mt-1 px-1">
                          {!isCustomer && (
                            isHuman ? <UserCheck className="w-3 h-3 text-emerald-600" /> : <Bot className="w-3 h-3 text-indigo-500" />
                          )}
                          <span>
                            {isCustomer ? 'Customer' : isHuman ? 'Human Agent (You)' : 'AI Sales Agent'} •{' '}
                            {new Date(msg.created_at).toLocaleTimeString('bn-BD', {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                  <div ref={messagesEndRef} />
                </>
              ) : (
                <div className="p-8 text-center text-slate-400 text-xs flex flex-col items-center justify-center">
                  <p>এই কথোপকথনে কোনো বার্তা রেকর্ড নেই</p>
                </div>
              )}
            </div>

            {/* Input Bar (Pinned at bottom, always visible) */}
            <div className="p-3 sm:p-4 bg-white border-t border-slate-200 shrink-0">
              <form onSubmit={handleSendReply} className="flex items-center gap-2">
                <input
                  type="text"
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder={
                    selectedConv.is_human_takeover_active
                      ? 'সরাসরি বাংলায় উত্তর লিখুন...'
                      : 'নিজে মেসেজ পাঠাতে আগে টেকওভার বাটনে ক্লিক করুন...'
                  }
                  disabled={!selectedConv.is_human_takeover_active || sending}
                  className="flex-1 p-3 rounded-xl border border-slate-200 text-xs font-medium text-slate-800 disabled:bg-slate-100 disabled:cursor-not-allowed"
                />
                <button
                  type="submit"
                  disabled={!selectedConv.is_human_takeover_active || !replyText.trim() || sending}
                  className="px-5 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs disabled:opacity-50 disabled:cursor-not-allowed transition-colors flex items-center gap-1.5 shadow-md"
                >
                  <Send className="w-4 h-4" />
                  <span>{sending ? 'পাঠানো হচ্ছে...' : 'পাঠান'}</span>
                </button>
              </form>
            </div>
          </div>
        ) : (
          <div className="lg:col-span-8 flex flex-col items-center justify-center text-center p-8 text-slate-400 bg-slate-50/20">
            <MessageSquare className="w-12 h-12 text-slate-300 mb-3" />
            <p className="font-bold text-slate-700 text-sm">কোনো চ্যাট নির্বাচন করা হয়নি</p>
            <p className="text-xs text-slate-400 mt-1 max-w-xs">
              বামপাশের তালিকা থেকে কাস্টমার নির্বাচন করুন অথবা ফেসবুক পেজে নতুন মেসেজের জন্য অপেক্ষা করুন।
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
