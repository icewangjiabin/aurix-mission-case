const consentKey = 'aurix-analytics-consent';
const pages = new Set(['/', '/pelican', '/custom-foam', '/rack-case', '/uav-case', '/gcs-case', '/mission-set',
  '/non-red-supply-chain', '/oem-program', '/inquiry', '/articles', '/articles/uav-mission-case-design',
  '/articles/non-red-supply-chain-documents', '/about', '/pelican/protector', '/pelican/air',
  '/pelican/storm', '/pelican/1510', '/pelican/1535', '/pelican/1560',
  '/pelican/vault',
  '/pelican/micro',
  '/pelican/long-cases',
  '/protective-cases',
  '/guides/pelican-1510-vs-1535',
  '/guides/pelican-series-comparison',
  '/guides/protective-case-selection',
  '/guides/ip-protection-ratings',
  '/guides/american-protective-cases',
  '/guides/custom-foam-selection']);
const safePath = () => pages.has(location.pathname) ? location.pathname : '/';
const pageLocation = () => location.origin + safePath();
let measurementId;
let started = false;
const tracked = new Set();
let fallbackChoice;
function preference() {
  try { return localStorage.getItem(consentKey) ?? fallbackChoice; } catch { return fallbackChoice; }
}

function start() {
  if (!measurementId || preference() !== 'allow') return;
  window['ga-disable-' + measurementId] = false;
  if (started) return;
  started = true;
  window.dataLayer = window.dataLayer || [];
  window.gtag = function () { window.dataLayer.push(arguments); };
  window.gtag('js', new Date());
  window.gtag('config', measurementId, {
    send_page_view: false, page_location: pageLocation(), page_referrer: '',
    allow_google_signals: false, allow_ad_personalization_signals: false
  });
  window.gtag('event', 'page_view', { page_location: pageLocation(), page_referrer: '' });
  const script = document.createElement('script');
  script.src = 'https://www.googletagmanager.com/gtag/js?id=' + measurementId;
  script.referrerPolicy = 'no-referrer';
  script.async = true;
  document.head.append(script);
}

function showPreferences() {
  if (document.querySelector('.inquiry-analytics')) return;
  const panel = document.createElement('aside');
  panel.className = 'card inquiry-analytics';
  panel.setAttribute('aria-label', '網站分析偏好');
  panel.innerHTML = '<p>是否允許以 Google Analytics 了解網站使用情況？此設定不影響詢價。</p><div><button type="button" class="btn btn-primary" data-value="allow">允許分析</button><button type="button" class="btn btn-secondary" data-value="deny">拒絕分析</button></div>';
  panel.addEventListener('click', event => {
    const value = event.target.closest('button')?.dataset.value;
    if (!value) return;
    fallbackChoice = value;
    try { localStorage.setItem(consentKey, value); } catch {}
    window['ga-disable-' + measurementId] = value !== 'allow';
    start();
    panel.remove();
  });
  document.body.append(panel);
}

const config = fetch('/api/site-config', { cache: 'no-store' })
  .then(response => response.ok ? response.json() : null)
  .then(result => {
    measurementId = result?.measurementId;
    if (!/^G-[A-Z0-9]{4,20}$/.test(measurementId || '')) return;
    const footer = document.querySelector('.footer-bottom');
    if (footer) {
      const preferences = document.createElement('button');
      preferences.type = 'button';
      preferences.className = 'inquiry-analytics-settings';
      preferences.textContent = '網站分析偏好';
      preferences.addEventListener('click', showPreferences);
      footer.append(preferences);
    }
    if (!preference()) showPreferences();
    start();
  }).catch(() => {});

export async function trackInquiry(reference) {
  await config;
  if (!started || preference() !== 'allow' || tracked.has(reference)) return;
  try {
    if (sessionStorage.getItem('aurix-simple-lead-' + reference)) return;
    sessionStorage.setItem('aurix-simple-lead-' + reference, '1');
  } catch {}
  tracked.add(reference);
  // Never send identifying/contact data, free text, URL parameters, or the inquiry reference.
  window.gtag('event', 'generate_lead', { page_location: pageLocation(), page_referrer: '' });
}
