const filters = document.querySelector('.ax-filter');
const catalogResults = document.getElementById('ax-model-results');
if (filters && catalogResults) {
  const series = document.getElementById('ax-series');
  const query = document.getElementById('ax-query');
  const size = document.getElementById('ax-size');
  const wheel = document.getElementById('ax-wheel');
  const count = document.getElementById('ax-count');
  const rows = Array.from(catalogResults.querySelectorAll('.ax-product-card[data-key]'));
  const viewSwitch = document.querySelector('.ax-view-switch');
  const viewButtons = Array.from(document.querySelectorAll('[data-catalog-view]'));
  const moreWrap = document.getElementById('ax-more-wrap');
  const more = document.getElementById('ax-more');
  const empty = document.getElementById('ax-empty');
  const pageSize = 12;
  let visibleLimit = pageSize;
  let matches = [];
  const normalize = value => String(value).normalize('NFKC').toLowerCase().replace(/[\s-]/g, '');

  // All products and links remain in the server-rendered HTML. Only the
  // enhanced view limits how many matching cards are visible at one time.
  if (series && query && size && wheel && count && rows.length) {
    const update = () => {
      const terms = query.value.normalize('NFKC').toLowerCase().trim().split(/\s+/).filter(Boolean).map(normalize);
      matches = rows.filter(row => {
        const data = row.dataset;
        const searchable = normalize(`${data.key} ${data.search || ''}`);
        return terms.every(term => searchable.includes(term)) &&
          (!series.value || (data.category || '').split(' ').includes(series.value)) &&
          (!size.value || size.value === data.size) &&
          (!wheel.value || wheel.value === data.wheel);
      });
      const visible = new Set(matches.slice(0, visibleLimit));
      for (const row of rows) row.hidden = !visible.has(row);
      const total = matches.length;
      const shown = visible.size;
      count.textContent = total ? `符合 ${total} 個型號，顯示 ${shown} 個` : '沒有符合的型號';
      if (empty) empty.hidden = total !== 0;
      if (moreWrap) moreWrap.hidden = shown >= total;
      if (more) more.textContent = `再顯示 ${Math.min(pageSize, Math.max(0, total - shown))} 款`;
    };

    const filterChanged = () => {
      visibleLimit = pageSize;
      update();
    };
    filters.addEventListener('input', filterChanged);
    filters.addEventListener('change', filterChanged);

    const clearFilters = () => {
      for (const input of [series, query, size, wheel]) input.value = '';
      filterChanged();
      query.focus({preventScroll: true});
    };
    document.getElementById('ax-reset')?.addEventListener('click', clearFilters);
    document.querySelectorAll('[data-catalog-reset]').forEach(button => {
      button.addEventListener('click', clearFilters);
    });

    more?.addEventListener('click', () => {
      const firstNew = matches[visibleLimit];
      visibleLimit += pageSize;
      update();
      firstNew?.querySelector('a[href]')?.focus({preventScroll: true});
    });

    const setView = view => {
      if (!['grid', 'list'].includes(view)) return;
      catalogResults.dataset.view = view;
      for (const button of viewButtons) {
        button.setAttribute('aria-pressed', String(button.dataset.catalogView === view));
        button.setAttribute('aria-controls', catalogResults.id);
      }
    };
    for (const button of viewButtons) {
      button.addEventListener('click', () => setView(button.dataset.catalogView));
    }
    setView(catalogResults.dataset.view || 'grid');
    filters.hidden = false;
    if (viewSwitch) viewSwitch.hidden = false;
    update();
  }
}

function revealModel() {
  const details = document.getElementById(location.hash.slice(1));
  if (details?.matches('details.ax-inline')) {
    details.open = true;
    details.scrollIntoView({block:'start'});
  }
}
window.addEventListener('hashchange', revealModel);
revealModel();
