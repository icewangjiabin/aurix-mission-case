const filters = document.querySelector('.ax-filter');
if (filters) {
  const [series, query, size, wheel] = filters.querySelectorAll('select, input');
  const rows = Array.from(document.querySelectorAll('.ax-results a'));
  const count = document.getElementById('ax-count');
  const update = () => {
    const term = query.value.normalize('NFKC').toLowerCase().replace(/[\s-]/g, '');
    let total = 0;
    for (const row of rows) {
      const data = row.dataset;
      row.hidden = Boolean(
        (term && !data.key.includes(term)) ||
        (series.value && !data.category.split(' ').includes(series.value)) ||
        (size.value && size.value !== data.size) ||
        (wheel.value && wheel.value !== data.wheel)
      );
      if (!row.hidden) total++;
    }
    count.textContent = total ? `符合 ${total} 個型號` : '沒有符合的型號，請調整條件或清除篩選。';
  };
  filters.addEventListener('input', update);
  filters.addEventListener('change', update);
  document.getElementById('ax-reset').addEventListener('click', () => {
    for (const el of [series, query, size, wheel]) el.value = '';
    update();
    query.focus();
  });
  filters.hidden = false;
  update();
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
