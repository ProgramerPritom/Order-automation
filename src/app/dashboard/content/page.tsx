'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import Link from 'next/link';
import { getSessionToken } from '@/lib/session';
import { toast } from 'sonner';
import { useConfirm } from '@/components/providers/ConfirmProvider';
import {
  Sparkles,
  Plus,
  RefreshCw,
  Send,
  Edit3,
  Trash2,
  ExternalLink,
  Image as ImageIcon,
  Video,
  FileText,
  Megaphone,
  CheckCircle2,
  AlertCircle,
  Clock,
  X,
  Upload,
  Loader2,
  Search,
  Repeat2,
  Globe,
  ThumbsUp,
  MessageSquare,
  Share2,
} from 'lucide-react';

interface ContentItem {
  id: string;
  origin: 'studio' | 'facebook_posts';
  title: string | null;
  content: string;
  media_url: string | null;
  media_type: 'text' | 'image' | 'video';
  post_type: 'regular' | 'ad';
  status: 'draft' | 'published' | 'failed';
  source: 'studio' | 'ai' | 'facebook_sync';
  fb_post_id: string | null;
  permalink_url: string | null;
  last_error: string | null;
  product_id: string | null;
  product_title: string | null;
  comment_count: number;
  published_at: string | null;
  created_at: string;
  updated_at: string;
}

interface ProductOption {
  id: string;
  title: string;
  price: number;
  image_url: string | null;
  category: string | null;
}

interface ContentStats {
  total: number;
  draft: number;
  published: number;
  ad: number;
  facebook: number;
}

interface FacebookChannelInfo {
  id: string;
  channel_name: string;
  channel_identifier: string;
  has_token: boolean;
}

type FilterTab = 'all' | 'ad' | 'draft' | 'published' | 'facebook';

export default function ContentStudioPage() {
  const { confirm } = useConfirm();
  const fileInputRef = useRef<HTMLInputElement>(null);

  // List & filter states
  const [items, setItems] = useState<ContentItem[]>([]);
  const [stats, setStats] = useState<ContentStats>({ total: 0, draft: 0, published: 0, ad: 0, facebook: 0 });
  const [fbChannel, setFbChannel] = useState<FacebookChannelInfo | null>(null);
  const [activeTab, setActiveTab] = useState<FilterTab>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalItems, setTotalItems] = useState(0);
  const pageSize = 12;
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [publishingId, setPublishingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [fetchError, setFetchError] = useState<string | null>(null);

  // Products for AI content generator
  const [products, setProducts] = useState<ProductOption[]>([]);
  const [productsLoading, setProductsLoading] = useState(false);

  // Composer modal states
  const [composerOpen, setComposerOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingOrigin, setEditingOrigin] = useState<'studio' | 'facebook_posts' | null>(null);
  const [editingFacebookPostId, setEditingFacebookPostId] = useState<string | null>(null);
  const [formTitle, setFormTitle] = useState('');
  const [formContent, setFormContent] = useState('');
  const [formMediaUrl, setFormMediaUrl] = useState('');
  const [formMediaType, setFormMediaType] = useState<'text' | 'image' | 'video'>('image');
  const [formPostType, setFormPostType] = useState<'regular' | 'ad'>('regular');
  const [formSource, setFormSource] = useState<'studio' | 'ai'>('studio');
  const [selectedProductId, setSelectedProductId] = useState('');

  // AI Generator options
  const [aiTopic, setAiTopic] = useState('');
  const [aiTone, setAiTone] = useState('friendly');
  const [aiCta, setAiCta] = useState('inbox');
  const [aiLang, setAiLang] = useState('bn');
  const [generating, setGenerating] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [publishingForm, setPublishingForm] = useState(false);

  const authHeaders = useCallback(() => {
    const token = getSessionToken();
    return {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
  }, []);

  // Debounce search query so typing searches across ALL posts on the server
  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(searchQuery.trim());
      setCurrentPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [searchQuery]);

  const fetchContent = useCallback(
    async (tab: FilterTab = activeTab, pageNum: number = currentPage, q: string = debouncedSearch) => {
      setLoading(true);
      setFetchError(null);
      try {
        const params = new URLSearchParams({
          filter: tab,
          page: String(pageNum),
          limit: String(pageSize),
        });
        if (q) params.set('q', q);

        const res = await fetch(`/api/content?${params.toString()}`, {
          headers: authHeaders(),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          const msg = data?.error || 'কন্টেন্ট লোড করতে সমস্যা হয়েছে।';
          setFetchError(msg);
          toast.error(msg);
          return;
        }
        setItems(Array.isArray(data.items) ? data.items : []);
        if (data.stats) setStats(data.stats);
        if (data.pagination) {
          setCurrentPage(data.pagination.page || pageNum);
          setTotalPages(data.pagination.totalPages || 1);
          setTotalItems(data.pagination.totalItems || 0);
        }
        setFbChannel(data.facebookChannel || null);
      } catch (err: any) {
        const msg = err?.message || 'নেটওয়ার্ক সমস্যার কারণে কন্টেন্ট লোড হয়নি।';
        setFetchError(msg);
        toast.error(msg);
      } finally {
        setLoading(false);
      }
    },
    [activeTab, currentPage, debouncedSearch, authHeaders]
  );

  const fetchProducts = useCallback(async () => {
    setProductsLoading(true);
    try {
      const res = await fetch('/api/products?limit=100', {
        headers: authHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(data.products)) {
        setProducts(
          data.products.map((p: any) => ({
            id: p.id,
            title: p.title,
            price: Number(p.price || 0),
            image_url: p.image_url || null,
            category: p.category || null,
          }))
        );
      }
    } catch (err) {
      console.error('Load products failed:', err);
    } finally {
      setProductsLoading(false);
    }
  }, [authHeaders]);

  useEffect(() => {
    fetchContent(activeTab, currentPage, debouncedSearch);
  }, [activeTab, currentPage, debouncedSearch, fetchContent]);

  useEffect(() => {
    fetchProducts();
  }, [fetchProducts]);

  const openNewComposer = (defaultPostType: 'regular' | 'ad' = 'regular') => {
    setEditingId(null);
    setEditingOrigin(null);
    setEditingFacebookPostId(null);
    setFormTitle('');
    setFormContent('');
    setFormMediaUrl('');
    setFormMediaType('image');
    setFormPostType(defaultPostType);
    setFormSource('studio');
    setSelectedProductId('');
    setAiTopic('');
    setComposerOpen(true);
  };

  const openEditComposer = (item: ContentItem) => {
    // If cloning a synced Facebook post, open as a fresh editable draft copy while keeping facebookPostId for live video resolution
    setEditingId(item.origin === 'studio' ? item.id : null);
    setEditingOrigin(item.origin);
    setEditingFacebookPostId(item.origin === 'facebook_posts' ? item.id : null);
    setFormTitle(item.title || '');
    setFormContent(item.content || '');
    setFormMediaUrl(item.media_url || '');
    setFormMediaType(item.media_url ? (item.media_type === 'video' ? 'video' : 'image') : 'text');
    setFormPostType(item.post_type === 'ad' ? 'ad' : 'regular');
    setFormSource(item.source === 'ai' ? 'ai' : 'studio');
    setSelectedProductId(item.product_id || '');
    setAiTopic('');
    setComposerOpen(true);
  };

  const handleSyncFacebook = async () => {
    setSyncing(true);
    const toastId = toast.loading('ফেসবুক পেজ থেকে পোস্ট ও ভিডিও সিঙ্ক হচ্ছে...');
    try {
      const res = await fetch('/api/channels/facebook/sync-posts', {
        method: 'POST',
        headers: authHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data?.error || 'ফেসবুক সিঙ্ক ব্যর্থ হয়েছে।', { id: toastId });
        return;
      }
      toast.success(data?.message || 'ফেসবুক পোস্ট ও ভিডিও সফলভাবে সিঙ্ক হয়েছে!', { id: toastId });
      await fetchContent(activeTab);
    } catch (err: any) {
      toast.error(err?.message || 'ফেসবুক সিঙ্ক করার সময় ত্রুটি ঘটেছে।', { id: toastId });
    } finally {
      setSyncing(false);
    }
  };

  const handleGenerateAI = async () => {
    if (!selectedProductId && !aiTopic.trim()) {
      toast.error('AI কন্টেন্ট তৈরির জন্য একটি প্রোডাক্ট বেছে নিন অথবা বিষয়/অফার লিখুন।');
      return;
    }

    setGenerating(true);
    const toastId = toast.loading('AI আপনার জন্য ফেসবুক ক্যাপশন তৈরি করছে...');
    try {
      const res = await fetch('/api/content/generate', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          productId: selectedProductId || undefined,
          topic: aiTopic.trim(),
          postType: formPostType,
          tone: aiTone,
          cta: aiCta,
          language: aiLang,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.content) {
        toast.error(data?.error || 'AI কন্টেন্ট তৈরি করতে ব্যর্থ হয়েছে।', { id: toastId });
        return;
      }
      setFormContent(data.content);
      setFormSource('ai');
      if (!formTitle.trim() && data.suggestedTitle) {
        setFormTitle(data.suggestedTitle);
      }
      if (!formMediaUrl.trim() && data.suggestedImageUrl) {
        setFormMediaUrl(data.suggestedImageUrl);
        setFormMediaType('image');
      }
      toast.success('AI কন্টেন্ট তৈরি হয়েছে! প্রয়োজনে এডিট করে সেভ বা পোস্ট করুন।', { id: toastId });
    } catch (err: any) {
      toast.error(err?.message || 'AI সার্ভারে সংযোগ করা যায়নি।', { id: toastId });
    } finally {
      setGenerating(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploading(true);
    const toastId = toast.loading('ছবি আপলোড হচ্ছে...');
    try {
      const fd = new FormData();
      fd.append('file', file);
      const token = getSessionToken();
      const res = await fetch('/api/upload', {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: fd,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.url) {
        toast.error(data?.error || 'ছবি আপলোড ব্যর্থ হয়েছে।', { id: toastId });
        return;
      }
      setFormMediaUrl(data.url);
      setFormMediaType('image');
      toast.success('ছবি সফলভাবে আপলোড হয়েছে!', { id: toastId });
    } catch (err: any) {
      toast.error(err?.message || 'ছবি আপলোড করতে সমস্যা হয়েছে।', { id: toastId });
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSaveDraft = async () => {
    if (!formContent.trim()) {
      toast.error('পোস্টের ক্যাপশন বা কন্টেন্ট লিখুন।');
      return;
    }

    setSavingDraft(true);
    try {
      const isEdit = !!editingId && editingOrigin === 'studio';
      const res = await fetch('/api/content', {
        method: isEdit ? 'PATCH' : 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          ...(isEdit ? { id: editingId } : {}),
          title: formTitle.trim() || null,
          content: formContent.trim(),
          mediaUrl: formMediaType === 'text' ? null : formMediaUrl.trim() || null,
          mediaType: formMediaType,
          postType: formPostType,
          source: formSource,
          productId: selectedProductId || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data?.error || 'ড্রাফট সেভ করতে সমস্যা হয়েছে।');
        return;
      }
      toast.success(isEdit ? 'কন্টেন্ট সফলভাবে আপডেট হয়েছে!' : 'কন্টেন্ট ড্রাফট হিসেবে সেভ হয়েছে!');
      setComposerOpen(false);
      await fetchContent(activeTab);
    } catch (err: any) {
      toast.error(err?.message || 'ড্রাফট সেভ করতে সমস্যা হয়েছে।');
    } finally {
      setSavingDraft(false);
    }
  };

  const handlePublishFromComposer = async () => {
    if (!formContent.trim() && !formMediaUrl.trim()) {
      toast.error('পোস্ট করার জন্য ক্যাপশন অথবা মিডিয়া URL লিখুন।');
      return;
    }

    const ok = await confirm({
      title: 'ফেসবুক পেজে লাইভ পোস্ট করবেন?',
      message: fbChannel
        ? `এই কন্টেন্টটি এখনই "${fbChannel.channel_name}" ফেসবুক পেজে পাবলিশ করা হবে।`
        : 'এই কন্টেন্টটি এখনই আপনার কানেক্টেড ফেসবুক পেজে পাবলিশ করা হবে।',
      confirmText: 'হ্যাঁ, এখনই পোস্ট করুন',
      cancelText: 'বাতিল',
      type: 'warning',
    });
    if (!ok) return;

    setPublishingForm(true);
    const toastId = toast.loading('ফেসবুক পেজে পোস্ট পাবলিশ হচ্ছে...');
    try {
      const res = await fetch('/api/content/publish', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          contentPostId: editingId && editingOrigin === 'studio' ? editingId : undefined,
          facebookPostId: editingFacebookPostId || undefined,
          title: formTitle.trim() || null,
          content: formContent.trim(),
          mediaUrl: formMediaType === 'text' ? null : formMediaUrl.trim() || null,
          mediaType: formMediaType,
          postType: formPostType,
          source: formSource,
          productId: selectedProductId || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        toast.error(data?.error || 'ফেসবুকে পোস্ট করতে ব্যর্থ হয়েছে।', { id: toastId });
        return;
      }
      toast.success('সফলভাবে ফেসবুক পেজে লাইভ পোস্ট হয়েছে!', { id: toastId });
      setComposerOpen(false);
      await fetchContent(activeTab);
    } catch (err: any) {
      toast.error(err?.message || 'পাবলিশ করার সময় ত্রুটি ঘটেছে।', { id: toastId });
    } finally {
      setPublishingForm(false);
    }
  };

  const handleOneClickPublish = async (item: ContentItem) => {
    const isRepost = item.status === 'published' || item.origin === 'facebook_posts';
    const ok = await confirm({
      title: isRepost ? 'পোস্টটি ফেসবুকে পুনরায় পোস্ট করবেন?' : '১-ক্লিকে ফেসবুকে পোস্ট করবেন?',
      message: fbChannel
        ? `"${(item.title || item.content).slice(0, 70)}..." কন্টেন্টটি সরাসরি "${fbChannel.channel_name}" পেজে পাবলিশ হবে।`
        : 'কন্টেন্টটি সরাসরি আপনার কানেক্টেড ফেসবুক পেজে পাবলিশ হবে।',
      confirmText: isRepost ? 'হ্যাঁ, পুনরায় পোস্ট করুন' : 'হ্যাঁ, পোস্ট করুন',
      cancelText: 'বাতিল',
      type: 'warning',
    });
    if (!ok) return;

    setPublishingId(item.id);
    const toastId = toast.loading('ফেসবুক পেজে পাঠানো হচ্ছে...');
    try {
      const res = await fetch('/api/content/publish', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          contentPostId: item.origin === 'studio' ? item.id : undefined,
          facebookPostId: item.origin === 'facebook_posts' ? item.id : undefined,
          content: item.content,
          mediaUrl: item.media_url,
          mediaType: item.media_type,
          postType: item.post_type,
          title: item.title,
          source: item.source === 'ai' ? 'ai' : 'studio',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        toast.error(data?.error || 'ফেসবুকে পোস্ট করতে ব্যর্থ হয়েছে।', { id: toastId });
        await fetchContent(activeTab);
        return;
      }
      toast.success(isRepost ? 'পোস্টটি পুনরায় ফেসবুকে পাবলিশ হয়েছে!' : 'সফলভাবে ফেসবুকে পাবলিশ হয়েছে!', { id: toastId });
      await fetchContent(activeTab);
    } catch (err: any) {
      toast.error(err?.message || 'নেটওয়ার্ক সমস্যার কারণে পোস্ট হয়নি।', { id: toastId });
    } finally {
      setPublishingId(null);
    }
  };

  const handleDelete = async (item: ContentItem) => {
    if (item.origin !== 'studio') return;
    const ok = await confirm({
      title: 'কন্টেন্ট মুছে ফেলুন',
      message: 'আপনি কি নিশ্চিত যে এই কন্টেন্টটি স্টুডিও থেকে মুছে ফেলতে চান?',
      confirmText: 'হ্যাঁ, মুছে ফেলুন',
      cancelText: 'বাতিল',
      type: 'danger',
    });
    if (!ok) return;

    setDeletingId(item.id);
    try {
      const res = await fetch(`/api/content?id=${item.id}`, {
        method: 'DELETE',
        headers: authHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data?.error || 'কন্টেন্ট মুছে ফেলতে সমস্যা হয়েছে।');
        return;
      }
      setItems((prev) => prev.filter((i) => i.id !== item.id));
      toast.success('কন্টেন্টটি মুছে ফেলা হয়েছে।');
      await fetchContent(activeTab);
    } catch (err: any) {
      toast.error(err?.message || 'কন্টেন্ট মুছে ফেলতে সমস্যা হয়েছে।');
    } finally {
      setDeletingId(null);
    }
  };

  const filteredItems = items;

  const selectedProduct = products.find((p) => p.id === selectedProductId);

  return (
    <div className="space-y-6 w-full">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-violet-50 border border-violet-200 text-violet-700 text-xs font-bold mb-2">
            <Sparkles className="w-3.5 h-3.5 text-amber-500" />
            <span>AI Content &amp; Ad Post Studio</span>
          </div>
          <h1 className="text-2xl font-black text-slate-900">কন্টেন্ট ও পোস্ট স্টুডিও</h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            AI দিয়ে ক্যাপশন তৈরি করুন, অ্যাড পোস্ট ও ড্রাফট সাজান এবং ১-ক্লিকে সরাসরি ফেসবুক পেজে পোস্ট বা পুনরায় পোস্ট করুন
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleSyncFacebook}
            disabled={syncing}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-bold shadow-sm transition-all disabled:opacity-60"
          >
            <RefreshCw className={`w-4 h-4 text-blue-600 ${syncing ? 'animate-spin' : ''}`} />
            <span>{syncing ? 'সিঙ্ক হচ্ছে...' : 'ফেসবুক সিঙ্ক'}</span>
          </button>

          <button
            onClick={() => openNewComposer('ad')}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold shadow-sm transition-all"
          >
            <Megaphone className="w-4 h-4" />
            <span>অ্যাড পোস্ট যোগ করুন</span>
          </button>

          <button
            onClick={() => openNewComposer('regular')}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-md shadow-indigo-600/20 transition-all"
          >
            <Plus className="w-4 h-4" />
            <span>নতুন পোস্ট তৈরি করুন</span>
          </button>
        </div>
      </div>

      {/* Facebook Connection Banner */}
      {!loading && (!fbChannel || !fbChannel.has_token) && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-bold text-amber-900">ফেসবুক পেজ কানেক্ট করা নেই</p>
              <p className="text-xs text-amber-700 mt-0.5">
                এখানে ড্রাফট ও AI কন্টেন্ট তৈরি করতে পারবেন, তবে ১-ক্লিকে ফেসবুকে লাইভ পোস্ট করতে আগে পেজ কানেক্ট করুন।
              </p>
            </div>
          </div>
          <Link
            href="/dashboard/channels"
            className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shrink-0 text-center"
          >
            Social Channels-এ যান
          </Link>
        </div>
      )}

      {/* Quick Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-sm">
          <p className="text-xs font-semibold text-slate-500">মোট কন্টেন্ট</p>
          <p className="text-2xl font-black text-slate-900 mt-1">{stats.total}</p>
        </div>
        <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-sm">
          <p className="text-xs font-semibold text-emerald-600">পাবলিশড</p>
          <p className="text-2xl font-black text-emerald-700 mt-1">{stats.published}</p>
        </div>
        <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-sm">
          <p className="text-xs font-semibold text-amber-600">অ্যাড পোস্ট</p>
          <p className="text-2xl font-black text-amber-700 mt-1">{stats.ad}</p>
        </div>
        <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-sm">
          <p className="text-xs font-semibold text-indigo-600">ড্রাফট / পেন্ডিং</p>
          <p className="text-2xl font-black text-indigo-700 mt-1">{stats.draft}</p>
        </div>
      </div>

      {/* Filter Tabs & Search */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 p-1.5 rounded-2xl border border-slate-200 w-fit">
          {(
            [
              { id: 'all', label: `সব (${stats.total})` },
              { id: 'ad', label: `অ্যাড পোস্ট (${stats.ad})` },
              { id: 'draft', label: `ড্রাফট (${stats.draft})` },
              { id: 'published', label: `পাবলিশড (${stats.published})` },
              { id: 'facebook', label: `ফেসবুক ফিড (${stats.facebook})` },
            ] as { id: FilterTab; label: string }[]
          ).map((tab) => (
            <button
              key={tab.id}
              onClick={() => {
                setActiveTab(tab.id);
                setCurrentPage(1);
              }}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all ${
                activeTab === tab.id
                  ? 'bg-white text-indigo-600 shadow-sm border border-slate-200'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="বিবরণ বা #ট্যাগ দিয়ে খুঁজুন..."
            className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-white border border-slate-200 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
          />
        </div>
      </div>

      {/* Error State */}
      {fetchError && !loading && (
        <div className="p-4 rounded-2xl bg-red-50 border border-red-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-red-700 text-xs font-bold">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{fetchError}</span>
          </div>
          <button
            onClick={() => fetchContent(activeTab)}
            className="px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-bold hover:bg-red-700"
          >
            আবার চেষ্টা করুন
          </button>
        </div>
      )}

      {/* Loading Skeleton */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className="bg-white rounded-2xl border border-slate-200 overflow-hidden animate-pulse">
              <div className="h-44 bg-slate-200" />
              <div className="p-4 space-y-3">
                <div className="h-4 w-2/3 bg-slate-200 rounded" />
                <div className="h-3 w-full bg-slate-100 rounded" />
                <div className="h-3 w-5/6 bg-slate-100 rounded" />
                <div className="h-9 w-full bg-slate-200 rounded-xl mt-3" />
              </div>
            </div>
          ))}
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="bg-white rounded-3xl border border-dashed border-slate-300 p-12 text-center">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mb-4">
            <Sparkles className="w-7 h-7" />
          </div>
          <h3 className="text-base font-extrabold text-slate-900">এখনো কোনো কন্টেন্ট পাওয়া যায়নি</h3>
          <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
            AI দিয়ে নতুন ফেসবুক পোস্ট/অ্যাড ক্যাপশন তৈরি করুন অথবা &ldquo;ফেসবুক সিঙ্ক&rdquo; বাটনে ক্লিক করে আপনার আগের পোস্টগুলো নিয়ে আসুন।
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 mt-5">
            <button
              onClick={() => openNewComposer('regular')}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-md"
            >
              <Sparkles className="w-4 h-4" />
              <span>AI দিয়ে প্রথম পোস্ট তৈরি করুন</span>
            </button>
            <button
              onClick={handleSyncFacebook}
              disabled={syncing}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
            >
              <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
              <span>ফেসবুক থেকে সিঙ্ক করুন</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {filteredItems.map((item) => {
            const isPublishingThis = publishingId === item.id;
            const isDeletingThis = deletingId === item.id;
            const isPublished = item.status === 'published';

            return (
              <div
                key={`${item.origin}-${item.id}`}
                className="bg-white rounded-2xl border border-slate-200 shadow-sm hover:shadow-md transition-all overflow-hidden flex flex-col"
              >
                {/* Media Preview */}
                <div className="relative h-44 bg-gradient-to-br from-slate-100 to-indigo-50 flex items-center justify-center overflow-hidden">
                  {item.media_url && item.media_type === 'image' ? (
                    <img
                      src={item.media_url}
                      alt={item.title || 'Post media'}
                      className="w-full h-full object-cover"
                    />
                  ) : item.media_url && item.media_type === 'video' ? (
                    <div className="flex flex-col items-center justify-center text-indigo-700 gap-2">
                      <Video className="w-10 h-10" />
                      <span className="text-[11px] font-bold">ভিডিও কন্টেন্ট</span>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center justify-center text-slate-400 gap-1.5">
                      <FileText className="w-8 h-8" />
                      <span className="text-[11px] font-semibold">টেক্সট পোস্ট</span>
                    </div>
                  )}

                  {/* Top Badges */}
                  <div className="absolute top-2.5 left-2.5 flex flex-wrap gap-1.5">
                    {item.post_type === 'ad' && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500 text-white text-[10px] font-bold shadow">
                        <Megaphone className="w-3 h-3" /> Ad Post
                      </span>
                    )}
                    {item.source === 'ai' && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-violet-600 text-white text-[10px] font-bold shadow">
                        <Sparkles className="w-3 h-3" /> AI
                      </span>
                    )}
                    {item.source === 'facebook_sync' && (
                      <span className="px-2 py-0.5 rounded-full bg-blue-600 text-white text-[10px] font-bold shadow">
                        Facebook
                      </span>
                    )}
                  </div>

                  {/* Status Badge */}
                  <div className="absolute top-2.5 right-2.5">
                    {item.status === 'published' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-bold shadow">
                        <CheckCircle2 className="w-3 h-3" /> Published
                      </span>
                    ) : item.status === 'failed' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-600 text-white text-[10px] font-bold shadow">
                        <AlertCircle className="w-3 h-3" /> Failed
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-800/80 text-white text-[10px] font-bold shadow">
                        <Clock className="w-3 h-3" /> Draft
                      </span>
                    )}
                  </div>
                </div>

                {/* Body */}
                <div className="p-4 flex-1 flex flex-col">
                  {item.title && (
                    <h3 className="font-extrabold text-sm text-slate-900 line-clamp-1 mb-1">
                      {item.title}
                    </h3>
                  )}
                  <p className="text-xs text-slate-600 leading-relaxed line-clamp-4 whitespace-pre-line flex-1">
                    {item.content || 'কোনো ক্যাপশন নেই'}
                  </p>

                  {item.last_error && (
                    <div className="mt-3 p-2 rounded-lg bg-red-50 border border-red-200 text-[11px] text-red-700 font-medium line-clamp-2">
                      এরর: {item.last_error}
                    </div>
                  )}

                  <div className="flex items-center justify-between text-[10px] text-slate-400 mt-3 pt-3 border-t border-slate-100">
                    <span>
                      {new Date(item.published_at || item.updated_at || item.created_at).toLocaleDateString('bn-BD', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                      })}
                    </span>
                    {item.product_title && (
                      <span className="text-indigo-600 font-semibold truncate max-w-[140px]">
                        {item.product_title}
                      </span>
                    )}
                  </div>

                  {/* Actions */}
                  <div className="mt-3 flex items-center gap-2">
                    <button
                      onClick={() => handleOneClickPublish(item)}
                      disabled={isPublishingThis}
                      className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition-all disabled:opacity-60 ${
                        isPublished
                          ? 'bg-blue-600 hover:bg-blue-700 text-white'
                          : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                      }`}
                    >
                      {isPublishingThis ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : isPublished ? (
                        <Repeat2 className="w-3.5 h-3.5" />
                      ) : (
                        <Send className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {isPublishingThis
                          ? 'পোস্ট হচ্ছে...'
                          : isPublished
                          ? 'পুনরায় পোস্ট'
                          : '১-ক্লিকে পোস্ট'}
                      </span>
                    </button>

                    <button
                      onClick={() => openEditComposer(item)}
                      title={item.origin === 'studio' ? 'এডিট করুন' : 'এডিটর-এ কপি করুন'}
                      className="p-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-indigo-600 transition-colors"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>

                    {item.permalink_url && (
                      <a
                        href={item.permalink_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="ফেসবুকে দেখুন"
                        className="p-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-blue-50 hover:text-blue-600 transition-colors"
                      >
                        <ExternalLink className="w-4 h-4" />
                      </a>
                    )}

                    {item.origin === 'studio' && (
                      <button
                        onClick={() => handleDelete(item)}
                        disabled={isDeletingThis}
                        title="মুছে ফেলুন"
                        className="p-2 rounded-xl border border-slate-200 text-slate-400 hover:bg-red-50 hover:text-red-600 transition-colors disabled:opacity-50"
                      >
                        {isDeletingThis ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Trash2 className="w-4 h-4" />
                        )}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Pagination Bar */}
      {!loading && totalPages > 1 && (
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2">
          <p className="text-xs font-semibold text-slate-500">
            মোট <span className="text-slate-900 font-extrabold">{totalItems}</span>টি পোস্ট — পেজ{' '}
            <span className="text-indigo-600 font-extrabold">{currentPage}</span> / {totalPages}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              disabled={currentPage <= 1 || loading}
              className="px-4 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              ← পূর্ববর্তী
            </button>
            <span className="px-3.5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold">
              {currentPage}
            </span>
            <button
              type="button"
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              disabled={currentPage >= totalPages || loading}
              className="px-4 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              পরবর্তী →
            </button>
          </div>
        </div>
      )}

      {/* Composer Modal */}
      {composerOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 overflow-y-auto">
          <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden">
            {/* Modal Header */}
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-base font-black text-slate-900">
                    {editingId ? 'কন্টেন্ট এডিট করুন' : formPostType === 'ad' ? 'নতুন অ্যাড পোস্ট তৈরি করুন' : 'নতুন ফেসবুক পোস্ট তৈরি করুন'}
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    AI দিয়ে ক্যাপশন তৈরি করুন, ড্রাফট সেভ করুন বা সরাসরি ফেসবুকে পাবলিশ করুন
                  </p>
                </div>
              </div>
              <button
                onClick={() => setComposerOpen(false)}
                className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-6 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 gap-6 flex-1">
              {/* Left Editor */}
              <div className="lg:col-span-7 space-y-5">
                {/* Post Type Switch */}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setFormPostType('regular')}
                    className={`flex-1 py-2.5 px-3 rounded-xl text-xs font-bold border transition-all flex items-center justify-center gap-1.5 ${
                      formPostType === 'regular'
                        ? 'bg-indigo-50 border-indigo-300 text-indigo-700'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <FileText className="w-4 h-4" /> সাধারণ পোস্ট
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormPostType('ad')}
                    className={`flex-1 py-2.5 px-3 rounded-xl text-xs font-bold border transition-all flex items-center justify-center gap-1.5 ${
                      formPostType === 'ad'
                        ? 'bg-amber-50 border-amber-300 text-amber-700'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <Megaphone className="w-4 h-4" /> অ্যাড পোস্ট (Ad)
                  </button>
                </div>

                {/* AI Generator Box */}
                <div className="p-4 rounded-2xl bg-gradient-to-br from-violet-50 to-indigo-50 border border-indigo-200/70 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-indigo-900 flex items-center gap-1.5">
                      <Sparkles className="w-4 h-4 text-violet-600" /> AI কন্টেন্ট জেনারেটর
                    </span>
                    <span className="text-[10px] font-bold text-violet-600">Gemini 2.5 Flash</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 block mb-1">
                        প্রোডাক্ট নির্বাচন করুন (ঐচ্ছিক)
                      </label>
                      <select
                        value={selectedProductId}
                        onChange={(e) => setSelectedProductId(e.target.value)}
                        disabled={productsLoading}
                        className="w-full p-2.5 rounded-xl bg-white border border-slate-200 text-xs font-medium text-slate-800"
                      >
                        <option value="">
                          {productsLoading ? 'লোড হচ্ছে...' : '— কোনো প্রোডাক্ট বেছে নিন —'}
                        </option>
                        {products.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.title} (৳{p.price})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="text-[11px] font-bold text-slate-600 block mb-1">টোন</label>
                      <select
                        value={aiTone}
                        onChange={(e) => setAiTone(e.target.value)}
                        className="w-full p-2.5 rounded-xl bg-white border border-slate-200 text-xs font-medium text-slate-800"
                      >
                        <option value="friendly">বন্ধুত্বপূর্ণ ও ভদ্র</option>
                        <option value="urgent">অফার / জরুরি (High Converting)</option>
                        <option value="storytelling">গল্পের মতো (Emotional)</option>
                        <option value="professional">পেশাদার ও তথ্যনির্ভর</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 block mb-1">ভাষা</label>
                      <select
                        value={aiLang}
                        onChange={(e) => setAiLang(e.target.value)}
                        className="w-full p-2 rounded-xl bg-white border border-slate-200 text-xs font-medium text-slate-800"
                      >
                        <option value="bn">বাংলা</option>
                        <option value="banglish">বাংলিশ</option>
                        <option value="en">English</option>
                      </select>
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 block mb-1">CTA</label>
                      <select
                        value={aiCta}
                        onChange={(e) => setAiCta(e.target.value)}
                        className="w-full p-2 rounded-xl bg-white border border-slate-200 text-xs font-medium text-slate-800"
                      >
                        <option value="inbox">ইনবক্স করতে বলুন</option>
                        <option value="comment">কমেন্টে PP লিখতে বলুন</option>
                        <option value="call">কল / WhatsApp</option>
                      </select>
                    </div>
                  </div>

                  <input
                    type="text"
                    value={aiTopic}
                    onChange={(e) => setAiTopic(e.target.value)}
                    placeholder="অফার বা বিশেষ নির্দেশনা (যেমন: ১০% ডিসকাউন্ট, ফ্রি ডেলিভারি...)"
                    className="w-full p-2.5 rounded-xl bg-white border border-slate-200 text-xs font-medium text-slate-800"
                  />

                  <button
                    type="button"
                    onClick={handleGenerateAI}
                    disabled={generating}
                    className="w-full py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-bold flex items-center justify-center gap-2 shadow-sm disabled:opacity-60"
                  >
                    {generating ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>AI ক্যাপশন লিখছে...</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-4 h-4" />
                        <span>AI দিয়ে কন্টেন্ট জেনারেট করুন</span>
                      </>
                    )}
                  </button>
                </div>

                {/* Title */}
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">
                    কন্টেন্ট টাইটেল (ঐচ্ছিক — শুধু আপনার ড্যাশবোর্ডে দেখার জন্য)
                  </label>
                  <input
                    type="text"
                    value={formTitle}
                    onChange={(e) => setFormTitle(e.target.value)}
                    placeholder="যেমন: Personalized Story Book Eid Ad"
                    className="w-full p-3 rounded-xl border border-slate-200 text-xs font-medium text-slate-800"
                  />
                </div>

                {/* Caption */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-bold text-slate-700">ফেসবুক ক্যাপশন</label>
                    <span className="text-[10px] text-slate-400">{formContent.length} অক্ষর</span>
                  </div>
                  <textarea
                    rows={7}
                    value={formContent}
                    onChange={(e) => setFormContent(e.target.value)}
                    placeholder="এখানে আপনার পোস্টের ক্যাপশন লিখুন বা উপরের AI বাটন দিয়ে তৈরি করুন..."
                    className="w-full p-3 rounded-xl border border-slate-200 text-xs font-medium text-slate-800 leading-relaxed resize-y"
                  />
                </div>

                {/* Media Controls */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-700">মিডিয়া (ছবি / ভিডিও)</label>
                    <div className="flex items-center gap-1">
                      {(['text', 'image', 'video'] as const).map((mt) => (
                        <button
                          key={mt}
                          type="button"
                          onClick={() => setFormMediaType(mt)}
                          className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border ${
                            formMediaType === mt
                              ? 'bg-indigo-600 text-white border-indigo-600'
                              : 'bg-white text-slate-600 border-slate-200'
                          }`}
                        >
                          {mt === 'text' ? 'শুধু টেক্সট' : mt === 'image' ? 'ছবি' : 'ভিডিও'}
                        </button>
                      ))}
                    </div>
                  </div>

                  {formMediaType !== 'text' && (
                    <div className="space-y-2">
                      <div className="flex gap-2">
                        <input
                          type="url"
                          value={formMediaUrl}
                          onChange={(e) => setFormMediaUrl(e.target.value)}
                          placeholder={
                            formMediaType === 'video'
                              ? 'https://... (MP4 ভিডিও লিংক)'
                              : 'https://... (ছবির URL)'
                          }
                          className="flex-1 p-2.5 rounded-xl border border-slate-200 text-xs font-medium text-slate-800"
                        />
                        {formMediaType === 'image' && (
                          <>
                            <input
                              ref={fileInputRef}
                              type="file"
                              accept="image/*"
                              onChange={handleFileUpload}
                              className="hidden"
                            />
                            <button
                              type="button"
                              onClick={() => fileInputRef.current?.click()}
                              disabled={uploading}
                              className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5 shrink-0 disabled:opacity-60"
                            >
                              {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                              <span>আপলোড</span>
                            </button>
                          </>
                        )}
                      </div>

                      {selectedProduct?.image_url && (
                        <button
                          type="button"
                          onClick={() => {
                            setFormMediaUrl(selectedProduct.image_url!);
                            setFormMediaType('image');
                            toast.info('প্রোডাক্টের ছবি যুক্ত করা হয়েছে।');
                          }}
                          className="text-[11px] font-bold text-indigo-600 hover:text-indigo-800 inline-flex items-center gap-1"
                        >
                          <ImageIcon className="w-3.5 h-3.5" />
                          <span>নির্বাচিত প্রোডাক্টের ছবি ব্যবহার করুন</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Right Live Preview */}
              <div className="lg:col-span-5">
                <p className="text-xs font-extrabold text-slate-500 uppercase tracking-wider mb-2">
                  লাইভ ফেসবুক প্রিভিউ
                </p>
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden sticky top-0">
                  <div className="p-3.5 flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-full bg-indigo-600 text-white flex items-center justify-center font-black text-sm">
                      {(fbChannel?.channel_name || 'G').charAt(0).toUpperCase()}
                    </div>
                    <div>
                      <p className="text-xs font-bold text-slate-900">
                        {fbChannel?.channel_name || 'আপনার ফেসবুক পেজ'}
                      </p>
                      <p className="text-[10px] text-slate-500 flex items-center gap-1">
                        {formPostType === 'ad' ? 'Sponsored' : 'Just now'} • <Globe className="w-3 h-3" />
                      </p>
                    </div>
                  </div>

                  <div className="px-3.5 pb-3 text-xs text-slate-800 whitespace-pre-line leading-relaxed min-h-[80px]">
                    {formContent.trim() || (
                      <span className="text-slate-400 italic">এখানে আপনার পোস্টের লাইভ প্রিভিউ দেখা যাবে...</span>
                    )}
                  </div>

                  {formMediaType !== 'text' && formMediaUrl.trim() && (
                    <div className="bg-slate-100 border-y border-slate-200 max-h-72 overflow-hidden flex items-center justify-center">
                      {formMediaType === 'video' ? (
                        <video src={formMediaUrl} controls className="w-full max-h-72 bg-black" />
                      ) : (
                        <img
                          src={formMediaUrl}
                          alt="Preview"
                          className="w-full max-h-72 object-cover"
                        />
                      )}
                    </div>
                  )}

                  <div className="px-4 py-2.5 flex items-center justify-between text-slate-500 text-xs font-semibold border-t border-slate-100">
                    <span className="inline-flex items-center gap-1"><ThumbsUp className="w-3.5 h-3.5" /> Like</span>
                    <span className="inline-flex items-center gap-1"><MessageSquare className="w-3.5 h-3.5" /> Comment</span>
                    <span className="inline-flex items-center gap-1"><Share2 className="w-3.5 h-3.5" /> Share</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setComposerOpen(false)}
                className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-bold hover:bg-slate-100"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={handleSaveDraft}
                disabled={savingDraft || publishingForm}
                className="px-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-60"
              >
                {savingDraft && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{editingId ? 'আপডেট সেভ করুন' : 'ড্রাফট সেভ করুন'}</span>
              </button>
              <button
                type="button"
                onClick={handlePublishFromComposer}
                disabled={publishingForm || savingDraft}
                className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-md disabled:opacity-60"
              >
                {publishingForm ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                <span>{publishingForm ? 'পাবলিশ হচ্ছে...' : 'এখনই ফেসবুকে পোস্ট করুন'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
