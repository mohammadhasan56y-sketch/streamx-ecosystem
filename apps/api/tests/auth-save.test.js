// Auth + save-path regression test (v1.0.4 login/save fix).
// Proves: setup_required -> first setup -> cross-site cookie attrs ->
// save TMDB key (fake) -> masked read-back -> all admin GET sections ->
// logout clears cookie -> login again -> key persists.
// Needs PGlite (in-memory Postgres):  npm i -D @electric-sql/pglite
// Run: node apps/api/tests/auth-save.test.js
const fs=require('fs'), path=require('path');
const ROOT=path.join(__dirname,'..','..','..');
process.env.DATABASE_URL='postgres://test:test@localhost/test';
process.env.PROVIDER_KEYS_ENCRYPTION_KEY='a'.repeat(64);
process.env.ADMIN_ORIGIN='https://streamx-admin-testing.vercel.app';
process.env.WEB_ORIGIN='https://streamx-web-testing.vercel.app';
process.env.NODE_ENV='production';
// stub provider network: fake TMDB key is rejected, no real network
const realFetch=fetch;
global.fetch=async(url,opts)=>String(url).includes('api.themoviedb.org')
  ? {status:401,ok:false,json:async()=>({status_message:'Invalid API key'}),headers:{get:()=>'application/json'}}
  : realFetch(url,opts);
(async()=>{
  const {PGlite}=await import('@electric-sql/pglite');
  const db=new PGlite();
  await db.exec(fs.readFileSync(path.join(ROOT,'db/fresh-database.sql'),'utf8').replace(/CREATE EXTENSION[^;]+;/,''));
  // stub pg Pool -> PGlite
  class FakePool{
    on(){}
    async query(text,params){ const r=await db.query(text,params||[]); return {rows:r.rows,rowCount:r.affectedRows}; }
  }
  const pgPath=require.resolve('pg',{paths:[path.join(ROOT,'apps/api')]});
  require.cache[pgPath]={exports:{Pool:FakePool}};
  const app=require(path.join(ROOT,'apps/api/src/app.js'));
  const srv=app.listen(0); const base=`http://127.0.0.1:${srv.address().port}`;
  let pass=0,fail=0; const ck=(name,cond,extra='')=>{cond?pass++:fail++;console.log((cond?'PASS':'FAIL'),name,extra);};
  const H={'content-type':'application/json',origin:'https://streamx-admin-testing.vercel.app','x-forwarded-proto':'https'};
  const call=async(method,p,body,cookie)=>{const r=await realFetch(base+p,{method,headers:{...H,...(cookie?{cookie}:{})},body:body?JSON.stringify(body):undefined});
    let d=null;try{d=await r.json()}catch{} return {status:r.status,data:d,headers:r.headers};};
  // 1 status setup_required
  let r=await call('GET','/v1/auth/status'); ck('status setup_required',r.status===200&&r.data.setup_required===true&&r.data.authenticated===false,JSON.stringify(r.data));
  // 2 unauth admin save 401 (reproduces owner bug pre-login)
  r=await call('POST','/v1/admin/api-keys',{provider:'tmdb',apiKey:'fake-test-key-1234'}); ck('unauth save 401',r.status===401);
  r=await call('GET','/v1/admin/dashboard'); ck('unauth dashboard 401',r.status===401);
  // 3 setup
  r=await call('POST','/v1/auth/setup',{username:'owner',password:'test-password-123'});
  ck('setup 201',r.status===201,JSON.stringify(r.data));
  const setCookie=r.headers.get('set-cookie')||'';
  ck('cookie SameSite=None',/SameSite=None/i.test(setCookie),setCookie.replace(/sx_admin=[^;]+/,'sx_admin=<redacted>'));
  ck('cookie Secure',/Secure/i.test(setCookie));
  ck('cookie HttpOnly',/HttpOnly/i.test(setCookie));
  const cookie=setCookie.split(';')[0];
  // 4 status authed
  r=await call('GET','/v1/auth/status',null,cookie); ck('status authenticated',r.data.authenticated===true&&r.data.setup_required===false);
  // 5 setup again 409
  r=await call('POST','/v1/auth/setup',{username:'x',password:'test-password-123'}); ck('second setup 409',r.status===409);
  // 6 save TMDB fake key
  r=await call('POST','/v1/admin/api-keys',{provider:'tmdb',apiKey:'fake-test-key-1234'},cookie);
  ck('save tmdb key',r.status===200&&r.data.ok===true,JSON.stringify(r.data));
  // 7 read back masked, no plaintext
  r=await call('GET','/v1/admin/api-keys',null,cookie);
  const tmdb=(r.data.items||[]).find(i=>i.provider==='tmdb');
  ck('read back masked',!!tmdb&&JSON.stringify(tmdb.masked).includes('1234')&&!JSON.stringify(r.data).includes('fake-test-key'),JSON.stringify(tmdb));
  ck('encryption_key_set true',r.data.encryption_key_set===true);
  // 8 dashboard stats
  r=await call('GET','/v1/admin/dashboard',null,cookie); ck('dashboard 200',r.status===200,JSON.stringify(Object.keys(r.data||{})));
  // 9 all admin GET sections
  const sections=['dashboard','titles','discover','rows','requests','media-providers','api-keys','auto-post','site-seo','security','system','alerts','processing','search?q=test'];
  for(const s of sections){ r=await call('GET','/v1/admin/'+s,null,cookie); ck('GET admin/'+s,r.status===200,'status '+r.status+' '+JSON.stringify(r.data).slice(0,120)); }
  // 10 logout clears + session dead
  r=await call('POST','/v1/auth/logout',{},cookie);
  const clear=r.headers.get('set-cookie')||'';
  ck('logout clear SameSite=None+Secure',/SameSite=None/i.test(clear)&&/Secure/i.test(clear),clear.replace(/sx_admin=[^;]*/,'sx_admin='));
  r=await call('GET','/v1/admin/dashboard',null,cookie); ck('after logout 401',r.status===401);
  // 11 login again
  r=await call('POST','/v1/auth/login',{username:'owner',password:'test-password-123'});
  ck('login again',r.status===200&&!!r.headers.get('set-cookie'));
  const cookie2=(r.headers.get('set-cookie')||'').split(';')[0];
  r=await call('GET','/v1/admin/api-keys',null,cookie2);
  ck('key persists after relogin',JSON.stringify(r.data).includes('1234'));
  // 12 wrong password
  r=await call('POST','/v1/auth/login',{username:'owner',password:'wrong-password'}); ck('wrong password 401',r.status===401);
  console.log(`\nTOTAL ${pass} pass / ${fail} fail`);
  srv.close(); process.exit(fail?1:0);
})().catch(e=>{console.error('HARNESS ERROR',e);process.exit(2)});
