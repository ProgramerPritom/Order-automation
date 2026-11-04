const fs = require('fs');

let code = fs.readFileSync('src/lib/ai-sales-engine.ts', 'utf8');

const oldBlock = `    // Check if customer came from a specific mapped video post
    let mappedProductContext = '';
    if (referralPostId) {
      try {
        const mappedRes = await query(
          \`SELECT p.id, p.title, p.price, p.stock, p.sku, p.description, p.rag_knowledge
           FROM post_product_mappings ppm
           JOIN products p ON ppm.product_id = p.id
           WHERE ppm.post_id = $1 AND ppm.tenant_id = $2
           LIMIT 1;\`,
          [referralPostId, tenantId]
        );
        if (mappedRes.rows.length > 0) {
          const mp = mappedRes.rows[0];
          mappedProductContext = \`
[কাস্টমার ফেসবুকের যে নির্দিষ্ট ভিডিও/পোস্ট দেখে মেসেজ দিয়েছেন তার লিঙ্কড পণ্য (100% নিশ্চিত)]:
- পণ্যের নাম: \${mp.title}
- নির্ধারিত মূল্য: ৳\${mp.price}
- বর্তমান লাইভ স্টক: \${mp.stock} পিস
- পণ্যের বিবরণ: \${mp.description || 'N/A'}
\${mp.rag_knowledge ? \`- পণ্যের বিস্তারিত এআই র্যাক নলেজ (RAG Knowledge / স্পেসিফিকেশন): \${mp.rag_knowledge}\` : ''}
(কাস্টমার যখন এই পণ্যটির তথ্য, সাইজ, উপাদান বা মূল্য জানতে চাইবে, নিশ্চিতভাবে এই লিঙ্কড পণ্যের র্যাক নলেজ ও মূল্য দেখে নির্ভুল তথ্য দাও।)
\`;
        }
      } catch (e) {
        console.warn('Could not query post_product_mappings in sales engine:', e);
      }
    }`;

const newBlock = `    // Check if customer came from a specific referral post, OR use active ad campaign post
    let mappedProductContext = '';
    let targetPostId = referralPostId;

    if (!targetPostId) {
      try {
        const activeCampaignRes = await query(
          \`SELECT post_id, message FROM facebook_posts 
           WHERE tenant_id = $1 AND is_ad_campaign = TRUE 
           ORDER BY updated_at DESC LIMIT 1;\`,
          [tenantId]
        );
        if (activeCampaignRes.rows.length > 0) {
          targetPostId = activeCampaignRes.rows[0].post_id;
        }
      } catch (e) {}
    }

    if (targetPostId) {
      try {
        const mappedRes = await query(
          \`SELECT p.id, p.title, p.price, p.stock, p.sku, p.description, p.rag_knowledge
           FROM post_product_mappings ppm
           JOIN products p ON ppm.product_id = p.id
           WHERE ppm.post_id = $1 AND ppm.tenant_id = $2
           LIMIT 1;\`,
          [targetPostId, tenantId]
        );
        if (mappedRes.rows.length > 0) {
          const mp = mappedRes.rows[0];
          mappedProductContext = \`
[কাস্টমার ফেসবুকের যে নির্দিষ্ট বিজ্ঞাপন/পোস্ট দেখে মেসেজ দিয়েছেন তার লিঙ্কড পণ্য]:
- পণ্যের নাম: \${mp.title}
- নির্ধারিত মূল্য: ৳\${mp.price}
- বর্তমান লাইভ স্টক: \${mp.stock} পিস
- পণ্যের বিবরণ: \${mp.description || 'N/A'}
\${mp.rag_knowledge ? \`- পণ্যের বিস্তারিত এআই র্যাক নলেজ (RAG Knowledge / স্পেসিফিকেশন): \${mp.rag_knowledge}\` : ''}
(কাস্টমার যখন এই পণ্যটির তথ্য, সাইজ, উপাদান বা মূল্য জানতে চাইবে, নিশ্চিতভাবে এই লিঙ্কড পণ্যের র্যাক নলেজ ও মূল্য দেখে নির্ভুল তথ্য দাও।)
\`;
        } else {
          const postRes = await query(
            \`SELECT message FROM facebook_posts WHERE post_id = $1 AND tenant_id = $2 LIMIT 1;\`,
            [targetPostId, tenantId]
          );
          if (postRes.rows.length > 0 && postRes.rows[0].message) {
            mappedProductContext = \`
[কাস্টমার ফেসবুকের যে প্রধান লাইভ বিজ্ঞাপন/পোস্ট দেখে মেসেজ পাঠিয়েছেন তার বিবরণ]:
"\${postRes.rows[0].message.slice(0, 500)}"
(এই পোস্টে GrowKins-এর সম্পূর্ণ শিক্ষামূলক খেলনা ও বইয়ের কালেকশন প্রমোট করা হচ্ছে। কাস্টমার এই বিজ্ঞাপনের যেকোনো ছবি বা প্রোডাক্ট সম্পর্কে জিজ্ঞাসা করলে ক্যাটালগ দেখে বিনম্র ভাষায় সঠিক দাম ও বিবরণ জানাও।)
\`;
          }
        }
      } catch (e) {
        console.warn('Could not query post context in sales engine:', e);
      }
    }`;

// Normalize line endings for replacement
const normalizedCode = code.replace(/\r\n/g, '\n');
const normalizedOld = oldBlock.replace(/\r\n/g, '\n');
const normalizedNew = newBlock.replace(/\r\n/g, '\n');

if (normalizedCode.includes(normalizedOld)) {
  const updated = normalizedCode.replace(normalizedOld, normalizedNew);
  fs.writeFileSync('src/lib/ai-sales-engine.ts', updated, 'utf8');
  console.log('Successfully patched ai-sales-engine.ts with Ad Campaign Post context!');
} else {
  console.error('Could not find oldBlock in ai-sales-engine.ts');
}

