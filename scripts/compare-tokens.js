const { Client } = require('pg');
require('dotenv').config();

async function compareTokens() {
  const envToken = process.env.META_ACCESS_TOKEN;
  const client = new Client({ connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL });
  await client.connect();
  const res = await client.query('SELECT access_token FROM channels WHERE channel_identifier = $1', ['1374129259109200']);
  const dbToken = res.rows[0]?.access_token;

  console.log('ENV token length:', envToken?.length);
  console.log('DB token length:', dbToken?.length);
  console.log('Are they identical?', envToken === dbToken);
  if (envToken !== dbToken) {
    console.log('ENV prefix:', envToken?.slice(0, 20), 'suffix:', envToken?.slice(-10));
    console.log('DB prefix: ', dbToken?.slice(0, 20), 'suffix:', dbToken?.slice(-10));
  }
  await client.end();
}

compareTokens();
