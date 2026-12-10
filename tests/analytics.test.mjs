import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const source = readFileSync(new URL('../assets/inquiry-analytics.js',import.meta.url),'utf8')
  .replace('export function trackInquiry','function trackInquiry');
const origin='https://aurix.com.tw', pref='aurix-analytics-consent', id='G-BM92FLQ73B';
function storage() {
  const values = new Map();
  return { getItem:k=>values.get(k)??null, setItem:(k,v)=>values.set(k,v) };
}
function fixture({url=origin+'/inquiry',canonical=origin+'/inquiry',local=storage(),session=storage()}={}) {
  const events={},tabs={},tags=[],panels=[],footer=[];
  const window={ localStorage:local,sessionStorage:session,addEventListener:(k,fn)=>tabs[k]=fn };
  const document={
    querySelector:s=>s.includes('canonical')?{href:canonical}:s==='.footer-bottom'?{append:v=>footer.push(v)}:s==='.inquiry-analytics'?panels[0]:null,
    head:{append:v=>tags.push(v)},body:{append:v=>panels.push(v)},
    createElement:()=>({setAttribute(){},addEventListener(k,fn){this[k]=fn},remove(){panels.splice(0,1)}}),
    addEventListener:(k,fn)=>events[k]=fn
  };
  const ctx=vm.createContext({window,document,location:new URL(url),URL,URLSearchParams});
  vm.runInContext(source,ctx);
  return {window,tags,panels,local,session,tabs,change:v=>{
    if(!panels.length)footer[0].click();
    panels[0].click({target:{closest:()=>({dataset:{value:v}})}});
  },focus:()=>events.focusin({target:{matches:()=>true,value:'Private Contact'}}),
  click:p=>events.click({target:{closest:()=>({protocol:p,href:p+'private@example.invalid'})}}),
  lead:r=>ctx.trackInquiry(r),messages:()=>JSON.parse(JSON.stringify(window.dataLayer||[]))};
}
test('basic consent: no Google before opting in; deny, withdraw, restore, cross-tab',()=>{
  const f=fixture(); f.focus();f.click('mailto:');assert.deepEqual(f.messages(),[]);assert.equal(f.tags.length,0);
  f.change('deny');assert.equal(f.tags.length,0);f.change('allow');f.change('allow');
  assert.equal(f.tags.length,1);assert.match(f.tags[0].src,/\/gtm\.js\?id=GTM-PRS4QXB8$/);
  assert.equal(f.tags[0].referrerPolicy,'no-referrer');
  const consent=f.messages().filter(x=>x[0]==='consent');
  assert.deepEqual(consent.slice(0,2).map(x=>[x[1],x[2].analytics_storage]),[['default','denied'],['update','granted']]);
  assert(consent.every(x=>['ad_storage','ad_user_data','ad_personalization'].every(k=>x[2][k]==='denied')));
  f.change('deny');assert.equal(f.window['ga-disable-'+id],true);
  const count=f.messages().length;f.focus();f.click('tel:');f.lead('AQ-0123456789AB');assert.equal(f.messages().length,count);
  f.tabs.storage({key:pref,newValue:'allow'});assert.equal(f.window['ga-disable-'+id],false);assert.equal(f.tags.length,1);
  f.tabs.storage({key:null,newValue:null});assert.equal(f.window['ga-disable-'+id],true);
});
test('four allowed events, no user values or URL components, success is deduplicated across navigation',()=>{
  const f=fixture({url:origin+'/inquiry?email=private@example.invalid#SensitiveCompany'});f.change('allow');
  const ref='AQ-0123456789AB';f.focus();f.focus();f.click('mailto:');f.click('tel:');f.click('https:');f.lead('invalid');f.lead(ref);f.lead(ref);
  const data=f.messages(), ev=data.filter(x=>x.event);
  assert.deepEqual(ev.map(x=>x.event),['inquiry_start','click_email','click_phone','generate_lead']);
  assert(ev.every(x=>Object.keys(x).length===2 && x.aurix_page_location===origin+'/inquiry'));
  assert(!/private@|SensitiveCompany|Private Contact|AQ-|mailto:|tel:/.test(JSON.stringify(data)));
  assert(!data.some(x=>x[0]==='config'||x[0]==='event'));
  assert.deepEqual(data.find(x=>x[0]==='set')[1].user_data,{});
  const again=fixture({local:f.local,session:f.session});again.lead(ref);assert(!again.messages().some(x=>x.event==='generate_lead'));
});
test('ordinary previews, noncanonical pages and foreign hosts cannot send; opt-in Tag Assistant preview can',()=>{
  const pre='https://aurix-mission-case-test-taioan.vercel.app';
  for(const [url,canonical] of [[pre+'/inquiry',origin+'/inquiry'],['https://example.org/inquiry',origin+'/inquiry'],[origin+'/private',origin+'/inquiry']]) {
    const local=storage();local.setItem(pref,'allow');const f=fixture({url,canonical,local});assert.equal(f.tags.length,0);
  }
  const f=fixture({url:pre+'/inquiry?gtm_debug=1234567890123'});assert.equal(f.tags.length,0);f.change('allow');
  assert.equal(f.tags.length,1);assert.equal(f.messages().find(x=>x[0]==='set')[1].debug_mode,true);
});
