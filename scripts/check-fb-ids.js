require('dotenv').config();

async function checkIds() {
  const token = process.env.META_ACCESS_TOKEN;
  
  // Check /me
  const meRes = await fetch(`https://graph.facebook.com/v19.0/me?access_token=${token}`);
  const meData = await meRes.json();
  console.log('GET /me:', meData);

  // Check 1374129259109200
  const chRes = await fetch(`https://graph.facebook.com/v19.0/1374129259109200?access_token=${token}`);
  console.log('GET /1374129259109200:', await chRes.json());

  // Check 61594269686452
  const pageRes = await fetch(`https://graph.facebook.com/v19.0/61594269686452?access_token=${token}`);
  console.log('GET /61594269686452:', await pageRes.json());
}

checkIds();
