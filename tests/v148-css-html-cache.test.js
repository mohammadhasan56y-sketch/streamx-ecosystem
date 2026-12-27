// v1.0.49 owner: Vercel free domain CSS load হয় না, page ভাঙা।
// Root cause: prerendered HTML CDN-এ ~20h stale (Age header),
// পুরনো deploy-এর CSS chunk reference; নতুন deploy-এর পর chunk
// 404 হলে unstyled page। HTML সবসময় revalidate, static immutable।
const test=require('node:test');const assert=require('node:assert');
const fs=require('node:fs');const path=require('node:path');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
test('version 1.0.50 everywhere',()=>{
  for(const p of ['package.json','apps/web/package.json','apps/admin/package.json','apps/api/package.json','apps/worker/package.json'])
    assert.equal(JSON.parse(read(p)).version,'1.0.53',p);});
test('web+admin HTML revalidates, static excluded',()=>{
  for(const app of ['web','admin']){
    const c=read(`apps/${app}/next.config.mjs`);
    assert.ok(c.includes("CDN-Cache-Control"),app);
    assert.ok(c.includes('must-revalidate'),app);
    assert.ok(c.includes('_next/static'),app+' static excluded');}});
test('CSS imported in root layout',()=>{
  const l=read('apps/web/app/layout.jsx');
  assert.ok(l.includes("import './preview.css'"));
  assert.ok(l.includes("import './globals.css'"));});
