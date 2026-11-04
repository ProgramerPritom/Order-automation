const { Client } = require('pg');
require('dotenv').config();

async function main() {
  const client = new Client({ connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL });
  await client.connect();

  const tenantId = '0562b5e9-54d2-4ac2-8cb1-b1ab8fd9daa7';
  const targetPostId = '1374129259109200_122125330611475656';

  // Clear previous campaign posts for this tenant
  await client.query('UPDATE facebook_posts SET is_ad_campaign = FALSE WHERE tenant_id = $1', [tenantId]);

  // Set the chosen post as active ad campaign
  await client.query('UPDATE facebook_posts SET is_ad_campaign = TRUE WHERE tenant_id = $1 AND post_id = $2', [tenantId, targetPostId]);

  const res = await client.query('SELECT post_id, is_ad_campaign, substring(message, 1, 80) as msg FROM facebook_posts WHERE tenant_id = $1 AND is_ad_campaign = TRUE', [tenantId]);
  console.log('Active Campaign Post:', res.rows[0]);

  await client.end();
}

main().catch(console.error);

