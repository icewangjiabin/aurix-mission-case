import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const write = process.argv.includes('--write');
const snippet = '<script type="module" src="/assets/inquiry-analytics.js"></script>';
const paths = [...readFileSync('sitemap.xml','utf8').matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => new URL(m[1]));
assert(paths.length && new Set(paths.map(p=>p.pathname)).size === paths.length);
for (const url of paths) {
  assert.equal(url.origin,'https://aurix.com.tw');
  const file = (url.pathname === '/' ? 'index' : url.pathname.slice(1)) + '.html';
  let html = readFileSync(file, 'utf8');
  if (write && !html.includes(snippet)) {
    const replaced = html.replace(/(<head>\s*<meta charset="utf-8"\s*\/?>)/i, '$1\n  ' + snippet);
    assert.notEqual(replaced,html,file);
    writeFileSync(file, html = replaced);
  }
  assert.equal(html.split(snippet).length,2,file);
  assert(html.indexOf(snippet) < html.indexOf('</head>'),file);
  assert(!/googletagmanager\.com|google-analytics\.com|\bgtag\s*\(/i.test(html), file + ': duplicate or consent-bypassing loader');
}
console.log('Verified one consent-aware GTM entry on all ' + paths.length + ' sitemap pages.');
