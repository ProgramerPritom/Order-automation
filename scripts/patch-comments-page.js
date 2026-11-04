const fs = require('fs');

let file = fs.readFileSync('src/app/dashboard/comments/page.tsx', 'utf8').replace(/\r\n/g, '\n');

// 1. Add is_ad_campaign to PostItem
file = file.replace(
  `  linked_product?: LinkedProduct | null;
  comments: CommentItem[];
}`,
  `  linked_product?: LinkedProduct | null;
  is_ad_campaign?: boolean;
  comments: CommentItem[];
}`
);

// 2. Add handleSetAdCampaign
const targetFn = `    } finally {
      setMappingLoadingPostId(null);
    }
  };`;

const newFn = `    } finally {
      setMappingLoadingPostId(null);
    }
  };

  const handleSetAdCampaign = async (postId: string) => {
    try {
      const token = getSessionToken();
      const res = await fetch('/api/comments', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: \`Bearer \${token}\` } : {}),
        },
        body: JSON.stringify({ action: 'set_ad_campaign', postId }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setPosts((prev) =>
          prev.map((p) => ({
            ...p,
            is_ad_campaign: p.post_id === postId,
          }))
        );
        if (selectedPost) {
          setSelectedPost((prev) => (prev ? { ...prev, is_ad_campaign: prev.post_id === postId } : null));
        }
        toast.success(data.message || 'বিজ্ঞাপন পোস্ট সফলভাবে সিলেক্ট করা হয়েছে!');
      } else {
        toast.error(data.error || 'বিজ্ঞাপন পোস্ট সেট করতে সমস্যা হয়েছে');
      }
    } catch (e) {
      toast.error('বিজ্ঞাপন পোস্ট সেট করতে সমস্যা হয়েছে');
    }
  };`;

file = file.replace(targetFn, newFn);

// 3. Add Campaign Badge in Post Card List
const targetCard = `{/* Linked Product Status Badge */}`;
const newCard = `{/* Campaign Badge */}
                  {post.is_ad_campaign && (
                    <div className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500 text-white text-[10px] font-extrabold shadow-sm shadow-emerald-500/20">
                      <Sparkles className="w-3 h-3 animate-spin" />
                      <span>🎯 অ্যাক্টিভ বিজ্ঞাপন পোস্ট</span>
                    </div>
                  )}

                  {/* Linked Product Status Badge */}`;

file = file.replace(targetCard, newCard);

// 4. Add Campaign Toggle Button in Selected Post Details Header
const targetHeader = `<div className="flex items-center justify-between gap-3 p-4 bg-slate-50/80 border-b border-slate-100 shrink-0">`;
const newHeader = `<div className="flex items-center justify-between gap-3 p-4 bg-slate-50/80 border-b border-slate-100 shrink-0">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleSetAdCampaign(selectedPost.post_id)}
                    className={\`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all shadow-sm \${
                      selectedPost.is_ad_campaign
                        ? 'bg-emerald-600 text-white shadow-emerald-600/30 ring-2 ring-emerald-400'
                        : 'bg-white border border-slate-200 text-slate-700 hover:border-emerald-500 hover:text-emerald-700 hover:bg-emerald-50/50'
                    }\`}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{selectedPost.is_ad_campaign ? '🎯 মূল বিজ্ঞাপন ক্যাম্পেইন সক্রিয়' : '🎯 মূল বিজ্ঞাপন পোস্ট হিসেবে সেট করুন'}</span>
                  </button>
                </div>`;

file = file.replace(targetHeader, newHeader);

fs.writeFileSync('src/app/dashboard/comments/page.tsx', file, 'utf8');
console.log('Successfully updated CommentsPage with Ad Campaign selection features!');

