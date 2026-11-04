require('dotenv').config();
const d = require('./dataset_preview.json')[0];

async function main() {
  const prompt = `The following Bengali product information was extracted from a PDF which had font encoding distortions (e.g. 'দোম' instead of 'দাম', 'টোকো' instead of 'টাকা', 'সোনোমন' instead of 'সোনামণি', 'খেলতি' instead of 'খেলতে', 'এতি' instead of 'এতে', 'বিোড়' instead of 'বাড়ে', 'কছেু' instead of 'কিছু', 'আমোদর' instead of 'আমাদের').
Please rewrite and correct it into 100% natural, grammatically correct standard Bangla. Keep the exact same meaning, tone, emojis, and structure.

Input:
Short: ${d.short_desc}
Detailed: ${d.detailed_desc}
Features: ${JSON.stringify(d.features)}
Benefits: ${d.benefits}

Return a valid JSON object with keys:
"short_desc": "...",
"detailed_desc": "...",
"features": ["..."],
"benefits": "..."`;

  const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-3-flash-preview:generateContent?key=' + process.env.GEMINI_API_KEY, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json' } })
  });
  const data = await res.json();
  console.log(data.candidates[0].content.parts[0].text);
}

main().catch(console.error);

