require('dotenv').config();

async function main() {
  const token = process.env.META_ACCESS_TOKEN;
  const pageId = '1374129259109200';
  const url = `https://graph.facebook.com/v19.0/${pageId}/posts?fields=id,message,created_time,permalink_url,attachments{media_type,title,description,url,subattachments}&limit=10&access_token=${token}`;
  const res = await fetch(url);
  const data = await res.json();
  console.log('Status with .env META_ACCESS_TOKEN:', res.status);
  if (data.data) {
    console.log(`Found ${data.data.length} posts:`);
    data.data.forEach(p => {
      console.log(`\nID: ${p.id}`);
      console.log(`Message: ${(p.message || '').slice(0, 100)}...`);
      console.log(`Permalink: ${p.permalink_url}`);
      console.log(`Subattachments: ${p.attachments?.data?.[0]?.subattachments?.data?.length || 0}`);
    });
  } else {
    console.log(data);
  }
}

main().catch(console.error);

