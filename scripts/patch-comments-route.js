const fs = require('fs');

let file = fs.readFileSync('src/app/api/comments/route.ts', 'utf8').replace(/\r\n/g, '\n');

const target = `      return NextResponse.json({
        success: true,
        message: \`"\${product.title}" সফলভাবে এই পোস্টের সাথে লিংক করা হয়েছে\`,
        linkedProduct: product,
      });
    }

    return NextResponse.json({ error: 'Invalid action' }, { status: 400 });`;

const replacement = `      return NextResponse.json({
        success: true,
        message: \`"\${product.title}" সফলভাবে এই পোস্টের সাথে লিংক করা হয়েছে\`,
        linkedProduct: product,
      });
    }

    if (action === 'set_ad_campaign') {
      const { postId } = body;
      if (!postId) {
        return NextResponse.json({ error: 'postId is required' }, { status: 400 });
      }

      // Clear previous ad campaign for tenant
      await query(\`UPDATE facebook_posts SET is_ad_campaign = FALSE WHERE tenant_id = $1;\`, [auth.tenantId]);

      // Set selected post as primary ad campaign
      await query(
        \`UPDATE facebook_posts SET is_ad_campaign = TRUE, updated_at = NOW() WHERE tenant_id = $1 AND post_id = $2;\`,
        [auth.tenantId, postId]
      );

      return NextResponse.json({
        success: true,
        message: 'বিজ্ঞাপনের মূল পোস্টটি সফলভাবে সিলেক্ট করা হয়েছে',
        activeCampaignPostId: postId,
      });
    }

    return NextResponse.json({ error: 'Invalid action' }, { status: 400 });`;

if (file.includes(target)) {
  file = file.replace(target, replacement);
  fs.writeFileSync('src/app/api/comments/route.ts', file, 'utf8');
  console.log('Successfully patched src/app/api/comments/route.ts');
} else {
  console.error('Target not found in src/app/api/comments/route.ts');
}

