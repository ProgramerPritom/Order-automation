const fs = require('fs');

const text = fs.readFileSync('scripts/pypdf_dump.txt', 'utf8');

// Split by pages or numbered headers
const lines = text.split('\n');

const products = [];
let current = null;

// Convert Bengali numerals to English
function bnToEn(str) {
  const map = { '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4', '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9' };
  return str.replace(/[০-৯]/g, s => map[s]);
}

for (let i = 0; i < lines.length; i++) {
  const line = lines[i].trim();
  const m = line.match(/^([০-৯0-9]+)\.\s*(.+)/);
  if (m) {
    if (current) products.push(current);
    current = {
      num: parseInt(bnToEn(m[1])),
      rawHeader: m[2],
      fullText: [line]
    };
  } else if (current) {
    if (!line.startsWith('--- PAGE') && !line.startsWith('-- ') && !line.includes('Educational Toys — Product Description Library') && !line.includes('Growkins — প্রতিটি')) {
      current.fullText.push(line);
    }
  }
}
if (current) products.push(current);

console.log('Total parsed products:', products.length);
products.forEach(p => {
  console.log(`\nProduct #${p.num}: Header: ${p.rawHeader}`);
  const combined = p.fullText.join('\n');
  const hasShort = combined.includes('সংক্ষিপ্ত');
  const hasDetail = combined.includes('বিস্তারিত') || combined.includes('বিণর্ণনা');
  const hasFeatures = combined.includes('ফিচার');
  const hasBenefits = combined.includes('উপকারিতা') || combined.includes('উপকারতা');
  console.log(`  Short: ${hasShort}, Detail: ${hasDetail}, Features: ${hasFeatures}, Benefits: ${hasBenefits}`);
});

