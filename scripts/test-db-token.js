const { Client } = require('pg');
require('dotenv').config();

async function testDbToken() {
  const client = new Client({ connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL });
  await client.connect();
  const res = await client.query('SELECT access_token FROM channels WHERE channel_identifier = $1', ['1374129259109200']);
  const dbToken = res.rows[0]?.access_token;

  console.log('Testing DB Token...');
  const meRes = await fetch(`https://graph.facebook.com/v19.0/me?access_token=${dbToken}`);
  console.log('DB token status:', meRes.status);
  console.log('DB token response:', await meRes.json());

  console.log('\nTesting DB Token Send to Suchana...');
  const sendRes = await fetch(`https://graph.facebook.com/v19.0/me/messages?access_token=${dbToken}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      recipient: { id: '28831760923088460' },
      message: { text: 'Test with DB token' }
    })
  });
  console.log('DB token send status:', sendRes.status);
  console.log('DB token send response:', await sendRes.json());

  await client.end();
}

testDbToken();
