// One provider-status rule for API Keys + Auto Post (was duplicated
// in both pages and could drift): the API check result wins over a
// stale saved status. Returns ready | failed | unchecked |
// not-connected.
export function providerStatusOf(k) {
  if (!k) return 'not-connected';
  const check = k.check || k.lastCheck || k.last_check || {};
  const cs = String(check.status || k.checkStatus || k.check_status || '').toLowerCase();
  if (cs === 'ready' || cs === 'ok' || cs === 'connected') return 'ready';
  if (cs === 'failed' || cs === 'error') return 'failed';
  const s = String(k.status || '').toLowerCase();
  if (s === 'ready' || k.connected === true) return 'ready';
  if (s === 'failed' || s === 'error') return 'failed';
  if (s === 'unchecked' || s === 'saved') return 'unchecked';
  if (s === 'not_connected' || s === 'not-connected') return 'not-connected';
  return k.saved ? 'unchecked' : 'not-connected';
}

export function providerCheckNote(k) {
  if (!k) return '';
  const check = k.check || k.lastCheck || k.last_check || {};
  return check.note || check.error || k.check_note || k.note || k.error || k.checkNote || '';
}
