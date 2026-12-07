const groups = [
  ['type', 'Product type'],
  ['brand', 'Brand'],
  ['offer', 'Offers'],
];
const cardSelector = ':scope > li[data-product-id]';
const gridSelector = '#ResultsList .product-grid';

function element(tag, text) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  return node;
}

function setup(section, sectionId) {
  const selections = new Map(groups.map(([key]) => [key, new Set()]));
  let grid;
  let key;
  let cards = [];
  let original = [];
  let pageSize = 24;
  let limit = pageSize;
  let controller;
  let resultControls;
  let countLabels = new Map();
  let mounted = [];
  let ready = false;

  function matches(card, except) {
    return groups.every(([group]) => {
      const values = selections.get(group);
      return group === except || !values.size || values.has(card.values[group]);
    });
  }

  function restore() {
    if (!grid?.hasAttribute('data-zuppi-filtering')) return;
    grid.replaceChildren(...original);
    grid.removeAttribute('data-zuppi-filtering');
    resultControls?.remove();
    countLabels.forEach((label, node) => { node.textContent = label; });
    countLabels.clear();
  }

  function update() {
    if (!grid || !ready) return;
    const active = [...selections.values()].some((values) => values.size);
    if (!active) {
      restore();
    } else {
      if (!grid.hasAttribute('data-zuppi-filtering')) {
        original = [...grid.childNodes];
        grid.setAttribute('data-zuppi-filtering', '');
        resultControls = element('div');
        resultControls.className = 'zuppi-custom-results';
        grid.after(resultControls);
      }
      const filtered = cards.filter((card) => matches(card));
      const nodes = filtered.slice(0, limit).map(({ node }) => node);
      const visible = new Set(nodes);
      [...grid.children].forEach((node) => { if (!visible.has(node)) node.remove(); });
      nodes.forEach((node, index) => {
        if (grid.children[index] !== node) grid.insertBefore(node, grid.children[index] || null);
      });
      resultControls.replaceChildren();
      if (!filtered.length) resultControls.append(element('p', 'No products match these filters.'));
      if (filtered.length > limit) {
        const more = element('button', 'Load more products');
        more.type = 'button';
        more.className = 'button button-secondary';
        more.addEventListener('click', () => {
          const firstNew = limit;
          limit += pageSize;
          update();
          const link = grid.children[firstNew]?.querySelector('a[href], button');
          link?.focus({ preventScroll: true });
        });
        resultControls.append(more);
      }
      section.querySelectorAll('.zuppi-facet-count, [data-testid="products-count"] [role="status"]').forEach((node) => {
        if (!countLabels.has(node)) countLabels.set(node, node.textContent);
        const label = filtered.length === 1 ? node.dataset.zuppiCountOne : node.dataset.zuppiCountMany;
        const text = label?.replace('__count__', String(filtered.length)) || (filtered.length + ' products');
        if (node.textContent !== text) node.textContent = text;
      });
    }

    mounted.forEach((mount) => {
      const clear = mount.querySelector('[data-zuppi-clear]');
      if (clear) clear.hidden = !active;
      mount.querySelectorAll('input').forEach((input) => {
        const group = input.dataset.group;
        const count = cards.filter((card) => card.values[group] === input.value && matches(card, group)).length;
        input.checked = selections.get(group).has(input.value);
        const label = input.nextElementSibling;
        const text = label.dataset.label + ' (' + count + ')';
        if (label.textContent !== text) label.textContent = text;
      });
    });
  }

  function renderMount(mount) {
    mount.replaceChildren();
    if (!ready || !cards.length) return;
    const clear = element('button', 'Clear custom filters');
    clear.type = 'button';
    clear.dataset.zuppiClear = '';
    clear.addEventListener('click', () => {
      selections.forEach((values) => values.clear());
      limit = pageSize;
      update();
    });
    mount.append(clear);

    groups.forEach(([group, title]) => {
      const options = new Set(cards.map((card) => card.values[group]).filter(Boolean));
      selections.get(group).forEach((value) => options.add(value));
      if (!options.size) return;
      const details = element('details');
      details.open = true;
      details.append(element('summary', title));
      [...options].sort((a, b) => a.localeCompare(b)).forEach((value) => {
        const label = element('label');
        const input = element('input');
        input.type = 'checkbox';
        input.value = value;
        input.dataset.group = group;
        input.addEventListener('change', (event) => {
          event.stopPropagation();
          const values = selections.get(group);
          if (input.checked) values.add(value);
          else values.delete(value);
          limit = pageSize;
          update();
        });
        const text = element('span');
        text.dataset.label = group === 'offer' ? 'On sale' : value;
        label.append(input, text);
        details.append(label);
      });
      mount.append(details);
    });
  }

  async function load(url, initialGrid, signal) {
    if (!initialGrid) return [];
    const native = [...initialGrid.querySelectorAll(cardSelector)];
    const pageCount = Number(initialGrid.dataset.lastPage);
    const currentPage = Number(native[0]?.dataset.page || 1);
    const pages = [];
    async function getPage(page) {
      if (page === currentPage) return native.filter((node) => Number(node.dataset.page) === page);
      url.searchParams.set('page', page);
      const response = await fetch(url.href, { signal });
      if (!response.ok) throw new Error('Collection page returned ' + response.status);
      const markup = new DOMParser().parseFromString(await response.text(), 'text/html');
      const source = markup.querySelector(gridSelector);
      if (!source) throw new Error('Collection pagination markup is missing');
      return [...source.querySelectorAll(cardSelector)];
    }
    for (let page = 1; page <= pageCount; page += 3) {
      const batch = Array.from({ length: Math.min(3, pageCount - page + 1) }, (_, index) => getPage(page + index));
      pages.push(...await Promise.all(batch));
    }
    const byId = new Map();
    pages.flat().forEach((node) => {
      byId.set(node.dataset.productId, {
        node,
        values: { type: node.dataset.zuppiType, brand: node.dataset.zuppiBrand, offer: node.dataset.zuppiOffer },
      });
    });
    return [...byId.values()];
  }

  async function sync() {
    const mounts = [...section.querySelectorAll('[data-zuppi-custom-facets]')];
    if (!mounts.length) return;
    const nextGrid = section.querySelector(gridSelector);
    const url = new URL(location.href);
    url.hash = '';
    url.searchParams.delete('page');
    url.searchParams.set('section_id', sectionId);
    if (key === url.href && grid === nextGrid) {
      const newMounts = mounts.filter((mount) => !mounted.includes(mount) || (ready && cards.length && !mount.firstChild));
      mounted = mounts;
      newMounts.forEach(renderMount);
      if (newMounts.length) update();
      return;
    }

    controller?.abort();
    resultControls?.remove();
    countLabels.clear();
    grid?.removeAttribute('data-zuppi-filtering');
    key = url.href;
    grid = nextGrid;
    mounted = mounts;
    ready = false;
    mounted.forEach((mount) => { mount.textContent = grid ? 'Loading filters…' : ''; });
    const request = new AbortController();
    controller = request;
    try {
      cards = await load(url, grid, request.signal);
      if (request.signal.aborted) return;
      pageSize = Number(grid?.querySelectorAll(cardSelector).length) || 24;
      limit = pageSize;
      ready = true;
      mounted.forEach(renderMount);
      update();
    } catch (error) {
      if (request.signal.aborted) return;
      mounted.forEach((mount) => {
        const retry = element('button', 'Retry loading filters');
        retry.type = 'button';
        retry.addEventListener('click', () => { key = undefined; sync(); });
        mount.replaceChildren(retry);
      });
      console.error('Could not load collection filters', error);
    }
  }
  new MutationObserver(sync).observe(section, { childList: true, subtree: true });
  sync();
}

const initialized = new WeakSet();
function initialize(root) {
  root.querySelectorAll('[data-zuppi-custom-facets]').forEach((mount) => {
    const sectionId = mount.dataset.zuppiCustomFacets;
    const section = document.getElementById('shopify-section-' + sectionId);
    if (!section || initialized.has(section)) return;
    initialized.add(section);
    setup(section, sectionId);
  });
}

initialize(document);
document.addEventListener('shopify:section:load', (event) => initialize(event.target));
