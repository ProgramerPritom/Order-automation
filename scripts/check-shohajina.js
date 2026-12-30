const { Client } = require('pg');
require('dotenv').config();

async function main() {
  const client = new Client({ connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL });
  await client.connect();

  const ch = await client.query('SELECT id, channel_identifier, channel_name, platform, access_token, ai_active FROM channels WHERE tenant_id = $1', ['0562b5e9-54d2-4ac2-8cb1-b1ab8fd9daa7']);
  console.log('Channels in DB:');
  ch.rows.forEach(r => {
    console.log(`- Platform: ${r.platform} | Name: ${r.channel_name} | ID: ${r.channel_identifier} | ai_active: ${r.ai_active}`);
    console.log(`  Token prefix: ${r.access_token ? r.access_token.slice(0, 20) : 'null'}... (length: ${r.access_token ? r.access_token.length : 0})`);
  });

  // Check the last messages for customer Shohajina Sadik Suchana
  const conv = await client.query(`
    SELECT c.id, c.customer_name, c.customer_identifier, c.ai_muted_until 
    FROM conversations c 
    WHERE c.customer_name ILIKE '%Shohajina%' OR c.customer_identifier = '28831768923088460';
  `);
  console.log('\nConversation for Shohajina:', conv.rows);
  if (conv.rows.length > 0) {
    const msgs = await client.query('SELECT sender_type, content, created_at FROM messages WHERE conversation_id = $1 ORDER BY created_at ASC', [conv.rows[0].id]);
    console.log('Messages count:', msgs.rows.length);
    msgs.rows.forEach(m => console.log(`  [${m.sender_type}] ${m.content.slice(0, 100)}... at ${m.created_at}`));
  }

  await client.end();
}

main().catch(console.error);
