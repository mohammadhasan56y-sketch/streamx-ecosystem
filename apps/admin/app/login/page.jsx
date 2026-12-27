'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { apiSend } from '@/lib/api';
import { cachedAuth, rememberAuth, forgetAuth } from '@/components/shell/authCache';
import { ThemeToggle } from '@/components/shell/ThemeToggle';

// Admin entry gate. The locked preview has one login card (.bscreen/.lcard);
// production needs two states behind that same card:
//  - setup_required (no admin row yet): first-run owner account creation
//  - otherwise: normal username/password login
// Already signed-in owners are forwarded straight to /dashboard.
export default function Page() {
  const router = useRouter();
  const [mode, setMode] = useState('checking'); // checking|setup|login|offline
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // Sign-in method options. Password is the connected method;
  // Face ID / fingerprint / PC QR / email code / recovery code
  // show honestly as not connected until the API reports them
  // (auth/status methods) — clicking one never fakes a sign-in.
  const [method, setMethod] = useState('password');
  const [methods, setMethods] = useState({});
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [methodNote, setMethodNote] = useState('');

  useEffect(() => {
    // Known signed-in owner: straight into the shell (it verifies in
    // the background; a real logged-out answer clears the hint and
    // comes back here, so this cannot loop).
    if (cachedAuth()) { router.replace('/dashboard'); return; }
    let alive = true;
    apiSend('/auth/status', 'GET').then(r => {
      if (!alive) return;
      if (!r.ok || !r.data || r.data.connected === false) { setMode('offline'); return; }
      if (r.data.authenticated) {
        rememberAuth(r.data.admin?.username || 'Owner');
        router.replace('/dashboard'); return;
      }
      forgetAuth();
      setMethods(r.data.methods || r.data.signin_methods || {});
      setMode(r.data.setup_required ? 'setup' : 'login');
    });
    return () => { alive = false; };
  }, [router]);

  const submit = async e => {
    e.preventDefault();
    setError('');
    if (mode === 'setup') {
      if (password.length < 10) { setError('Password must be at least 10 characters'); return; }
      if (password !== confirm) { setError('Passwords do not match'); return; }
    }
    setBusy(true);
    const r = await apiSend(mode === 'setup' ? '/auth/setup' : '/auth/login',
      'POST', { username: username.trim(), password });
    setBusy(false);
    if (r.ok) { rememberAuth(username.trim() || 'Owner'); router.replace('/dashboard'); }
    else if (r.status === 409) { setMode('login'); setError('Admin already set up — sign in'); }
    else setError(r.error || 'Sign-in failed');
  };

  const methodOn = id => methods[id] === true || methods[id] === 'on'
    || methods[id] === 'ready';
  const pickMethod = id => {
    setMethod(id); setMethodNote(''); setError('');
    if (id === 'face-id' && !methodOn('face_id') && !methodOn('passkey')) {
      setMethodNote('Face ID is not connected yet — no passkey is registered for the admin account. Sign in with password below; passkey setup lives in Security after sign-in.');
    } else if (id === 'fingerprint' && !methodOn('fingerprint') && !methodOn('passkey')) {
      setMethodNote('Fingerprint is not connected yet — no passkey is registered for the admin account. Sign in with password below.');
    } else if (id === 'pc-qr' && !methodOn('pc_qr')) {
      setMethodNote('PC QR sign-in is not connected yet — the QR pairing backend is not live. Sign in with password below.');
    }
  };
  const sendEmailCode = async () => {
    setMethodNote(''); setBusy(true);
    const r = await apiSend('/auth/email-code', 'POST', { email: email.trim() });
    setBusy(false);
    if (r.ok) { setCodeSent(true); setMethodNote('Code sent — check your email and enter it below.'); }
    else setMethodNote(`Email code is not connected yet — ${r.error}. Sign in with password below.`);
  };
  const verifyCode = async (kind) => {
    setMethodNote(''); setBusy(true);
    const r = await apiSend(kind === 'recovery' ? '/auth/recovery-code' : '/auth/email-code/verify',
      'POST', { email: email.trim(), code: code.trim() });
    setBusy(false);
    if (r.ok) { rememberAuth(r.data?.admin?.username || 'Owner'); router.replace('/dashboard'); }
    else setMethodNote(kind === 'recovery'
      ? `Recovery code sign-in is not connected yet — ${r.error}. Sign in with password below.`
      : `Code not accepted — ${r.error}`);
  };

  const setup = mode === 'setup';
  return (
    <main className="bscreen" style={{ minHeight: '100dvh' }}>
      <div className="login-theme"><ThemeToggle /></div>
      <form className="lcard" onSubmit={submit}>
        <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 12 }}>
          <div className="mark" style={{ width: 44, height: 44, fontSize: 23 }}><img src="/brand/streamx-mark.svg" alt="STREAMX" style={{ width: '72%', height: '72%', display: 'block' }} /></div>
        </div>
        <h1>STREAMX Admin</h1>
        <div className="lsub">
          {mode === 'checking' ? 'Checking…' : setup
            ? 'First setup · create the owner account'
            : 'Owner only · admin.mystreamx.site'}
        </div>
        {mode === 'offline' ? (
          <div className="pp-note red" style={{ marginBottom: 14 }}>
            Database/API not connected yet. Check the API deployment and
            DATABASE_URL, then reload this page.
          </div>
        ) : null}
        {error ? <div className="pp-note red" role="alert" style={{ marginBottom: 14 }}>{error}</div> : null}
        {mode === 'setup' || mode === 'login' ? (
          <>
            <label className="field" style={{ marginBottom: 14 }}><span>Username</span>
              <input id="username" className="inp" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={username}
                onChange={e => setUsername(e.target.value)} required /></label>
            <label className="field" style={{ marginBottom: setup ? 14 : 18 }}>
              <span>{setup ? 'Password (at least 10 characters)' : 'Password'}</span>
              <input id="password" className="inp" type="password"
                autoComplete={setup ? 'new-password' : 'current-password'}
                value={password} onChange={e => setPassword(e.target.value)} required /></label>
            {setup ? (
              <label className="field" style={{ marginBottom: 18 }}><span>Confirm password</span>
                <input id="confirm" className="inp" type="password" autoComplete="new-password"
                  value={confirm} onChange={e => setConfirm(e.target.value)} required /></label>
            ) : null}
            <button type="submit" className="btn primary" style={{ width: '100%' }}
              disabled={busy || !username.trim() || !password || (setup && !confirm)}>
              {busy ? <span className="spin" /> : null}
              {setup ? 'Create owner account' : 'Sign in'}</button>
            {!setup ? (
              <div style={{ marginTop: 18 }}>
                <div className="small muted" style={{ textAlign: 'center', marginBottom: 10 }}>
                  Other sign-in options</div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  {[['face-id', 'Face ID'], ['fingerprint', 'Fingerprint'],
                    ['pc-qr', 'PC QR · phone Face ID'], ['email-code', 'Email code'],
                    ['recovery', 'Recovery code'], ['password', 'Password']]
                    .map(([id, label]) => (
                      <button key={id} type="button"
                        className={`btn sm${method === id ? ' primary' : ''}`}
                        onClick={() => pickMethod(id)}>{label}</button>
                    ))}
                </div>
                {method === 'pc-qr' ? (
                  <div style={{ marginTop: 12, border: '1.5px dashed var(--line2)',
                    borderRadius: 14, padding: 18, textAlign: 'center' }}>
                    <div style={{ fontSize: 30, lineHeight: 1 }}>▦</div>
                    <div className="small muted" style={{ marginTop: 8 }}>
                      {methodOn('pc_qr')
                        ? 'Scan with your phone and confirm with Face ID.'
                        : 'QR pairing is not connected yet — no live QR code to scan.'}
                    </div>
                  </div>) : null}
                {method === 'email-code' || method === 'recovery' ? (
                  <div style={{ marginTop: 12, display: 'grid', gap: 10 }}>
                    {method === 'email-code' ? (
                      <label className="field" style={{ marginBottom: 0 }}><span>Email</span>
                        <input className="inp" type="email" autoComplete="email"
                          value={email} onChange={e => setEmail(e.target.value)} /></label>
                    ) : null}
                    {method === 'email-code' && !codeSent ? (
                      <button type="button" className="btn" disabled={busy || !email.trim()}
                        onClick={sendEmailCode}>
                        {busy ? <span className="spin" /> : null}Send email code</button>
                    ) : (<>
                      <label className="field" style={{ marginBottom: 0 }}>
                        <span>{method === 'recovery' ? 'Recovery code' : 'Email code'}</span>
                        <input className="inp mono" value={code}
                          autoComplete="one-time-code"
                          onChange={e => setCode(e.target.value)} /></label>
                      <button type="button" className="btn primary"
                        disabled={busy || !code.trim()}
                        onClick={() => verifyCode(method)}>
                        {busy ? <span className="spin" /> : null}
                        {method === 'recovery' ? 'Sign in with recovery code' : 'Verify code'}</button>
                    </>)}
                  </div>) : null}
                {methodNote ? (
                  <div className="pp-note" style={{ marginTop: 12 }} role="status">
                    <span>{methodNote}</span></div>) : null}
              </div>
            ) : null}
          </>
        ) : null}
      </form>
    </main>
  );
}
