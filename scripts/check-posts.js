const { Client } = require('pg');
require('dotenv').config();

async function main() {
  const client = new Client({ connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL });
  await client.connect();
  const res = await client.query('SELECT post_id, message, permalink_url, created_time FROM facebook_posts WHERE tenant_id = $1', ['0562b5e9-54d2-4ac2-8cb1-b1ab8fd9daa7']);
  console.log('Posts count for GrowKins:', res.rows.length);
  res.rows.forEach(r => console.log(r.post_id, '|', (r.message || '').slice(0, 60), '|', r.permalink_url));
  await client.end();
}

main().catch(console.error);

