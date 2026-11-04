const { Client } = require('pg');
require('dotenv').config();

async function main() {
  const client = new Client({ connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL });
  await client.connect();

  await client.query(`
    ALTER TABLE facebook_posts 
    ADD COLUMN IF NOT EXISTS is_ad_campaign BOOLEAN DEFAULT FALSE;
  `);

  console.log('Added is_ad_campaign column to facebook_posts table.');
  await client.end();
}

main().catch(console.error);

