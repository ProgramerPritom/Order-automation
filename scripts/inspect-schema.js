const { Client } = require('pg');
require('dotenv').config();

async function main() {
  const client = new Client({ connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL });
  await client.connect();
  const res = await client.query(`
    SELECT column_name, data_type, udt_name, is_nullable, column_default 
    FROM information_schema.columns 
    WHERE table_name = 'products' 
    ORDER BY ordinal_position
  `);
  console.log('Products columns:');
  res.rows.forEach(r => console.log(`  ${r.column_name}: ${r.data_type} (${r.udt_name}), nullable=${r.is_nullable}, default=${r.column_default}`));
  await client.end();
}

main().catch(console.error);

