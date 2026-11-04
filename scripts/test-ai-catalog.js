require('dotenv').config();
const { query } = require('../src/lib/db');

async function testCatalogRetrieval() {
  const tenantId = '0562b5e9-54d2-4ac2-8cb1-b1ab8fd9daa7';
  const prodRes = await query(
    `SELECT id, title, price, stock, sku, description, image_url, rag_knowledge 
     FROM products 
     WHERE tenant_id = $1 AND is_active = TRUE 
     ORDER BY sku ASC 
     LIMIT 100;`,
    [tenantId]
  );

  console.log(`AI Engine Catalog Retrieval: Loaded ${prodRes.rows.length} active products for GrowKins!`);
  console.log('First product:', prodRes.rows[0].title, '- Price:', prodRes.rows[0].price);
  console.log('54th product:', prodRes.rows[53].title, '- Price:', prodRes.rows[53].price);
}

testCatalogRetrieval().catch(console.error);
