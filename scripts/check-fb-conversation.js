const { Client } = require('pg');
require('dotenv').config();

async function checkFbConversation() {
  const token = process.env.META_ACCESS_TOKEN;
  const pageId = '1374129259109200';
  const recipientId = '28831760923088460';

  // Get conversations from Page
  const convUrl = `https://graph.facebook.com/v19.0/${pageId}/conversations?fields=id,snippet,updated_time,senders,messages{id,message,created_time,from,attachments}&limit=10&access_token=${token}`;
  const res = await fetch(convUrl);
  const data = await res.json();

  if (!data.data) {
    console.log('Error fetching convs:', data);
    return;
  }

  for (const c of data.data) {
    const isSuchana = c.senders?.data?.some(s => s.id === recipientId || s.name?.includes('Shohajina') || s.name?.includes('Suchana'));
    if (isSuchana) {
      console.log(`Found Suchana's FB Conversation ID: ${c.id}`);
      console.log(`Snippet: ${c.snippet}`);
      console.log(`Updated time: ${c.updated_time}`);
      console.log('Recent messages from Graph API:');
      c.messages?.data?.forEach(m => {
        console.log(`[${m.from?.name || m.from?.id}] ${m.created_time}: ${m.message || (m.attachments ? '[ATTACHMENT]' : '[NO TEXT]')}`);
      });
      return;
    }
  }

  console.log('Could not find Suchana in top 10 conversations. Listing top 5:');
  data.data.slice(0, 5).forEach(c => {
    console.log(c.id, c.senders?.data?.map(s => `${s.name} (${s.id})`), c.snippet);
  });
}

checkFbConversation();
