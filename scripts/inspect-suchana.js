const { Client } = require('pg');
require('dotenv').config();

async function main() {
  const client = new Client({ connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL });
  await client.connect();

  const convId = '0a37a276-008a-4779-bffa-591b54618063';
  const c = await client.query('SELECT * FROM conversations WHERE id = $1', [convId]);
  console.log('Conversation:', c.rows[0]);

  const msgs = await client.query('SELECT * FROM messages WHERE conversation_id = $1 ORDER BY created_at ASC', [convId]);
  console.log(`\nMessages count: ${msgs.rows.length}`);
  msgs.rows.forEach(m => {
    console.log(`\n[${m.sender_type}] ${m.created_at}:`);
    console.log(m.content);
  });

  await client.end();
}

main().catch(console.error);
