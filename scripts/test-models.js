require('dotenv').config();
const key = process.env.GEMINI_API_KEY;
const candidates = [
  'gemini-3.1-flash-lite',
  'gemini-3.5-flash',
  'gemini-3.8-flash',
  'gemini-flash-latest',
  'gemini-pro-latest',
  'gemini-3-flash-preview'
];

async function test() {
  for (const model of candidates) {
    try {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts: [{ text: 'Ping' }] }] })
      });
      const data = await res.json();
      if (res.ok) {
        console.log(`✅ ${model} works! ${data.candidates[0].content.parts[0].text.trim()}`);
      } else {
        console.log(`❌ ${model} failed: ${data.error?.message?.slice(0, 80)}`);
      }
    } catch(e) {
      console.log(`❌ ${model} exception: ${e.message}`);
    }
  }
}
test();

