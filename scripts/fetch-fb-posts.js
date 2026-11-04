const { Client } = require('pg');
require('dotenv').config();

async function main() {
  const client = new Client({ connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL });
  await client.connect();

  const cRes = await client.query('SELECT channel_identifier, channel_name, access_token FROM channels WHERE tenant_id = $1 AND platform = $2', ['0562b5e9-54d2-4ac2-8cb1-b1ab8fd9daa7', 'facebook']);
  console.log('Channel:', cRes.rows[0]?.channel_identifier, cRes.rows[0]?.channel_name);
  const token = cRes.rows[0]?.access_token;
  const pageId = cRes.rows[0]?.channel_identifier;

  if (token && pageId) {
    const url = `https://graph.facebook.com/v19.0/${pageId}/posts?fields=id,message,created_time,permalink_url,attachments{media_type,title,description,url,subattachments}&limit=10&access_token=${token}`;
    const res = await fetch(url);
    const data = await res.json();
    console.log('FB Graph API Response:', res.status);
    if (data.data) {
      console.log(`Found ${data.data.length} posts on Facebook page:`);
      data.data.forEach(p => {
        console.log(`\nPost ID: ${p.id}`);
        console.log(`Created: ${p.created_time}`);
        console.log(`Message: ${(p.message || '').slice(0, 100)}...`);
        console.log(`Permalink: ${p.permalink_url}`);
        const subCount = p.attachments?.data?.[0]?.subattachments?.data?.length || 0;
        console.log(`Subattachments (Photos in post): ${subCount}`);
      });
    } else {
      console.log('FB API Error or No Posts:', data);
    }
  }

  await client.end();
}

main().catch(console.error);

