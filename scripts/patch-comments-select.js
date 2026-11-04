const fs = require('fs');

let file = fs.readFileSync('src/app/api/comments/route.ts', 'utf8').replace(/\r\n/g, '\n');

file = file.replace(
  `      SELECT p.id, p.post_id, p.message, p.media_url, p.permalink_url, p.comment_count, 
             p.created_time, p.updated_at,
             c.channel_name, COALESCE(c.platform, 'facebook') as platform,`,
  `      SELECT p.id, p.post_id, p.message, p.media_url, p.permalink_url, p.comment_count, 
             p.created_time, p.updated_at, COALESCE(p.is_ad_campaign, FALSE) as is_ad_campaign,
             c.channel_name, COALESCE(c.platform, 'facebook') as platform,`
);

file = file.replace(
  `GROUP BY p.id, c.channel_name, c.platform`,
  `GROUP BY p.id, p.is_ad_campaign, c.channel_name, c.platform`
);

fs.writeFileSync('src/app/api/comments/route.ts', file, 'utf8');
console.log('Updated comments route with is_ad_campaign in SELECT and GROUP BY');

