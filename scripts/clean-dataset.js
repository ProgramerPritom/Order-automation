require('dotenv').config();
const fs = require('fs');

const rawDataset = require('./dataset_preview.json');

const CANDIDATE_MODELS = [
  'gemini-3.5-flash',
  'gemini-3.1-flash-lite',
  'gemini-3-flash-preview'
];

async function cleanBatch(items) {
  const prompt = `The following Bengali product information was extracted from a PDF which had font encoding distortions (e.g. 'দোম' instead of 'দাম', 'টোকো' instead of 'টাকা', 'সোনোমন' instead of 'সোনামণি', 'খেলতি' instead of 'খেলতে', 'এতি' instead of 'এতে', 'বিোড়' instead of 'বাড়ে', 'কছেু' instead of 'কিছু', 'আমোদর' instead of 'আমাদের', 'শশু' instead of 'শিশু', 'তিোলো-চোবি' instead of 'তালা-চাবি', 'সট' instead of 'সেট', 'বিই' instead of 'বই').
Please rewrite and correct each item into 100% natural, grammatically correct standard Bangla. Keep the exact same meaning, emojis, tone, and details.

Items to correct:
${JSON.stringify(items.map(it => ({
  num: it.num,
  title: it.title,
  short_desc: it.short_desc,
  detailed_desc: it.detailed_desc,
  features: it.features,
  benefits: it.benefits
})), null, 2)}

Return a valid JSON array of objects with the exact same 'num' and keys:
[
  {
    "num": ...,
    "short_desc": "...",
    "detailed_desc": "...",
    "features": ["..."],
    "benefits": "..."
  }
]`;

  let lastErr = null;
  for (const model of CANDIDATE_MODELS) {
    try {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${process.env.GEMINI_API_KEY}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: 'application/json' }
        })
      });

      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`${model} error (${res.status}): ${errText}`);
      }

      const data = await res.json();
      const text = data.candidates[0].content.parts[0].text;
      return JSON.parse(text);
    } catch (err) {
      lastErr = err;
      console.warn(`Model ${model} failed, trying next...`);
    }
  }

  throw lastErr || new Error('All models failed');
}

async function main() {
  const cleanedMap = {};
  const cacheFile = 'scripts/cleaned_cache.json';
  if (fs.existsSync(cacheFile)) {
    try {
      const cached = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
      Object.assign(cleanedMap, cached);
      console.log(`Loaded ${Object.keys(cleanedMap).length} cached items.`);
    } catch(e) {}
  }

  const batchSize = 6;
  const toProcess = rawDataset.filter(d => d.num <= 52 && !cleanedMap[d.num]);

  console.log(`Need to clean ${toProcess.length} items with Gemini...`);

  for (let i = 0; i < toProcess.length; i += batchSize) {
    const batch = toProcess.slice(i, i + batchSize);
    console.log(`Processing batch ${Math.floor(i / batchSize) + 1} (${batch.map(b => b.num).join(', ')})...`);
    
    let success = false;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const results = await cleanBatch(batch);
        for (const r of results) {
          cleanedMap[r.num] = r;
        }
        fs.writeFileSync(cacheFile, JSON.stringify(cleanedMap, null, 2), 'utf8');
        console.log(`Batch finished. Total cleaned: ${Object.keys(cleanedMap).length}`);
        success = true;
        break;
      } catch (e) {
        console.error(`Attempt ${attempt + 1} failed:`, e.message);
        await new Promise(res => setTimeout(res, 3000));
      }
    }
    if (!success) {
      console.error(`Failed to clean batch (${batch.map(b => b.num).join(', ')}) after 3 attempts.`);
    }
  }

  // Combine into final cleaned dataset
  const finalCleaned = rawDataset.map(item => {
    if (cleanedMap[item.num]) {
      const c = cleanedMap[item.num];
      return {
        ...item,
        short_desc: c.short_desc || item.short_desc,
        detailed_desc: c.detailed_desc || item.detailed_desc,
        features: c.features || item.features,
        benefits: c.benefits || item.benefits
      };
    }
    return item;
  });

  fs.writeFileSync('scripts/cleaned_dataset.json', JSON.stringify(finalCleaned, null, 2), 'utf8');
  console.log('Successfully saved scripts/cleaned_dataset.json with 54 products!');
}

main().catch(console.error);
