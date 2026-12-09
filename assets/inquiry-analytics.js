const consentKey = 'aurix-analytics-consent';
const pages = new Set(['/', '/pelican', '/custom-foam', '/rack-case', '/uav-case', '/gcs-case', '/mission-set',
  '/non-red-supply-chain', '/oem-program', '/inquiry', '/articles', '/articles/uav-mission-case-design',
  '/articles/non-red-supply-chain-documents', '/about', '/pelican/protector', '/pelican/air',
  '/pelican/storm', '/pelican/1510', '/pelican/1535', '/pelican/1560',
  '/pelican/vault',
  '/pelican/micro',
  '/pelican/long-cases',
  // catalog:paths
  '/pelican/0340',
  '/pelican/0350',
  '/pelican/0370',
  '/pelican/0500',
  '/pelican/0550',
  '/pelican/0915',
  '/pelican/0945',
  '/pelican/1120',
  '/pelican/1150',
  '/pelican/1170',
  '/pelican/1200',
  '/pelican/1300',
  '/pelican/1400',
  '/pelican/1430',
  '/pelican/1440',
  '/pelican/1450',
  '/pelican/1460',
  '/pelican/1460tool',
  '/pelican/1485',
  '/pelican/1495',
  '/pelican/1500',
  '/pelican/1505',
  '/pelican/1506',
  '/pelican/1507',
  '/pelican/1510m',
  '/pelican/1525',
  '/pelican/1550',
  '/pelican/1555',
  '/pelican/1556',
  '/pelican/1557',
  '/pelican/1560m',
  '/pelican/1595',
  '/pelican/1600',
  '/pelican/1605',
  '/pelican/1606',
  '/pelican/1607',
  '/pelican/1610m',
  '/pelican/1615',
  '/pelican/1620m',
  '/pelican/1626',
  '/pelican/1630',
  '/pelican/1637',
  '/pelican/1640',
  '/pelican/1646',
  '/pelican/1650',
  '/pelican/1670',
  '/pelican/1690',
  '/pelican/1700',
  '/pelican/1705',
  '/pelican/1720',
  '/pelican/1726',
  '/pelican/1730',
  '/pelican/1740',
  '/pelican/1745',
  '/pelican/1750',
  '/pelican/1755',
  '/pelican/1770',
  '/pelican/1780',
  '/pelican/bx135',
  '/pelican/bx140r',
  '/pelican/bx255',
  '/pelican/bx50',
  '/pelican/bx55s',
  '/pelican/bx80',
  '/pelican/bx85s',
  '/pelican/bx90r',
  '/pelican/cargo',
  '/pelican/cr45',
  '/pelican/cr90',
  '/pelican/crate',
  '/pelican/im2050',
  '/pelican/im2075',
  '/pelican/im2100',
  '/pelican/im2200',
  '/pelican/im2275',
  '/pelican/im2300',
  '/pelican/im2306',
  '/pelican/im2370',
  '/pelican/im2400',
  '/pelican/im2435',
  '/pelican/im2450',
  '/pelican/im2500',
  '/pelican/im2600',
  '/pelican/im2620',
  '/pelican/im2700',
  '/pelican/im2720',
  '/pelican/im2750',
  '/pelican/im2875',
  '/pelican/im2950',
  '/pelican/im2975',
  '/pelican/im3075',
  '/pelican/im3100',
  '/pelican/im3200',
  '/pelican/im3220',
  '/pelican/im3300',
  '/pelican/im3410',
  '/pelican/large-transport',
  '/pelican/m40',
  '/pelican/m50',
  '/pelican/m60',
  '/pelican/v100c',
  '/pelican/v200c',
  '/pelican/v300c',
  '/pelican/v525',
  '/pelican/v550',
  '/pelican/v600',
  // end:paths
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
