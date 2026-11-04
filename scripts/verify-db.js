require('dotenv').config();
const { Client } = require('pg');

async function testRag() {
  const client = new Client({ connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL });
  await client.connect();

  const TENANT_ID = '0562b5e9-54d2-4ac2-8cb1-b1ab8fd9daa7';

  // 1. Total count
  const countRes = await client.query('SELECT count(*)::int as total FROM products WHERE tenant_id = $1', [TENANT_ID]);
  console.log(`Total Products in DB: ${countRes.rows[0].total}`);

  // 2. Sample 5 products
  const sampleRes = await client.query(`
    SELECT title, price, sku, image_url, substring(description, 1, 80) as short_desc 
    FROM products 
    WHERE tenant_id = $1 
    ORDER BY sku ASC 
    LIMIT 5;
  `, [TENANT_ID]);

  console.log('\nSample Products:');
  sampleRes.rows.forEach(r => {
    console.log(`- [${r.sku}] ${r.title} | ৳${r.price}`);
    console.log(`  Img: ${r.image_url}`);
    console.log(`  Desc: ${r.short_desc}...`);
  });

  // 3. Test Product 54 specifically
  const p54Res = await client.query('SELECT title, price, sku, image_url, description FROM products WHERE sku = $1 AND tenant_id = $2', ['GROW-054', TENANT_ID]);
  console.log('\nProduct #54 Check:');
  console.log(p54Res.rows[0]);

  await client.end();
}

testRag().catch(console.error);

