const safePages = new Set(['/', '/about', '/uav-case', '/gcs-case', '/mission-set', '/oem-program',
  '/non-red-supply-chain', '/articles', '/articles/uav-mission-case-design',
  '/articles/non-red-supply-chain-documents', '/inquiry', '/privacy']);
const allowedEvents = new Set(['inquiry_start', 'inquiry_step_complete', 'generate_lead',
  'request_prototype', 'click_email', 'view_solution']);
const consentKey = 'aurix-analytics-consent';
const attributionKey = 'aurix-attribution';
const query = new URLSearchParams(location.search);
const currentPage = safePages.has(location.pathname) ? location.pathname : '/';
const campaignKeys = ['utm_source', 'utm_medium', 'utm_campaign'];
const cleanCampaign = value => /^[a-z0-9][a-z0-9_-]{0,63}$/i.test(value || '') ? value : '';
let remembered = {};
try { remembered = JSON.parse(sessionStorage.getItem(attributionKey)) || {}; } catch {}
const supplied = Object.fromEntries(campaignKeys.map(key => [key, cleanCampaign(query.get(key))]));
const hasCampaign = campaignKeys.some(key => supplied[key]);
let referrer = null;
try { referrer = new URL(document.referrer); } catch {}
export const attribution = {
  landing: hasCampaign ? currentPage : safePages.has(remembered.landing) ? remembered.landing : currentPage,
  source: referrer?.origin === location.origin ? 'internal' : 'direct',
  ...Object.fromEntries(campaignKeys.map(key => [key, hasCampaign ? supplied[key] : cleanCampaign(remembered[key])]))
};
try { sessionStorage.setItem(attributionKey, JSON.stringify(attribution)); } catch {}
const pageLocation = location.origin + currentPage;
let measurementId;
let started = false;
const fired = new Set();
function consent() {
  try { return localStorage.getItem(consentKey); } catch { return null; }
}

export function track(event, details = {}) {
  if (!started || consent() !== 'allow' || !allowedEvents.has(event)) return;
  const values = { page_location: pageLocation, page_referrer: '',
    landing_page: attribution.landing, source_page: referrer?.origin === location.origin && safePages.has(referrer.pathname) ? referrer.pathname : '' };
  for (const key of campaignKeys) {
    if (attribution[key]) values[key] = attribution[key];
  }
  if (Number.isInteger(details.step) && details.step >= 1 && details.step <= 3) values.form_step = details.step;
  window.gtag('event', event, values);
}

export function trackLead(inquiryNo) {
  if (fired.has(inquiryNo)) return;
  try {
    if (sessionStorage.getItem('aurix-lead-' + inquiryNo)) return;
    sessionStorage.setItem('aurix-lead-' + inquiryNo, '1');
  } catch {}
  fired.add(inquiryNo);
  track('generate_lead');
}

function setupAnalytics() {
  if (!measurementId || consent() !== 'allow') return;
  window['ga-disable-' + measurementId] = false;
  if (started) return;
  started = true;
  window.dataLayer = window.dataLayer || [];
  window.gtag = function () { window.dataLayer.push(arguments); };
  window.gtag('js', new Date());
  window.gtag('config', measurementId, {
    send_page_view: false, page_location: pageLocation, page_referrer: '',
    allow_google_signals: false, allow_ad_personalization_signals: false
  });
  const script = document.createElement('script');
  script.src = 'https://www.googletagmanager.com/gtag/js?id=' + measurementId;
  script.referrerPolicy = 'no-referrer';
  script.async = true;
  document.head.append(script);
  if (['/uav-case', '/gcs-case', '/mission-set', '/oem-program'].includes(currentPage)) track('view_solution');
}

function showPreferences() {
  if (document.querySelector('.analytics-choice')) return;
  const panel = document.createElement('aside');
  panel.className = 'analytics-choice card';
  panel.setAttribute('aria-label', '網站分析偏好');
  panel.innerHTML = '<p>是否允許使用 Google Analytics 了解網站使用情況？</p><div class="inquiry-actions"><button type="button" class="btn btn-primary" data-choice="allow">允許分析</button><button type="button" class="btn btn-secondary" data-choice="deny">拒絕分析</button><a href="/privacy">隱私權政策</a></div>';
  panel.addEventListener('click', event => {
    const choice = event.target.closest('[data-choice]')?.dataset.choice;
    if (!choice) return;
    try { localStorage.setItem(consentKey, choice); } catch {}
    window['ga-disable-' + measurementId] = choice !== 'allow';
    setupAnalytics();
    panel.remove();
  });
  document.body.append(panel);
}

document.addEventListener('click', event => {
  const link = event.target.closest('a');
  if (!link) return;
  if (link.protocol === 'mailto:') track('click_email');
  if (link.origin === location.origin && link.pathname === '/inquiry' &&
      new URLSearchParams(link.search).get('service') === 'prototype') track('request_prototype');
});

fetch('/api/site-config').then(response => response.ok ? response.json() : null).then(config => {
  if (!/^G-[A-Z0-9]{4,20}$/.test(config?.measurementId || '')) return;
  measurementId = config.measurementId;
  const trigger = document.querySelector('#analytics-preferences');
  if (trigger) {
    trigger.hidden = false;
    trigger.addEventListener('click', showPreferences);
  }
  if (consent() === null) showPreferences();
  setupAnalytics();
}).catch(() => {});
