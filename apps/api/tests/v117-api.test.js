// v1.0.17 regressions (source-level guards for live-audit bugs):
// Explore All offset, animation-genre truth, hover position,
// honest stats mapping. (auth/premium/ads checks removed
// with the user system in v1.0.26.)
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
let pass = 0, fail = 0;
const check = (name, ok) => {
  if (ok) { pass += 1; console.log('PASS', name); }
  else { fail += 1; console.log('FAIL', name); }
};

const rowView = read('apps/web/features/catalog/RowView.jsx');
check('loadMore offset counts raw fetched, not filtered titles',
  rowView.includes('offset=${fetched}')
  && !rowView.includes('offset=${state.titles.length}'));
check('hasMore uses fetched vs total',
  rowView.includes('(state.fetched ?? state.titles.length) < state.total'));

const computed = read('apps/api/src/services/catalog/computedRows.js');
check('animation genre counts as animation server-side',
  computed.includes("jsonIn('genres', ['Animation'])")
  && computed.includes('eligible_count'));
check('admin rows use same 200 cap as public Explore',
  read('apps/api/src/routes/admin/rows.js').includes('limit: 200'));

const card = read('apps/web/components/catalog/Card.jsx');
check('portrait card, in-poster overlay (no landscape hover-expand, owner v1.0.30)',
  card.includes('portrait poster (2:3)')
  && !card.includes('rect.top - (artH - rect.height)'));

check('media performance from real broken counts',
  read('apps/api/src/routes/admin/mediaProviders.js')
    .includes("health: 'No titles yet'"));
check('security passkey honestly disabled (no WebAuthn verifier)',
  read('apps/api/src/routes/admin/security.js')
    .includes("adminPasskey: 'Not available'")
  && read('apps/api/src/routes/admin/security.js')
    .includes('disabled_not_implemented'));
console.log(`\nv117: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
