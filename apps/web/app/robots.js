/* robots.txt — public catalog open to Google/Bing/Brave/AI
   crawlers. There are no account/adult surfaces to hide (v1.0.26);
   only the API path stays out of indexes. */
export default function robots() {
  const base = (process.env.NEXT_PUBLIC_SITE_URL || 'https://mystreamx.site')
    .replace(/\/$/, '');
  return {
    rules: [{ userAgent: '*', allow: '/', disallow: ['/api/'] }],
    sitemap: `${base}/sitemap.xml`,
    host: base,
  };
}
