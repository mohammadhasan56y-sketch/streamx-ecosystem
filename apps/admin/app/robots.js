/* Admin is private: no crawler, ever (metadata noindex too). */
export default function robots() {
  return { rules: [{ userAgent: '*', disallow: '/' }] };
}
