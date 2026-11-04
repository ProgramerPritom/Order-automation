const { Client } = require('pg');
require('dotenv').config();

async function main() {
  const client = new Client({ connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL });
  await client.connect();

  const token = process.env.META_ACCESS_TOKEN;
  await client.query(`
    UPDATE channels 
    SET access_token = $1, ai_active = TRUE, updated_at = NOW() 
    WHERE tenant_id = '0562b5e9-54d2-4ac2-8cb1-b1ab8fd9daa7' AND platform = 'facebook';
  `, [token]);

  console.log('Updated Facebook channel access token in database.');

  // Also sync all recent posts into facebook_posts
  const postsUrl = `https://graph.facebook.com/v19.0/1374129259109200/posts?fields=id,message,created_time,permalink_url,attachments{media_type,url,media}&limit=25&access_token=${token}`;
  const pRes = await fetch(postsUrl);
  const pData = await pRes.json();
  if (pData.data) {
    for (const p of pData.data) {
      const mediaUrl = p.attachments?.data?.[0]?.media?.image?.src || null;
      await client.query(`
        INSERT INTO facebook_posts (tenant_id, channel_id, post_id, message, media_url, permalink_url, created_time, updated_at)
        VALUES ('0562b5e9-54d2-4ac2-8cb1-b1ab8fd9daa7', '9c27c824-aee0-44a4-9d19-1f06c9a3882f', $1, $2, $3, $4, $5, NOW())
        ON CONFLICT (tenant_id, post_id) DO UPDATE SET 
          message = EXCLUDED.message,
          media_url = COALESCE(EXCLUDED.media_url, facebook_posts.media_url),
          permalink_url = EXCLUDED.permalink_url,
          updated_at = NOW();
      `, [p.id, p.message || '', mediaUrl, p.permalink_url, p.created_time ? new Date(p.created_time) : new Date()]);
    }
    console.log(`Synced ${pData.data.length} live Facebook posts into facebook_posts table.`);
  }

  await client.end();
}

main().catch(console.error);

