require('dotenv').config();

async function main() {
  const token = process.env.META_ACCESS_TOKEN;
  const postId = '1374129259109200_122125330611475656';
  const url = `https://graph.facebook.com/v19.0/${postId}?fields=id,message,created_time,permalink_url,attachments{media_type,title,description,url,subattachments}&access_token=${token}`;
  const res = await fetch(url);
  const data = await res.json();
  console.log('Post ID:', data.id);
  console.log('Full Message:\n', data.message);
  console.log('\nPermalink:', data.permalink_url);
  const subs = data.attachments?.data?.[0]?.subattachments?.data || [];
  console.log('\nAttached images count:', subs.length);
}

main().catch(console.error);

