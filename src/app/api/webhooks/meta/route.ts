import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { query } from '@/lib/db';
import { enqueueWebhookJob } from '@/lib/message-queue';
import { transcribeVoiceNote, identifyProductsFromMedia } from '@/lib/multimodal-ai';

export const dynamic = 'force-dynamic';

const VERIFY_TOKEN = process.env.META_WEBHOOK_VERIFY_TOKEN || 'saas_meta_webhook_secret_2026';

/**
 * GET /api/webhooks/meta - Meta Webhook Verification Handshake
 */
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const mode = searchParams.get('hub.mode');
  const token = searchParams.get('hub.verify_token');
  const challenge = searchParams.get('hub.challenge');

  if (mode === 'subscribe' && token === VERIFY_TOKEN) {
    console.log('✅ Meta Webhook handshake verified successfully!');
    return new Response(challenge, { status: 200 });
  }

  return new Response('Forbidden: Verification token mismatch', { status: 403 });
}

/**
 * POST /api/webhooks/meta - Ultra-Fast Ingestion with Redis Queue
 * Omnichannel Support: Facebook Messenger, Post Comments, Instagram DM & WhatsApp Cloud API
 */
export async function POST(req: NextRequest) {
  const start = Date.now();

  try {
    const rawBody = await req.text();
    const signature = req.headers.get('x-hub-signature-256');

    // Verify Meta X-Hub-Signature-256 if APP_SECRET is configured
    const appSecret = process.env.META_APP_SECRET || process.env.FACEBOOK_APP_SECRET;
    if (appSecret) {
      if (signature) {
        const expectedSignature =
          'sha256=' + crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex');
        const sigBuf = Buffer.from(signature);
        const expBuf = Buffer.from(expectedSignature);
        if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
          console.warn('❌ [Meta Webhook] Invalid signature rejected');
          return new Response('Unauthorized: Webhook signature mismatch', { status: 401 });
        }
      } else if (process.env.NODE_ENV === 'production') {
        console.warn('❌ [Meta Webhook] Missing x-hub-signature-256 in production');
        return new Response('Forbidden: Missing signature header', { status: 403 });
      }
    }

    const payload = JSON.parse(rawBody || '{}');
    if (process.env.NODE_ENV !== 'production') {
      console.log('🔔 [Incoming Meta Webhook]', JSON.stringify(payload, null, 2));
    }

    const entry = payload.entry?.[0];
    if (!entry) {
      return NextResponse.json({ received: true, message: 'Empty entry' }, { status: 200 });
    }

    const pageId = entry.id || entry.messaging?.[0]?.recipient?.id;

    // Resolve matching channel & tenant strictly
    let channel: any = null;
    if (pageId) {
      const channelRes = await query(
        `SELECT c.id, c.tenant_id, c.platform, c.channel_identifier, c.channel_name, c.access_token, c.ai_active
         FROM channels c
         WHERE c.channel_identifier = $1
         LIMIT 1;`,
        [String(pageId)]
      );
      if (channelRes.rows.length > 0) {
        channel = channelRes.rows[0];
      }
    }

    // =========================================================================
    // CASE 1: Incoming Facebook Messenger or Instagram DM
    // =========================================================================
    const messagingEvents = entry.messaging || [];
    for (const messagingEvent of messagingEvents) {
      // -----------------------------------------------------------------------
      // Detect Page Admin / Merchant Manual Reply (is_echo: true)
      // Automatic Human Takeover & In-Thread Shortcuts (#on / #off)
      // -----------------------------------------------------------------------
      if (messagingEvent.message?.is_echo) {
        const recipientId = messagingEvent.recipient?.id; // Customer PSID
        const adminText = (messagingEvent.message?.text || '').trim().toLowerCase();

        if (channel && recipientId) {
          if (adminText === '#on' || adminText === '#resume' || adminText === 'ai on' || adminText === 'বট অন') {
            await query(
              `UPDATE conversations SET ai_muted_until = NULL, updated_at = NOW() 
               WHERE channel_id = $1 AND customer_identifier = $2;`,
              [channel.id, String(recipientId)]
            );
            console.log(`[Admin Takeover] AI unmuted/resumed for customer ${recipientId}`);
          } else {
            // Any human reply from Page Inbox / Meta Business Suite -> Auto-Mute AI
            await query(
              `UPDATE conversations SET ai_muted_until = '9999-12-31 23:59:59+00', updated_at = NOW() 
               WHERE channel_id = $1 AND customer_identifier = $2;`,
              [channel.id, String(recipientId)]
            );
            console.log(`[Admin Takeover] Auto-muted AI for customer ${recipientId} because human admin replied`);
          }
        }
        continue;
      }

      if (messagingEvent.message && !messagingEvent.message.is_echo) {
        const senderId = messagingEvent.sender?.id;
        let messageText = messagingEvent.message?.text;

        // Handle Multimodal (Audio voice notes, single or multiple photos & videos)
        const attachments = messagingEvent.message.attachments || [];
        const audioAttachment = attachments.find((a: any) => a.type === 'audio');
        const imageAttachments = attachments.filter((a: any) => a.type === 'image');
        const videoAttachments = attachments.filter((a: any) => a.type === 'video');
        let matchedProductId: string | undefined;
        let matchedProductIds: string[] = [];
        let totalEstimatedPrice: number | undefined;

        if (audioAttachment) {
          try {
            const transcription = await transcribeVoiceNote(audioAttachment.payload?.url);
            const transcribedNote = `[ভয়েস নোট ট্রান্সক্রিপশন]: ${transcription.text}`;
            messageText = messageText ? `${messageText} ${transcribedNote}` : transcribedNote;
          } catch (e) {}
        }

        if (imageAttachments.length > 0 || videoAttachments.length > 0) {
          try {
            // Fetch live catalog for this specific channel and tenant (up to 100 products for complete 60-70+ coverage)
            let catalogProducts: any[] = [];
            if (channel) {
              const catRes = await query(
                `SELECT id, title, price, stock, category, description, rag_knowledge, image_url, sku
                 FROM products
                 WHERE tenant_id = $1 AND (channel_id IS NULL OR channel_id = $2) AND is_active = TRUE
                 ORDER BY created_at DESC LIMIT 100;`,
                [channel.tenant_id, channel.id]
              );
              catalogProducts = catRes.rows;
            }

            const imageUrls = imageAttachments.map((a: any) => a.payload?.url).filter(Boolean);
            const videoUrl = videoAttachments[0]?.payload?.url;

            const mediaResult = await identifyProductsFromMedia({
              imageUrls,
              videoUrl,
              catalogProducts,
            });

            if (mediaResult.items && mediaResult.items.length > 0) {
              matchedProductId = mediaResult.items[0].matchedProductId || undefined;
              matchedProductIds = mediaResult.items
                .map((it) => it.matchedProductId)
                .filter(Boolean) as string[];
              totalEstimatedPrice = mediaResult.totalPrice;

              if (mediaResult.items.length === 1) {
                const item = mediaResult.items[0];
                const ragInfo = item.matchedProduct?.rag_knowledge
                  ? ` | র্যাক নলেজ: ${item.matchedProduct.rag_knowledge}`
                  : '';
                const visionHeader = `[গ্রাহক পণ্যের ছবি পাঠিয়েছেন: ${item.imageUrl}] [শনাক্তকৃত পণ্য]: ${item.matchedProductTitle} (মূল্য: ৳${item.unitPrice} | লাইভ স্টক: প্রস্তুত আছে${ragInfo}) [ছবি বিশ্লেষণ]: ${item.detectedSummary}`;
                messageText = messageText
                  ? `${visionHeader} [গ্রাহকের প্রশ্ন]: ${messageText}`
                  : `${visionHeader} [গ্রাহকের প্রশ্ন]: এই পণ্যটি স্টকে আছে কিনা এবং এর দাম কত?`;
              } else {
                // Customer sent 2 or 3+ images
                const itemsList = mediaResult.items
                  .map(
                    (it, idx) =>
                      `  - ছবি #${idx + 1}: ${it.matchedProductTitle} (মূল্য: ৳${it.unitPrice} | স্টক: প্রস্তুত | বর্ণনা: ${it.detectedSummary})`
                  )
                  .join('\n');
                const visionHeader = `[গ্রাহক মোট ${mediaResult.items.length}টি পণ্যের ছবি পাঠিয়েছেন]\n${itemsList}\n[সবগুলো পণ্যের সর্বমোট মূল্য]: ৳${mediaResult.totalPrice}`;
                messageText = messageText
                  ? `${visionHeader}\n[গ্রাহকের প্রশ্ন]: ${messageText}`
                  : `${visionHeader}\n[গ্রাহকের প্রশ্ন]: এই পণ্যগুলোর আলাদা দাম এবং সর্বমোট কত পড়বে? কীভাবে অর্ডার করব?`;
              }
            } else if (videoUrl) {
              const visionHeader = `[গ্রাহক পণ্যের ভিডিও পাঠিয়েছেন: ${videoUrl}] [ভিডিও স্ট্যাটাস]: ভিডিওতে দৃশ্যমান আকর্ষণীয় পণ্যটি আমাদের কালেকশনে প্রস্তুত রয়েছে।`;
              messageText = messageText
                ? `${visionHeader} [গ্রাহকের প্রশ্ন]: ${messageText}`
                : `${visionHeader} [গ্রাহকের প্রশ্ন]: ভিডিওর এই পণ্যটির দাম কত এবং কীভাবে অর্ডার করব?`;
            }
          } catch (e: any) {
            console.error('Webhook media processing error:', e.message);
            if (!messageText) {
              messageText = `[গ্রাহক পণ্যের ছবি পাঠিয়েছেন] অনুগ্রহ করে এই পণ্যের দাম ও স্টক নিশ্চিত করুন।`;
            }
          }
        }

        if (channel && senderId && messageText && channel.ai_active !== false) {
          // Extract referral post_id / ad_id if customer sent message from a Facebook Ad or Post CTA
          const referralPostId =
            messagingEvent.referral?.ads_context_data?.post_id ||
            messagingEvent.postback?.referral?.ads_context_data?.post_id ||
            messagingEvent.referral?.post_id ||
            messagingEvent.postback?.referral?.post_id ||
            messagingEvent.referral?.ad_id ||
            messagingEvent.postback?.referral?.ad_id ||
            messagingEvent.referral?.ref ||
            messagingEvent.postback?.referral?.ref ||
            undefined;

          // Enqueue into Resilient Redis FIFO Queue with auto-retry
          await enqueueWebhookJob('customer_message', {
            tenantId: channel.tenant_id,
            channelId: channel.id,
            pageId: String(pageId),
            senderId: String(senderId),
            messageText,
            matchedProductId,
            matchedProductIds,
            imageUrl: imageAttachments[0]?.payload?.url,
            imageUrls: imageAttachments.map((a: any) => a.payload?.url).filter(Boolean),
            videoUrl: videoAttachments[0]?.payload?.url,
            totalEstimatedPrice,
            referralPostId,
            accessToken: channel.access_token || process.env.META_ACCESS_TOKEN || process.env.META_PAGE_ACCESS_TOKEN || '',
          });
        }
      }
    }

    // =========================================================================
    // CASE 2: Incoming Facebook Post Comment & WhatsApp (feed & messages changes)
    // =========================================================================
    if (entry.changes && Array.isArray(entry.changes)) {
      for (const change of entry.changes) {
        // Facebook Post Comment (feed changes)
        if (change.field === 'feed') {
          const val = change.value;
          if (val && val.item === 'comment' && val.verb !== 'remove') {
            const commentId = val.comment_id;
            const postId = val.post_id || val.parent_id || 'general_post';
            const commenterId = val.from?.id;
            const commenterName = val.from?.name || 'Facebook User';
            const commentText = val.message;
            const postMessage = val.post?.message;

            const isOwnPage = commenterId === pageId || commenterId === channel?.channel_identifier;

            if (channel && commentId && commentText && !isOwnPage && channel.ai_active !== false) {
              console.log(`💬 [Comment Queued] Post: ${postId} | Commenter: ${commenterName} ("${commentText}")`);

              // Enqueue comment processing into Redis Queue
              await enqueueWebhookJob('facebook_comment', {
                tenantId: channel.tenant_id,
                channelId: channel.id,
                postId: String(postId),
                commentId: String(commentId),
                customerName: commenterName,
                customerId: commenterId,
                commentText,
                postMessage,
                mediaUrl: val.photo || null,
                permalinkUrl: val.link || null,
                accessToken: channel.access_token || process.env.META_ACCESS_TOKEN || process.env.META_PAGE_ACCESS_TOKEN || '',
              });
            }
          }
        }

        // WhatsApp Business Cloud API Message Ingestion
        if (change.field === 'messages') {
          const val = change.value;
          const phoneNumberId = val?.metadata?.phone_number_id;
          const waMessage = val?.messages?.[0];

          const displayPhone = val?.metadata?.display_phone_number?.replace(/[\s\-\+\(\)]/g, '') || '';
          if (phoneNumberId && waMessage) {
            const waChannelRes = await query(
              `SELECT c.id, c.tenant_id, c.access_token, c.ai_active
               FROM channels c
               WHERE (
                 c.channel_identifier = $1 
                 OR c.channel_identifier = $2
                 OR (LENGTH($2) >= 10 AND RIGHT(c.channel_identifier, 10) = RIGHT($2, 10))
                 OR (LENGTH($1) >= 10 AND RIGHT(c.channel_identifier, 10) = RIGHT($1, 10))
               ) AND c.platform = 'whatsapp'
               LIMIT 1;`,
              [String(phoneNumberId), String(displayPhone)]
            );

            if (waChannelRes.rows.length > 0 && waChannelRes.rows[0].ai_active !== false) {
              const waChannel = waChannelRes.rows[0];
              const senderPhone = waMessage.from; // e.g. 8801700000000
              const waText = waMessage.text?.body || '';

              if (waText && senderPhone) {
                console.log(`📱 [WhatsApp Queued] From: ${senderPhone} ("${waText}")`);
                await enqueueWebhookJob('customer_message', {
                  tenantId: waChannel.tenant_id,
                  channelId: waChannel.id,
                  platform: 'whatsapp',
                  pageId: String(phoneNumberId),
                  senderId: String(senderPhone),
                  customerName: val.contacts?.[0]?.profile?.name || `WhatsApp ${senderPhone}`,
                  messageText: waText,
                  accessToken: waChannel.access_token || process.env.META_ACCESS_TOKEN || process.env.META_PAGE_ACCESS_TOKEN || '',
                });
              }
            }
          }
        }
      }
    }

    const duration = Date.now() - start;

    // Fast acknowledgement to Meta within 10-25ms
    return NextResponse.json(
      { received: true, queued: true, durationMs: duration },
      { status: 200, headers: { 'X-Response-Time': `${duration}ms` } }
    );
  } catch (error: any) {
    console.error('Webhook ingestion error:', error);
    return NextResponse.json({ received: true, error: error.message }, { status: 200 });
  }
}
