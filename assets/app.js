const menu = document.querySelector('.menu-toggle');
const links = document.querySelector('.nav-links');
if (menu && links) {
  const setMenuState = (open) => {
    links.classList.toggle('open', open);
    menu.setAttribute('aria-expanded', String(open));
    menu.setAttribute('aria-label', open ? '關閉選單' : '開啟選單');
  };
  menu.addEventListener('click', () => setMenuState(!links.classList.contains('open')));
  links.addEventListener('click', (event) => {
    if (event.target.closest('a')) setMenuState(false);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') setMenuState(false);
  });
}

const analytics = import('./inquiry-analytics.js').catch(() => null);
const form = document.querySelector('#inquiry-form');
if (form) {
  const status = form.querySelector('.form-status');
  const button = form.querySelector('button[type="submit"]');
  const fallback = document.querySelector('#inquiry-fallback');
  let pending = false;
  let complete = false;
  let token;
  const prepare = () => fetch('/api/inquiry', { cache: 'no-store', signal: AbortSignal.timeout(6500) })
    .then(async response => {
      const result = response.ok ? await response.json() : null;
      return result?.challenge ? { value: result.challenge, received: performance.now() } : null;
    }).catch(() => null);
  form.hidden = false;
  form.addEventListener('focusin', () => { token ??= prepare(); });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (pending || complete || !form.reportValidity()) return;
    pending = true;
    const data = Object.fromEntries(new FormData(form));
    data.consent = form.elements.consent.checked;
    status.textContent = '正在送出詢價…';
    fallback.hidden = true;
    form.setAttribute('aria-busy', 'true');
    button.disabled = true;
    try {
      token ??= prepare();
      let prepared = await token;
      if (!prepared || performance.now() - prepared.received > 28 * 60 * 1000) {
        token = prepare();
        prepared = await token;
      }
      if (!prepared) throw new Error('暫時無法確認詢價已送達。請直接來信聯繫奧銳。');
      const wait = 1050 - (performance.now() - prepared.received);
      if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
      const response = await fetch('/api/inquiry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...data, challenge: prepared.value }),
        signal: AbortSignal.timeout(17000)
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || result?.ok !== true || !/^AQ-[A-F0-9]{12}$/.test(result.reference)) {
        if (response.status === 400) token = null;
        throw new Error(result?.error || '暫時無法確認詢價已送達。請直接來信聯繫奧銳。');
      }
      complete = true;
      form.reset();
      status.textContent = '';
      form.hidden = true;
      const success = document.querySelector('#inquiry-success');
      document.querySelector('#inquiry-reference').textContent = '詢價識別碼：' + result.reference;
      document.querySelector('#inquiry-confirmation').textContent = result.confirmationSent
        ? '已寄出收件確認信；若未看到，可查看垃圾郵件匣。'
        : '詢價已收到，但確認信暫未送出。不需要重新提交。';
      success.hidden = false;
      success.querySelector('h3').focus();
      analytics.then(module => module?.trackInquiry(result.reference)).catch(() => {});
    } catch (error) {
      status.textContent = error.name === 'TimeoutError' || error instanceof TypeError
        ? '暫時無法確認詢價已送達。請直接來信聯繫奧銳。' : error.message;
      fallback.hidden = false;
    } finally {
      pending = false;
      button.disabled = false;
      form.removeAttribute('aria-busy');
    }
  });
}
