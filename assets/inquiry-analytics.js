// The first-party head module runs before any Google script. No JS = no tracking.
const container = 'GTM-PRS4QXB8';
const destination = 'G-BM92FLQ73B'; // opt-out flag only; GA4 is configured in GTM.
const preferenceKey = 'aurix-analytics-consent';
const production = 'https://aurix.com.tw';
const preview = /^aurix-mission-case-[a-z0-9-]+-taioan\.vercel\.app$/.test(location.hostname);
const canonical = document.querySelector('link[rel="canonical"]')?.href;
const page = canonical && new URL(canonical);
const publicPage = page?.origin === production && !page.search && !page.hash &&
  page.pathname === location.pathname && !document.querySelector('meta[name="robots"][content*="noindex" i]');
const safeLocation = publicPage ? production + page.pathname : '';
const adsDenied = { ad_storage:'denied', ad_user_data:'denied', ad_personalization:'denied' };
let loaded = false;
let choice;
let startSent = false;
const leads = new Set();

function read(storage, key) { try { return window[storage].getItem(key); } catch { return null; } }
function save(storage, key, value) { try { window[storage].setItem(key, value); } catch {} }
function preference() { return choice ?? read('localStorage', preferenceKey); }
// Protected Preview sessions require the tester to open Tag Assistant and opt in.
// Ordinary preview visits, local files, unknown routes and other hosts never send hits.
if (preview && /^\d{8,16}$/.test(new URLSearchParams(location.search).get('gtm_debug') || '')) {
  save('sessionStorage', 'aurix-gtm-debug', '1');
}
const eligible = Boolean(publicPage && (location.origin === production ||
  (location.protocol === 'https:' && preview && read('sessionStorage', 'aurix-gtm-debug') === '1')));
const allowed = () => eligible && preference() === 'allow';
function command() { window.dataLayer.push(arguments); }
function start() {
  if (!allowed()) return;
  window['ga-disable-' + destination] = false;
  if (loaded) return;
  loaded = true;
  window.dataLayer = window.dataLayer || [];
  command('consent', 'default', { ...adsDenied, analytics_storage:'denied' });
  command('set', { page_location:safeLocation, page_referrer:'', user_data:{},
    allow_google_signals:false, allow_ad_personalization_signals:false,
    ...(preview ? { debug_mode:true } : {}) });
  window.dataLayer.push({ aurix_page_location:safeLocation, aurix_page_referrer:'' });
  command('consent', 'update', { ...adsDenied, analytics_storage:'granted' });
  // Google's web container head installation, delayed for basic consent.
  command('js', new Date());
  const tag = document.createElement('script');
  tag.async = true;
  tag.referrerPolicy = 'no-referrer';
  tag.src = 'https://www.googletagmanager.com/gtm.js?id=' + container;
  document.head.append(tag);
}
function setPreference(value, persist = true) {
  if (!['deny','allow'].includes(value)) return;
  choice = value;
  if (persist) save('localStorage', preferenceKey, value);
  if (value === 'allow') {
    if (loaded) command('consent','update',{ ...adsDenied, analytics_storage:'granted' });
    start();
  } else {
    window['ga-disable-' + destination] = true;
    if (loaded) command('consent','update',{ ...adsDenied, analytics_storage:'denied' });
  }
}
function showPreferences() {
  if (document.querySelector('.inquiry-analytics')) return;
  const panel = document.createElement('aside');
  panel.className = 'card inquiry-analytics';
  panel.setAttribute('aria-label', '網站分析偏好');
  panel.innerHTML = '<p>是否允許使用 Google Analytics 分析頁面瀏覽、聯絡點擊與詢價成效？不會傳送您填寫的聯絡資料或需求。拒絕不影響詢價，且可隨時在頁尾更改。</p><div><button type="button" class="btn btn-primary" data-value="allow">允許分析</button><button type="button" class="btn btn-secondary" data-value="deny">拒絕分析</button></div>';
  panel.addEventListener('click', e => {
    const value = e.target.closest('button')?.dataset.value;
    if (!value) return;
    setPreference(value);
    panel.remove();
  });
  document.body.append(panel);
}
function emit(name) {
  if (!loaded || !allowed()) return false;
  // Never pass an element, href, form value, raw URL, referrer or inquiry reference.
  window.dataLayer.push({ event:name, aurix_page_location:safeLocation });
  return true;
}
export function trackInquiry(reference) {
  if (!allowed() || !loaded || !/^AQ-[A-F0-9]{12}$/.test(reference) || leads.has(reference)) return;
  const key = 'aurix-simple-lead-' + reference;
  if (read('sessionStorage', key)) return;
  leads.add(reference);
  save('sessionStorage', key, '1');
  emit('generate_lead');
}
if (publicPage && (location.origin === production || preview)) {
  const footer = document.querySelector('.footer-bottom');
  if (footer) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'inquiry-analytics-settings';
    button.textContent = '網站分析偏好';
    button.addEventListener('click', showPreferences);
    footer.append(button);
  }
  window.addEventListener('storage', e => {
    if (e.key === preferenceKey || e.key === null) setPreference(e.newValue === 'allow' ? 'allow' : 'deny', false);
  });
  if (!['allow','deny'].includes(preference())) showPreferences();
  start();
  document.addEventListener('focusin', e => {
    if (!startSent && e.target.matches('#inquiry-form :is(input,select,textarea):not([name="website"]):not([type="hidden"])')) {
      startSent = emit('inquiry_start');
    }
  });
  document.addEventListener('click', e => {
    const anchor = e.target.closest?.('a[href]');
    if (anchor?.protocol === 'mailto:') emit('click_email');
    if (anchor?.protocol === 'tel:') emit('click_phone');
  }, true);
}
