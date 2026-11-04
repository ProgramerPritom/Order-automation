const { Client } = require('pg');
require('dotenv').config();

async function main() {
  const client = new Client({ connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL });
  await client.connect();
  const res = await client.query('SELECT id, title, price, image_url FROM products WHERE tenant_id = $1', ['0562b5e9-54d2-4ac2-8cb1-b1ab8fd9daa7']);
  console.log('Current GrowKins products count:', res.rows.length);
  res.rows.forEach(r => console.log(r.id, '|', r.title, '|', r.price, '|', r.image_url));
  await client.end();
}

main().catch(console.error);

