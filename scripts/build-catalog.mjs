import { readFileSync, writeFileSync } from 'node:fs';
import { strict as assert } from 'node:assert';
import { fileURLToPath } from 'node:url';
process.chdir(fileURLToPath(new URL('../',import.meta.url)));
const read = p => readFileSync(p,'utf8');
const check = process.argv.includes('--check');
const save = (file, s) => {
  if (check) assert.equal(read(file)===s,true,'Stale catalog output: '+file);
  else writeFileSync(file,s);
};
const {products: all, warranty_source_url: warranty} = JSON.parse(read('data/pelican-catalog.json'));
const site='https://aurix.com.tw', byKey=new Map(all.map(x=>[x.slug,x]));
const hub=read('pelican.html');
const header=hub.slice(hub.indexOf('<header'),hub.indexOf('<main>'));
const footer=hub.slice(hub.indexOf('<footer'));
const entry=x=>x.publish_status==='published';
const url=x=>entry(x)?'/pelican/'+x.slug:'/pelican/'+x.categories[0]+'#model-'+x.slug;
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const dim=(d,u='cm')=>d[u].join(' × ');
const qty=(v,u='kg')=>v==null?'未列明':v+' '+u;
const dataName=x=>'Pelican '+x.model+' '+x.series;
const link=(href,label)=>'<a class="resource-link" href="'+esc(href)+'">'+esc(label)+'</a>';
const inquiry='<a class="btn btn-primary" href="/inquiry">申請專案評估</a>';
const groups={
 protector:['Protector','經典通用防護箱','從便攜儀器到大型周轉，按內部尺寸與裝載方式選型。','1510'],
 air:['Air','輕量設備防護箱','需經常移動時，分開比較箱體、內襯與器材重量。','1535'],
 storm:['Storm','快速取用設備箱','以 Press & Pull 鎖扣為特色，適合反覆開箱的現場作業。','im2500'],
 vault:['Vault','一般設備與影像器材箱','比較耐候與分隔需求，依實際內裝選擇攝影或設備配置。','v600'],
 micro:['Micro','小型電子與配件箱','分開保護感測器、記憶卡與轉接器，核對接頭方向及密封面。','1060'],
 'long-cases':['Long Cases','長型設備箱','依腳架、滑軌和桿件的收合長度比較不同系列。此為箱型分類。','1755'],
 'large-transport':['Large Transport Cases','大型運輸箱','先量裝卸通道與棧板，再看主機的高度及雙手取件空間。此為跨系列箱型分類。','1650'],
 cargo:['Cargo','車載工程設備箱','依車斗、車頂架與尾門空間選擇箱型，另行確認固定配件。','bx80'],
 crate:['Crate','可拆蓋周轉箱','比較 45L 與 90L 的內部平面，規劃工具分區與周轉裝卸。','cr45']
};
const catPath=k=>'/pelican/'+k;
const grouped=k=>all.filter(p=>p.categories.includes(k)).sort((a,b)=>a.interior_dimensions.cm[0]-b.interior_dimensions.cm[0]||a.slug.localeCompare(b.slug));
const seen=new Set();
for(const x of all){
 assert(/^[a-z0-9]+$/.test(x.slug)&&byKey.get(x.slug)===x);
 assert(x.product_images.length>0&&(!entry(x)||x.product_images.length>1));
 assert(x.categories.every(k=>groups[k])&&x.related_models.every(k=>byKey.has(k)&&k!==x.slug));
 for(const img of x.product_images){assert(!seen.has(img.src),img.src);seen.add(img.src)}
}

function photo(img,hero=false){
  const phone=img.mobile?`<source media="(max-width: 700px)" srcset="${img.mobile}" width="640" height="480">`:'';
  return `<picture class="v21-product-media">${phone}<img src="${img.src}" width="${img.width}" height="${img.height}" alt="${esc(img.alt)}" ${hero?'fetchpriority="high"':'loading="lazy" decoding="async"'}></picture>`;
}
function frame(path,title,description,crumb,trail,img,body,product){
  const graph=[{'@type':'BreadcrumbList',itemListElement:[['首頁','/'],['Pelican 防護箱','/pelican'],...trail,[crumb,path]].map(([name,href],i)=>({'@type':'ListItem',position:i+1,name,item:site+href}))}];
  if(product)graph.push(product);
  return `<!doctype html>
<html lang="zh-Hant">
<head>
  <meta charset="utf-8">
  <script type="module" src="/assets/inquiry-analytics.js"></script>
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}">
  <link rel="canonical" href="${site+path}">
  <meta property="og:type" content="website">
  <meta property="og:locale" content="zh_TW">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:url" content="${site+path}">
  <meta property="og:image" content="${site+img.src}">
  <meta property="og:image:alt" content="${esc(img.alt)}">
  <meta name="theme-color" content="#071D40">
  <link rel="icon" href="/assets/aurix-favicon.png" type="image/png" sizes="128x128">
  <link rel="apple-touch-icon" href="/apple-touch-icon.png" sizes="180x180">
  <link rel="stylesheet" href="/assets/styles.css">
  <link rel="stylesheet" href="/assets/catalog.css">
  <script type="application/ld+json">${JSON.stringify({'@context':'https://schema.org','@graph':graph}).replaceAll('<','\\u003c')}</script>
</head>
<body>
  ${header}<main>
    <section class="catalog-intro"><div class="container pelican-hero-grid">
      <div><nav class="breadcrumb" aria-label="麵包屑"><a href="/">首頁</a> / <a href="/pelican">Pelican 防護箱</a> / ${trail.map(([name,href])=>`<a href="${href}">${esc(name)}</a> / `).join('')}${esc(crumb)}</nav>
      <h1>${esc(body.h1)}</h1><p class="lead">${esc(body.lead)}</p>
      <div class="pelican-actions">${inquiry}<a class="btn btn-secondary" href="#specifications">${product?'查看原廠規格':'比較型號'}</a></div></div>
      <figure class="pelican-hero-photo v21-product">${photo(img,true)}<figcaption>${esc(img.alt)}｜產品示意，非交付案例。</figcaption></figure>
    </div></section>
    ${body.content}
  </main>
  ${footer}`;
}
function productFacts(x){
  const inner=x.interior_dimensions,outer=x.exterior_dimensions;
  return [
    ['內尺寸',`${dim(inner)} cm（${dim(inner,'in')} in）`],
    ['外尺寸',`${dim(outer)} cm（${dim(outer,'in')} in）`],
    ['上蓋深度',qty(x.lid_depth,'cm')],['箱底深度',qty(x.base_depth,'cm')],
    ['空箱重量（無泡棉）',qty(x.empty_weight)],['含原廠泡棉重量',qty(x.foam_configuration_weight)],
    ...(x.hybrid_weight?[['Hybrid 配置重量',qty(x.hybrid_weight)]]:[]),
    ...(x.organizer_weight?[['含收納配件重量',qty(x.organizer_weight)]]:[]),
    ['輪組',x.wheels||'待確認'],['提把',x.handle||'未列明'],['箱體材質',x.material||'未列明'],
    ['防護條件',x.protection_rating||x.protection_note],['測試資料',x.verified_test_standards.join('、')||'按採購指定文件確認'],
    ['原廠標示產地',x.country_of_origin||'依實際供應批次查證'],
    ['原廠列示顏色（例）',x.available_colors.join('、')||'依訂購版本確認'],['保固',x.warranty]
  ];
}
function specs(x){
  return `<div class="table-wrap ax-facts" tabindex="0" role="region" aria-label="${x.model} 原廠規格"><table><caption>${esc(x.product_name)}｜尺寸依長 × 寬 × 深排列</caption><tbody>
${productFacts(x).map(([k,v])=>`<tr><th scope="row">${esc(k)}</th><td>${esc(v)}</td></tr>`).join('\n')}
</tbody></table></div>`;
}
function sources(x){
  return `<div class="text-links">${link(x.manufacturer_source_url,'Pelican '+x.model+' 原廠資料')}${x.business_source_url?link(x.business_source_url,'商用型號頁'):''}${x.wheel_source_url?link(x.wheel_source_url,'原廠輪組型錄'):''}${link(warranty,'原廠保固條款')}</div>`;
}
function compare(items,caption){
  return `<div class="table-wrap ax-compare" role="region" aria-label="${esc(caption)}，可左右捲動" tabindex="0"><table>
  <caption>${esc(caption)}｜尺寸：公分，長 × 寬 × 深</caption>
  <thead><tr>${['型號／系列','內尺寸','外尺寸','空箱 kg','輪組','防護條件','型號資料','專案詢價'].map(t=>`<th scope="col">${t}</th>`).join('')}</tr></thead><tbody>
${items.map(x=>`<tr data-model="${x.slug}"><th scope="row">${x.model} <small>${x.series}</small></th><td>${dim(x.interior_dimensions)}</td><td>${dim(x.exterior_dimensions)}</td><td>${x.empty_weight??'未列明'}</td><td>${x.wheels??'待確認'}</td><td>${x.protection_rating||x.protection_note}</td><td>${link(url(x),entry(x)?'查看型號':'系列內規格')}</td><td>${link('/inquiry','詢價')}</td></tr>`).join('\n')}
</tbody></table></div>`;
}

const core={
  "1510": {
    "title": "Pelican 1510 Protector 規格｜尺寸、各配置重量與保固｜AURIX",
    "h1": "Pelican 1510 Protector 便攜設備防護箱",
    "lead": "1510 Protector 為帶輪便攜箱，適合評估量測儀器、相機設備與維修配件。同樣是便攜規格，可用 1535 Air 比較空箱重量與內部高度。",
    "description": "查閱 Pelican 1510 Protector 內外尺寸、空箱與原廠內襯重量、IP67 文件及保固，並比較 1535 Air 與客製泡棉。"
  },
  "1535": {
    "title": "Pelican 1535 Air 規格｜尺寸、各配置重量與保固｜AURIX",
    "h1": "Pelican 1535 Air 輕量帶輪設備防護箱",
    "lead": "1535 Air 是便攜型帶輪箱。可依無人機、遙控器、鏡頭或配件的實際輪廓評估內襯；是否能同箱收納，要留出泡棉與取物空間後確認。",
    "description": "查閱 Pelican 1535 Air 內外尺寸、空箱與不同原廠內襯重量、防護文件及保固，並比較 1510 Protector。"
  },
  "1560": {
    "title": "Pelican 1560 Protector 規格｜尺寸、重量與保固｜AURIX",
    "h1": "Pelican 1560 Protector 較寬、較深的設備防護箱",
    "lead": "1560 Protector 帶輪，和 1510 相比有較寬、較深的內部空間。若主機與配件必須同箱搬運，可用設備實測尺寸、分層方式與總重評估。",
    "description": "查閱 Pelican 1560 Protector 尺寸、空箱與原廠泡棉重量、IP67 文件及保固，評估較深箱體的企業設備配置。"
  }
};
const methodLinks=`${link('/custom-foam','CNC 客製泡棉')}${link('/oem-program','企業批量採購')}${link('/non-red-supply-chain','供應鏈來源文件')}`;
const guideLinks=`${link('/guides/pelican-series-comparison','Pelican 系列比較')}${link('/guides/custom-foam-selection','泡棉選材')}${link('/guides/ip-protection-ratings','防護等級判讀')}`;
function modelPage(x){
  const k=x.categories[0],main=x.product_images[0],legacy=core[x.slug],name=dataName(x);
  const title=legacy?.title??`${name} 防護箱｜規格與客製泡棉｜AURIX 奧銳`;
  const description=legacy?.description??`${name} 內尺寸 ${dim(x.interior_dimensions)} cm。比較${x.application}的收納空間、箱體重量與搬運條件，查閱原廠資料及全台企業內襯與採購服務。`;
  const peers=x.related_models.map(k=>byKey.get(k));
  const selection=peers.find(y=>y.interior_dimensions.cm.some((v,i)=>v!==x.interior_dimensions.cm[i]));
  let note='';
  if(selection){
    const [axis,a,b]=x.interior_dimensions.cm.map((v,i)=>[['內長','內寬','內深'][i],v,selection.interior_dimensions.cm[i]]).sort((a,b)=>Math.abs(b[1]-b[2])-Math.abs(a[1]-a[2]))[0];
    note=`<p>若${axis}是主要限制，${x.model} 為 ${a} cm，${link(url(selection),selection.model)} 為 ${b} cm。${axis==='內深'?'同時確認設備是否需完全落在箱底，合蓋空間不能當作底部支撐。':'比較數值前，先把兩側內襯、線材與手指抓取空間計入需求。'}</p>`;
  }
  const h1=legacy?.h1??`${name} 防護箱`;
  const lead=legacy?.lead??`${x.application}的收納評估：${x.fit_note}`;
  const detail=x.base_depth?`箱底深度 ${x.base_depth} cm，先扣除底部內襯再核對設備突出件。`:'合蓋內深不等於底座可用高度，請以實際試裝核對。';
  const content=`<section class="section alt ax-model"><div class="container">
      <h2>${x.model}｜${x.application}</h2>
      <p>${legacy?x.fit_note:detail} ${x.empty_weight?'空箱 '+x.empty_weight+' kg，裝箱總重需另加內襯、主機和配件。':'原廠未分列空箱重量，不能把配置重量視為空箱重量。'}</p>
      <div class="v21-series-grid ax-angles">${x.product_images.slice(1).map(img=>`<figure class="pelican-hero-photo v21-product">${photo(img)}<figcaption>${esc(img.alt)}｜示意</figcaption></figure>`).join('')}</div>
    </div></section>
    <section class="section ax-model" id="specifications"><div class="container">
      <h2>${x.model} 原廠箱體規格</h2>${specs(x)}
      <p class="notice">核對日期：${x.source_checked_date}。原廠測試僅適用指定版本，不代表裝載後的整套性能。${['0915','0945','1460tool'].includes(x.slug)?'專用內裝依實際版本確認。':'原廠與客製內襯重量不同。'}${/Carry-On/i.test(x.product_name)?'登機前請向承運人核對行李尺寸和重量限制。':''}</p>
      ${sources(x)}
    </div></section>
    <section class="section alt ax-model"><div class="container"><h2>相關型號怎麼選？</h2>
      ${note}${compare([x,...peers],x.model+' 與相近箱型')}
      <div class="text-links">${x.categories.map(c=>link(catPath(c),groups[c][0]+' 全部型號')).join('')}${guideLinks}${legacy?link('/guides/pelican-1510-vs-1535','1510 與 1535 比較'):''}</div>
    </div></section>
    <section class="section ax-model"><div class="container"><h2>全台企業採購與台灣客製內襯</h2>
      <p>${x.model} 內襯：${x.custom_foam_available}。可提供非機密外廓尺寸、重量、數量與取用順序，評估樣箱及後續批量交付。涉及特殊規格時，請先確認保密方式。</p>
      <div class="text-links">${methodLinks}</div><div class="pelican-actions">${inquiry}<a class="btn btn-secondary" href="/inquiry">提交設備清單</a></div>
    </div></section>`;
  const schema={'@type':'Product',name:'Pelican '+x.product_name,model:x.model,brand:{'@type':'Brand',name:'Pelican'},description,url:site+url(x),image:x.product_images.map(i=>site+i.src),category:x.series,additionalProperty:productFacts(x).slice(0,6).filter(([,v])=>v!=='未列明').map(([name,value])=>({'@type':'PropertyValue',name,value}))};
  return frame(url(x),title,description,name,[[`Pelican ${x.series}`,catPath(k)]],main,{h1,lead,content},schema);
}

function lineUp(k){
  const list=grouped(k), [name]=groups[k];
  return `<section class="section alt ax-model" id="specifications"><div class="container">
    <h2>${name} 型號比較</h2>
    <p>${list.length} 款按內長排列。${k==='large-transport'?'本頁彙整原廠 Transport、Cube，以及內長至少 65 cm 且內深至少 25 cm 的非長型 Protector、Air、Storm 箱，屬奧銳選型分類。':''}輪組按圖示標準款或原廠資料列示，選配需另行確認。手機可在表格內左右滑動。</p>
    ${compare(list,name+' 規格比較')}
    <p class="notice">空箱不含泡棉，未列明不代表零重量。防護條件依指定版本核對，不能以系列名稱推定。</p>
${list.filter(x=>!entry(x)&&x.categories[0]===k&&x.slug!=='1060').map(x=>`<details class="ax-inline" id="model-${x.slug}"><summary>${dataName(x)}｜${x.application}</summary>
      <div class="pelican-hero-grid"><figure class="pelican-hero-photo v21-product">${photo(x.product_images[0])}<figcaption>${esc(x.product_images[0].alt)}｜產品示意</figcaption></figure>
        <div><h3>${x.application}</h3><p>${x.fit_note}</p><p>客製泡棉：${x.custom_foam_available}。</p><div class="text-links">${x.related_models.map(key=>link(url(byKey.get(key)),byKey.get(key).model)).join('')}${link('/custom-foam','客製泡棉')}</div>${inquiry}</div></div>
      ${specs(x)}${sources(x)}</details>`).join('\n')}
    <div class="text-links">${link('/pelican#models','篩選全部型號')}${link('/custom-foam','客製內襯')}${link('/inquiry','申請專案評估')}</div>
  </div></section>`;
}
const special={
 'large-transport':['大型設備先看裝卸限制','主機裝箱後能否通過車門、貨梯與棧板邊界，往往比內部容積更早限制箱型。先量最窄的通道，將輪座與收起的把手計入，再決定整機或分箱。','分層托盤要有獨立提取位置，底層重件由承重面支撐。需要機架固定時，另查原廠機架規格，不能用一般運輸箱的內深推算安裝深度。'],
 cargo:['從裝車位置選擇 Cargo','車斗內側要量輪拱間距、尾門開口和掀蓋餘量；評估車頂位置時要先確認平台承載與總車高。箱體外尺寸不是安裝孔位。','BX 系列的耐候與防塵描述不等於浸水等級。將工作車工具組按取用頻率分區，固定套件與車架適配需分別向供應方核對。'],
 crate:['45L 或 90L，先比較底面','兩款均可拆蓋。45L 可評估分站備件箱，90L 適合比較較長工具的排列。先以工具包和分隔材料的實際外尺寸試排，不以公升數推定單件能否放入。','檢查拆蓋後的暫放位置、堆疊高度和雙側握持空間；若要固定在車上，另行確認固定座、載重及安裝條件。']
};
function newSeries(k){
  const [name,heading,lead,key]=groups[k],hero=byKey.get(key),[topic,first,second]=special[k];
  const h1=`Pelican ${name}｜${heading}`;
  const content=`<section class="section ax-model"><div class="container"><h2>${topic}</h2><p>${first}</p><p>${second}</p>
    <div class="text-links">${link(url(hero),dataName(hero))}${link(hero.manufacturer_source_url,'代表型號原廠規格')}${link('/guides/protective-case-selection','防護箱選擇指南')}</div>
  </div></section>${lineUp(k)}
  <section class="section ax-model"><div class="container"><h2>企業試裝與批量交付</h2><p>依設備外形、搬運方式與取件順序規劃內襯，先確認樣箱，再按採購批次核對箱體與材料來源。</p>
  <div class="text-links">${methodLinks}${link('/pelican','其他 Pelican 系列')}</div>${inquiry}</div></section>`;
  return frame(catPath(k),h1+'規格比較｜AURIX 奧銳',`比較 Pelican ${name} ${heading}的內外尺寸、重量、輪組與防護條件。${lead}`,name,[],hero.product_images[0],{h1,lead,content});
}
function modelIndex(){
  // Editorial starting points already present on the site; no sales-rank claims.
  const startKeys=['1510','1535','1560','im2500','im2600','1500','0915','1650','1755','bx80','cr45','v600'];
  const ordered=[...startKeys.map(k=>byKey.get(k)).filter(Boolean),...all.filter(x=>!startKeys.includes(x.slug))];
  assert.equal(new Set(ordered.map(x=>x.slug)).size,all.length);
  return `<section class="section ax-model" id="models"><div class="container">
    <div class="ax-catalog-intro"><h2>看箱型，找規格</h2><p>從產品外觀與內部尺寸開始，依系列、長度及輪組篩選。實際裝載仍需預留內襯與取件空間。</p></div>
    <div class="ax-filter" hidden>
      <label>系列或箱型<select id="ax-series"><option value="">全部系列</option>${Object.entries(groups).map(([k,[s]])=>`<option value="${k}">${s}</option>`).join('')}</select></label>
      <label>型號或用途<input id="ax-query" type="search" placeholder="例如 1535、量測儀器" maxlength="64"></label>
      <label>內部最長邊<select id="ax-size"><option value="">全部長度</option><option value="s">小於 35 cm</option><option value="m">35 至未滿 60 cm</option><option value="l">60 cm 以上</option></select></label>
      <label>輪組<select id="ax-wheel"><option value="">全部配置</option><option>有</option><option>無</option><option>選配</option><option>待確認</option></select></label>
      <button type="button" class="btn btn-secondary" id="ax-reset">清除篩選</button>
    </div>
    <div class="ax-catalog-toolbar">
      <p role="status" aria-live="polite" aria-atomic="true" id="ax-count">共 ${all.length} 款型號</p>
      <div class="ax-view-switch" role="group" aria-label="型號顯示方式" hidden>
        <button type="button" data-catalog-view="grid" aria-pressed="true" aria-controls="ax-model-results">圖片</button>
        <button type="button" data-catalog-view="list" aria-pressed="false" aria-controls="ax-model-results">清單</button>
      </div>
    </div>
    <div class="ax-results ax-product-grid" id="ax-model-results" data-view="grid">${ordered.map(x=>{
      const len=Math.max(...x.interior_dimensions.cm),img=x.product_images[0];
      const thumb=img.mobile||img.src,iw=img.mobile?640:img.width,ih=img.mobile?480:img.height;
      const search=[x.brand,x.product_name,x.slug,x.model,x.series,x.application].join(' ').normalize('NFKC').toLowerCase().replace(/[\s-]/g,'');
      return `<article class="ax-product-card" data-key="${x.slug}" data-search="${esc(search)}" data-category="${x.categories.join(' ')}" data-size="${len<35?'s':len<60?'m':'l'}" data-wheel="${x.wheels??'待確認'}" aria-labelledby="model-card-${x.slug}">
      <a class="ax-product-media" href="${url(x)}" aria-label="查看 Pelican ${esc(x.model)} 規格"><img src="${thumb}" alt="${esc(img.alt)}" width="${iw}" height="${ih}" loading="lazy" decoding="async"></a>
      <div class="ax-product-body"><span class="ax-product-series">${esc(x.series)}</span><h3 id="model-card-${x.slug}"><a href="${url(x)}">Pelican ${esc(x.model)}</a></h3><p class="ax-product-application">${esc(x.application)}</p>
        <dl class="ax-product-facts"><div><dt>內尺寸（cm）</dt><dd>${dim(x.interior_dimensions)}</dd></div><div><dt>空箱重量</dt><dd>${qty(x.empty_weight)}</dd></div><div><dt>輪組</dt><dd>${x.wheels??'待確認'}</dd></div></dl>
        <a class="ax-product-link" href="${url(x)}" aria-label="查看 Pelican ${esc(x.model)} 規格">查看規格 <span aria-hidden="true">→</span></a>
      </div></article>`;
    }).join('\n')}</div>
    <div class="ax-empty" id="ax-empty" hidden><p>沒有符合的型號，請放寬條件。</p><button type="button" class="btn btn-secondary" data-catalog-reset>清除全部篩選</button></div>
    <div class="ax-more-wrap" id="ax-more-wrap" hidden><button class="btn btn-secondary" id="ax-more" type="button" aria-controls="ax-model-results">顯示更多型號</button></div>
    <p class="notice ax-catalog-note">內尺寸依長 × 寬 × 深排列，空箱重量不含泡棉。照片為產品示意，配置及規格以個別型號資料為準。</p>
  </div></section>`;
}
const cargoScene="<figure class=\"ax-scene\"><picture><source media=\"(max-width: 700px)\" srcset=\"/assets/images/catalog/cargo-truck-storage-mobile.webp\" width=\"640\" height=\"428\"><img src=\"/assets/images/catalog/cargo-truck-storage.webp\" width=\"1200\" height=\"803\" alt=\"車斗內的設備箱與工具取放空間\" loading=\"lazy\" decoding=\"async\"></picture><figcaption>車斗內的設備箱與工具取放空間｜應用情境示意，非交付案例。</figcaption></figure>";
function insert(s,part,value){
  const start=`<!-- catalog:${part} -->`,end=`<!-- /catalog:${part} -->`;
  const a=s.indexOf(start),b=s.indexOf(end);
  assert(a>=0&&b>a,'Missing markers: '+part);
  return s.slice(0,a)+start+'\n'+value+'\n'+s.slice(b);
}
const additional=[];
for(const x of all.filter(entry)){
  save('pelican/'+x.slug+'.html',modelPage(x));
  if(!core[x.slug])additional.push(url(x));
}
for(const k of Object.keys(groups)){
  const file='pelican/'+k+'.html';
  if(special[k]){
    let page=newSeries(k);
    if(k==='cargo')page=page.replace('</h2><p>車斗','</h2>'+cargoScene+'<p>車斗');
    save(file,page);additional.push(catPath(k));continue;
  }
  let page=insert(read(file),'compare',lineUp(k));
  const feature={vault:'v600',micro:'1060','long-cases':'1755'}[k];
  if(feature)page=insert(page,'feature',specs(byKey.get(feature))+sources(byKey.get(feature)));
  save(file,page);
}
const cards=Object.entries(groups).map(([k,[name,pos,note,key]])=>`<article class="card v21-series-card">
  ${photo(byKey.get(key).product_images[0])}
  <div class="v21-series-copy"><h3 lang="en">${name}</h3><p class="v21-series-position">${pos}</p><p>${note}</p>
  ${link(catPath(k),'查看 '+name+' · '+grouped(k).length+' 款')}</div>
</article>`).join('\n');
save('pelican.html',insert(insert(hub,'cards',cards),'models',modelIndex()));
const sitemap=read('sitemap.xml');
const urls=additional.sort().map(p=>`  <url><loc>${site+p}</loc></url>`).join('\n');
save('sitemap.xml',insert(sitemap,'urls',urls));
console.log(`${all.length} verified products, ${all.filter(entry).length} detail pages, ${additional.length} new routes.`);
