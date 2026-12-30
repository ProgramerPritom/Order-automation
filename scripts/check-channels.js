const { Client } = require('pg');
require('dotenv').config();

async function main() {
  const client = new Client({ connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL });
  await client.connect();
  const res = await client.query('SELECT * FROM channels WHERE tenant_id = $1', ['0562b5e9-54d2-4ac2-8cb1-b1ab8fd9daa7']);
  console.log('Channels count:', res.rows.length);
  res.rows.forEach(r => {
    console.log({
      id: r.id,
      platform: r.platform,
      channel_identifier: r.channel_identifier,
      token_prefix: r.access_token ? r.access_token.slice(0, 15) : null,
      token_len: r.access_token ? r.access_token.length : 0,
      ai_active: r.ai_active
    });
  });
  await client.end();
}

main().catch(console.error);
