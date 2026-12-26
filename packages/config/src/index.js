// @streamx/config — public, non-secret site constants shared by
// web/admin. Secrets and per-environment values NEVER live here;
// they stay in each deployment's env (NEXT_PUBLIC_* for public
// values, server env / Secure Vault for the rest).
module.exports = {
  SITE_NAME: 'STREAMX',
  SITE_URL: 'https://mystreamx.site',
  ADMIN_URL: 'https://admin.mystreamx.site',
  TELEGRAM_URL: 'https://t.me/MyStreamX02',
  THEME_COLOR: '#060607',
};
