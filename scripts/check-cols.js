const { Client } = require('pg');
require('dotenv').config();

async function main() {
  const client = new Client({ connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL });
  await client.connect();
  const res = await client.query("SELECT column_name FROM information_schema.columns WHERE table_name = 'conversations'");
  console.log('Conversations columns:', res.rows.map(r => r.column_name));
  await client.end();
}

main().catch(console.error);
