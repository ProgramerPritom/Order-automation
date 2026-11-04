const { Client } = require('pg');
require('dotenv').config();

async function main() {
  const client = new Client({ connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL });
  await client.connect();

  const ppm = await client.query(`
    SELECT column_name, data_type 
    FROM information_schema.columns 
    WHERE table_name = 'post_product_mappings';
  `);
  console.log('post_product_mappings columns:', ppm.rows.map(r => r.column_name).join(', '));

  await client.end();
}

main().catch(console.error);
