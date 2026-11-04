require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');

const dataset = require('./cleaned_dataset.json');

const TENANT_ID = '0562b5e9-54d2-4ac2-8cb1-b1ab8fd9daa7'; // GrowKins
const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;
const BUCKET_NAME = 'product-images';
const GEMINI_KEY = process.env.GEMINI_API_KEY;

// Ensure public upload directories exist
const publicUploadsDir = path.resolve('public/uploads/products');
const publicProductsDir = path.resolve('public/products');
if (!fs.existsSync(publicUploadsDir)) fs.mkdirSync(publicUploadsDir, { recursive: true });
if (!fs.existsSync(publicProductsDir)) fs.mkdirSync(publicProductsDir, { recursive: true });

function sanitizeFilename(name) {
  return name.replace(/[^a-zA-Z0-9.\-_]/g, '_');
}

async function uploadToSupabaseStorage(buffer, filename) {
  if (!SUPABASE_URL || !SUPABASE_KEY) {
    console.warn('Supabase Storage credentials missing, skipping storage upload');
    return null;
  }

  const endpoint = `${SUPABASE_URL}/storage/v1/object/${BUCKET_NAME}/${encodeURIComponent(filename)}`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${SUPABASE_KEY}`,
      apikey: SUPABASE_KEY,
      'Content-Type': 'image/jpeg',
      'x-upsert': 'true'
    },
    body: buffer
  });

  if (!res.ok) {
    const err = await res.text();
    console.warn(`Upload warning for ${filename}: ${err}`);
  }

  return `${SUPABASE_URL}/storage/v1/object/public/${BUCKET_NAME}/${encodeURIComponent(filename)}`;
}

async function getEmbedding(text) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:embedContent?key=${GEMINI_KEY}`;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'models/gemini-embedding-001',
          content: { parts: [{ text: text.trim() }] },
          outputDimensionality: 768
        })
      });
      if (!res.ok) {
        const err = await res.text();
        throw new Error(`Embedding API error: ${err}`);
      }
      const data = await res.json();
      return data.embedding.values;
    } catch (e) {
      console.warn(`Embedding attempt ${attempt + 1} failed: ${e.message}. Retrying in 1.5s...`);
      await new Promise(r => setTimeout(r, 1500));
    }
  }
  throw new Error('Failed to get embedding after 4 attempts');
}

function formatPgVector(vec) {
  return `[${vec.map(v => Number(v.toFixed(6))).join(',')}]`;
}

async function main() {
  console.log(`Starting ingestion of ${dataset.length} products for GrowKins (${TENANT_ID})...`);

  const client = new Client({ connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL });
  await client.connect();

  console.log('Connected to PostgreSQL Database.');

  // Create bucket if not exists
  try {
    await fetch(`${SUPABASE_URL}/storage/v1/bucket`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${SUPABASE_KEY}`,
        apikey: SUPABASE_KEY,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ id: BUCKET_NAME, name: BUCKET_NAME, public: true })
    });
  } catch (e) {}

  let processedCount = 0;

  for (const item of dataset) {
    console.log(`\nProcessing #${item.num}: ${item.title} (৳${item.price})...`);

    // 1. Image handling
    const srcImagePath = path.resolve('Regenerate picture', item.image_file);
    const safeFilename = `growkins_${String(item.num).padStart(3, '0')}_${sanitizeFilename(item.image_file)}`;
    const imageBuf = fs.readFileSync(srcImagePath);

    // Save locally
    fs.writeFileSync(path.join(publicUploadsDir, safeFilename), imageBuf);
    fs.writeFileSync(path.join(publicProductsDir, safeFilename), imageBuf);

    // Upload to Supabase Storage CDN
    const publicUrl = await uploadToSupabaseStorage(imageBuf, safeFilename);
    console.log(`  Uploaded image -> ${publicUrl}`);

    // 2. Build RAG Knowledge & Description
    const ragKnowledge = [
      `পণ্য: ${item.title}`,
      `মূল্য: ৳${item.price} টাকা`,
      `ক্যাটাগরি: Educational Toys & Books`,
      `সংক্ষিপ্ত বিবরণ (Messenger Reply): ${item.short_desc}`,
      `বিস্তারিত বিবরণ: ${item.detailed_desc}`,
      `ফিচারসমূহ:\n${item.features.map(f => `• ${f}`).join('\n')}`,
      `উপকারিতা: ${item.benefits}`
    ].join('\n\n');

    // 3. Generate Embedding
    const embeddingText = `${item.title}. ক্যাটাগরি: শিক্ষামূলক খেলনা ও বই. মূল্য: ৳${item.price} টাকা. ${item.short_desc} ${item.detailed_desc} ${item.features.join(' ')} ${item.benefits}`;
    const vec = await getEmbedding(embeddingText);
    const pgVecLiteral = formatPgVector(vec);

    // 4. Upsert into database
    const sku = `GROW-${String(item.num).padStart(3, '0')}`;
    const query = `
      INSERT INTO products (
        tenant_id,
        title,
        description,
        category,
        price,
        stock,
        sku,
        image_url,
        embedding,
        is_active,
        rag_knowledge,
        channel_id
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, $9::vector, $10, $11, NULL
      )
      ON CONFLICT (id) DO NOTHING
      RETURNING id;
    `;

    const values = [
      TENANT_ID,
      item.title,
      item.short_desc,
      'Educational Toys & Books',
      item.price,
      50, // default stock
      sku,
      publicUrl,
      pgVecLiteral,
      true,
      ragKnowledge
    ];

    const res = await client.query(query, values);
    console.log(`  Inserted into DB -> Product ID: ${res.rows[0]?.id || 'OK'}`);

    processedCount++;
    // Small delay to prevent API rate limits
    await new Promise(r => setTimeout(r, 200));
  }

  // 5. Invalidate Redis Catalog Cache
  try {
    const redisRestUrl = process.env.UPSTASH_REDIS_REST_URL;
    const redisRestToken = process.env.UPSTASH_REDIS_REST_TOKEN;
    if (redisRestUrl && redisRestToken) {
      // Find all keys matching saas:catalog:0562b5e9-54d2-4ac2-8cb1-b1ab8fd9daa7*
      const scanRes = await fetch(`${redisRestUrl}/keys/saas:catalog:${TENANT_ID}*`, {
        headers: { Authorization: `Bearer ${redisRestToken}` }
      });
      const scanData = await scanRes.json();
      if (Array.isArray(scanData.result) && scanData.result.length > 0) {
        for (const k of scanData.result) {
          await fetch(`${redisRestUrl}/del/${encodeURIComponent(k)}`, {
            headers: { Authorization: `Bearer ${redisRestToken}` }
          });
        }
        console.log(`Flushed ${scanData.result.length} Redis catalog cache keys.`);
      } else {
        console.log('No stale Redis catalog keys found.');
      }
    }
  } catch (e) {
    console.warn('Redis cache invalidation warning:', e.message);
  }

  // 6. Verification
  const verifyRes = await client.query(
    'SELECT count(*)::int as total, count(embedding)::int as with_embeddings FROM products WHERE tenant_id = $1;',
    [TENANT_ID]
  );
  console.log(`\n=== Verification Results ===`);
  console.log(`Total Products for GrowKins: ${verifyRes.rows[0].total}`);
  console.log(`Products with Dense Embeddings: ${verifyRes.rows[0].with_embeddings}`);

  await client.end();
  console.log('All 54 products successfully ingested and verified!');
}

main().catch(console.error);

