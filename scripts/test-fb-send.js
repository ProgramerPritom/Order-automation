require('dotenv').config();

async function testFbSend() {
  const token = process.env.META_ACCESS_TOKEN;
  const recipientId = '28831760923088460'; // Shohajina Sadik Suchana

  console.log('Testing Graph API send to recipient:', recipientId);
  console.log('Using token prefix:', token ? token.slice(0, 15) : 'NONE');

  const res = await fetch(`https://graph.facebook.com/v19.0/me/messages?access_token=${token}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      recipient: { id: recipientId },
      message: { text: 'Test from ShopPilot debugging' }
    })
  });

  const data = await res.json();
  console.log('Facebook Send API Response status:', res.status);
  console.log('Response body:', JSON.stringify(data, null, 2));
}

testFbSend();
