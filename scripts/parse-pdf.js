const fs = require('fs');
const { PDFParse } = require('pdf-parse');

async function main() {
  const buf = fs.readFileSync('Regenerate picture/product_description_updated.pdf');
  const parser = new PDFParse(new Uint8Array(buf));
  const res = await parser.getText();
  
  let fullText = '';
  if (typeof res === 'string') {
    fullText = res;
  } else if (res.text) {
    fullText = res.text;
  } else if (Array.isArray(res.pages)) {
    fullText = res.pages.map(p => p.text).join('\n\n--- PAGE BREAK ---\n\n');
  } else {
    fullText = JSON.stringify(res, null, 2);
  }
  
  fs.writeFileSync('scripts/pdf_dump.txt', fullText, 'utf-8');
  console.log('Saved scripts/pdf_dump.txt, length:', fullText.length);
}

main().catch(console.error);
