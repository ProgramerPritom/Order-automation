const { Client } = require('pg');
require('dotenv').config();

async function main() {
  const client = new Client({ connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL });
  await client.connect();
  const convId = '0a37a276-008a-4779-bffa-591b54618063';
  const msgs = await client.query('SELECT id, sender_type, content, created_at FROM messages WHERE conversation_id = $1 ORDER BY created_at ASC', [convId]);
  msgs.rows.slice(6).forEach((m, i) => {
    console.log(`\n=== MSG #${i+7} [${m.sender_type}] ${m.created_at.toISOString()} ===`);
    console.log(m.content.slice(0, 200));
  });
  await client.end();
}

main().catch(console.error);
