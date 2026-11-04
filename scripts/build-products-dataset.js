const fs = require('fs');
const path = require('path');

const imgDir = path.resolve('Regenerate picture');
const allImages = fs.readdirSync(imgDir).filter(f => f.endsWith('.jpg'));

function bnToEn(str) {
  const map = { '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4', '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9' };
  return String(str).replace(/[০-৯]/g, s => map[s]);
}

const text = fs.readFileSync('scripts/pypdf_dump.txt', 'utf8');
const lines = text.split('\n');

const rawProducts = [];
let current = null;

for (let i = 0; i < lines.length; i++) {
  const line = lines[i].trim();
  const m = line.match(/^([০-৯0-9]+)\.\s*(.+)/);
  if (m) {
    if (current) rawProducts.push(current);
    current = {
      num: parseInt(bnToEn(m[1])),
      rawHeader: m[2],
      lines: [line]
    };
  } else if (current) {
    if (!line.startsWith('--- PAGE') && !line.startsWith('-- ') && !line.includes('Educational Toys — Product Description Library') && !line.includes('Growkins — প্রতিটি')) {
      current.lines.push(line);
    }
  }
}
if (current) rawProducts.push(current);

// Manual image map overrides for any fuzzy or special cases
const manualImageMap = {
  1: '10 in 1 Polygon Busy Cube.jpg',
  2: 'Gyan Box Set.jpg',
  3: '7 in 1 Busy Cube.jpg',
  4: 'Intelligent Book + Writing Tablet + Magic Water Book + Flash Card Combo.jpg',
  5: 'Gyan Box + Writing Tablet Combo.jpg',
  6: 'Flash Card + Writing Tablet.jpg',
  7: '7in1-Busy Cube + Mini Bead Maze.jpg',
  8: 'Educational Board + 5 Books + Flash Card.jpg',
  9: 'LED Drawing Board + ১০ Page Drawing Book.jpg',
  10: 'Vegetable Cutter.jpg',
  11: 'Multifunctional Educational Board.jpg',
  12: 'Kids Sticky Dart Board.jpg',
  13: 'Fidget Spinning Ball.jpg',
  14: 'Finger Arithmetic Board.jpg',
  15: '6 in 1 Logic Board.jpg',
  16: 'Fishing Lacing Board.jpg',
  17: 'Talking Flash Card.jpg',
  18: 'Magnetic Color Classification Board.jpg',
  19: 'Magnetic Stick Blocks.jpg',
  20: 'Mini Bead Maze.jpg',
  21: 'Alphabet Pin Board.jpg',
  22: 'Kids Punching Bag.jpg',
  23: 'Wooden Memory Chess Game.jpg',
  24: 'Word Spelling Game.jpg',
  25: 'Space Busy Book.jpg',
  26: 'Baby Balance Cycle with handle.jpg',
  27: 'Baby Balance Cycle.jpg',
  28: 'Frog Math Balance Toy.jpg',
  29: 'Miniature Speeding Car.jpg',
  30: 'Two in One Digital Clock.jpg',
  31: 'Fishing Four Post.jpg',
  32: 'Xylophone Hand Knock Piano.jpg',
  33: 'Three in One Column.jpg',
  34: 'Water Floating Pen.jpg',
  35: 'Wooden Rainbow Tower.jpg',
  36: 'Puzzle Tower.jpg',
  37: 'Birthday Set.jpg',
  38: 'New Born Baby Set.jpg',
  39: 'Dancing Cactus Toy.jpg',
  40: 'Animal Pin Board.jpg',
  41: 'Cloth Books for Kids.jpg',
  42: 'Digital Train.jpg',
  43: 'Duck Slide Track.jpg',
  44: 'Flying Ball.jpg',
  45: 'Flying Doll.jpg',
  46: 'Police Car.jpg',
  47: 'Wooden Lacing Stringing Beads.jpg',
  48: 'Mini Projector.jpg',
  49: 'Triangular Sensory Busy Cube.jpg',
  50: 'Sticky Wall Walker.jpg',
  51: 'Wooden Puzzle Boards.jpg',
  52: 'Vegetable Cutter wooden.jpg',
  53: 'lacing_beads_packet_growkins.jpg',
  54: 'Personalized Story Board.jpg'
};

const finalDataset = [];

for (const raw of rawProducts) {
  const content = raw.lines.join('\n');
  
  // Extract price
  let price = 0;
  // Check for price pattern like ৳৮৮০ or ৳১,০৫০ or প্রায় ৳৭৫০
  const priceMatches = content.match(/৳\s*([০-৯0-9,]+)/g);
  if (priceMatches && priceMatches.length > 0) {
    const rawPriceStr = priceMatches[0].replace(/[^০-৯0-9]/g, '');
    const enPriceStr = bnToEn(rawPriceStr);
    price = parseFloat(enPriceStr) || 0;
  }
  
  // Extract title
  let title = raw.rawHeader.split('—')[0].trim();
  if (raw.num === 4) {
    title = 'Intelligent Book + Writing Tablet + Magic Water Book + Flash Card Combo';
  }
  // Remove "প্রায়" or extra info from title
  title = title.replace(/\s*—.*$/, '').trim();
  
  // Extract Short Description
  let shortDesc = '';
  const shortMatch = content.match(/সংক্ষিপ্ত বিবিরণ:\s*([\s\S]*?)(?=বিস্তারত বিণর্ণনা|বিস্তারিত)/i);
  if (shortMatch) {
    shortDesc = shortMatch[1].trim();
  }
  
  // Extract Detailed Description
  let detailedDesc = '';
  const detailMatch = content.match(/(?:বিস্তারত বিণর্ণনা|বিস্তারিত বিবরণ)\s*([\s\S]*?)(?=ফিচারসমূহ|ফিচার)/i);
  if (detailMatch) {
    detailedDesc = detailMatch[1].trim();
  }
  
  // Extract Features
  const features = [];
  const featMatches = content.match(/✅\s*([^\n\r]+)/g);
  if (featMatches) {
    featMatches.forEach(f => features.push(f.replace(/^✅\s*/, '').trim()));
  }
  
  // Extract Benefits
  let benefits = '';
  const benMatch = content.match(/(?:উপকারিতা|উপকারতা):\s*([\s\S]*?)(?=(?:•|\n---|\n[০-৯0-9]+\.|$))/i);
  if (benMatch) {
    benefits = benMatch[1].replace(/•/g, '').trim();
  }
  
  const imgFile = manualImageMap[raw.num];
  const imgExists = fs.existsSync(path.join(imgDir, imgFile));
  
  finalDataset.push({
    num: raw.num,
    title,
    price,
    short_desc: shortDesc,
    detailed_desc: detailedDesc,
    features,
    benefits,
    image_file: imgFile,
    image_exists: imgExists
  });
}

// Add Product 53: Wooden Lacing Beads (Packet Edition)
finalDataset.push({
  num: 53,
  title: 'Wooden Lacing Beads (Packet Edition)',
  price: 600,
  short_desc: 'জি, Wooden Lacing Beads (Packet Edition)-এর দাম ৬০০ টাকা। 🧵 রঙিন কাঠের পুঁতিগুলো সুতোয় গাঁথার মাধ্যমে আপনার সোনামণি সূক্ষ্ম মোটর স্কিল ও মনযোগ বাড়াতে পারবে। প্যাকেটের ছবি ও ভিডিও দেখতে চাইলে পাঠাতে পারি।',
  detailed_desc: 'নানা আকৃতি ও রঙের বড় কাঠের পুঁতি সুতোর মাথার কাঠের সুই দিয়ে গেঁথে মালা, ব্রেসলেট বা প্যাটার্ন বানানোর খেলা। প্যাকেট সংস্করণে বহনযোগ্য ও সহজে গুছিয়ে রাখার সুবিধা রয়েছে।',
  features: [
    'বড় আকারের রঙিন কাঠের পুঁতির সেট',
    'কাঠের মাথাসহ লেইসিং সুতো — গাঁথা সহজ',
    'প্যাটার্ন ও ডিজাইন বানানোর খেলা',
    'নিরাপদ মসৃণ ফিনিশ ও ট্রাভেল ফ্রেন্ডলি প্যাকেট'
  ],
  benefits: 'হাতের সূক্ষ্ম নিয়ন্ত্রণ (লেখা শেখার প্রস্তুতি), মনোযোগ ও প্যাটার্ন চেনার ক্ষমতা বাড়ে।',
  image_file: manualImageMap[53],
  image_exists: fs.existsSync(path.join(imgDir, manualImageMap[53]))
});

// Add Product 54: Personalized Story Board
finalDataset.push({
  num: 54,
  title: 'Personalized Story Board',
  price: 980,
  short_desc: 'জি, Personalized Story Book-এর দাম ৯৮০ টাকা। 📖 আপনার সোনামণির নাম, ছবি আর বয়স দিয়ে তৈরি এই গল্পের বইয়ে নায়ক হবে আপনার বাচ্চাই! পছন্দের থিমও বেছে নিতে পারবেন — যেমন মহাকাশ অভিযান বা জঙ্গল সাফারি। অর্ডার করতে চাইলে বাচ্চার নাম ও পছন্দ জানাতে পারেন! 😊',
  detailed_desc: 'এটি একটি সম্পূর্ণ কাস্টম-তৈরি হার্ডকভার গল্পের বই — অর্ডারের পর আপনার সন্তানের নাম, ছবি ও বয়স অনুযায়ী বিশেষভাবে বানানো হয়। পৃষ্ঠা সংখ্যা: ১৮-২৪ পৃষ্ঠা (প্রিমিয়াম আর্ট পেপার, গ্লসি ফিনিশ)। কভার: শক্ত হার্ডকভার, সহজে নষ্ট হয় না। উপযুক্ত বয়স: ২ থেকে ১০ বছর। উপলব্ধ থিম: মহাকাশ অভিযান (Space Adventure), ম্যাজিক জঙ্গল (Jungle Safari), ডাইনোসর পার্ক (Dino World), সুপারহিরো জার্নি (Superhero Quest)।',
  features: [
    'সম্পূর্ণ কাস্টম-তৈরি হার্ডকভার গল্পের বই',
    'বাচ্চার নাম, ছবি ও বয়স দিয়ে গল্পে বাচ্চার চরিত্র',
    '১৮-২৪ পৃষ্ঠা প্রিমিয়াম আর্ট পেপার ও গ্লসি ফিনিশ',
    '৪টি রোমাঞ্চকর থিম (মহাকাশ, জঙ্গল, ডাইনোসর, সুপারহিরো)',
    'কাস্টমাইজেশনের জন্য প্রয়োজন: পূর্ণ নাম, ছবি, বয়স ও থিম'
  ],
  benefits: 'বই পড়ার প্রতি প্রবল আগ্রহ তৈরি করে, পড়া, শব্দভাণ্ডার ও আত্মবিশ্বাস বাড়ে। আজীবন রাখার মতো সেরা স্মরণীয় উপহার।',
  image_file: manualImageMap[54],
  image_exists: fs.existsSync(path.join(imgDir, manualImageMap[54]))
});

console.log('Final Dataset Count:', finalDataset.length);
let missingImgs = 0;
let zeroPrices = 0;
finalDataset.forEach(d => {
  if (!d.image_exists) {
    console.log(`Missing Image for #${d.num}: ${d.title} (${d.image_file})`);
    missingImgs++;
  }
  if (d.price <= 0) {
    console.log(`Zero price for #${d.num}: ${d.title}`);
    zeroPrices++;
  }
});

console.log(`Total missing images: ${missingImgs}, zero prices: ${zeroPrices}`);
fs.writeFileSync('scripts/dataset_preview.json', JSON.stringify(finalDataset, null, 2), 'utf-8');
console.log('Saved scripts/dataset_preview.json');

