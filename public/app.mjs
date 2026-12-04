import {
  engine,
  regional,
  matches,
  safeUrl,
  bestOffers,
  expired,
  recent,
  googleOffer,
  money,
} from './catalog.mjs';

const $ = (id) => document.getElementById(id);
const el = (tag, text, cls) => {
  const n = document.createElement(tag);
  if (text != null) n.textContent = text;
  if (cls) n.className = cls;
  return n;
};
const link = (label, url) => {
  const a = el('a', label);
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  return a;
};
// Preferências são locais ao navegador; o comparador não precisa de conta nem
// envia seleção ou lojas pessoais para um servidor.
function read(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem('valepeca:' + key)) ?? fallback;
  } catch {
    return fallback;
  }
}
function save(key, value) {
  try {
    localStorage.setItem('valepeca:' + key, JSON.stringify(value));
  } catch {}
}
function domainOf(value) {
  try {
    const u = new URL(value.includes('://') ? value : 'https://' + value);
    const domain = u.hostname.toLowerCase().replace(/^www\./, '');
    if (
      !/^https?:$/.test(u.protocol) ||
      !/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain) ||
      u.username ||
      u.password ||
      u.port ||
      u.search ||
      u.hash ||
      u.pathname !== '/'
    )
      return '';
    return domain;
  } catch {
    return '';
  }
}
// Lojas adicionadas aqui servem para a busca do Google neste navegador. O
// coletor agendado só cobre os domínios que têm um adaptador no servidor.
const stored = read('stores', []);
let extras = Array.isArray(stored)
  ? stored.filter(
      (s) =>
        s &&
        typeof s.name === 'string' &&
        s.id === s.domain &&
        domainOf(s.domain) === s.domain &&
        !regional.some((r) => r.domain === s.domain),
    )
  : [];
const shops = () => [...regional, ...extras];
const savedSelection = read('selected', null);
let selected = new Set(
  Array.isArray(savedSelection)
    ? savedSelection.filter((id) => shops().some((s) => s.id === id))
    : shops().map((s) => s.id),
);
let query = new URL(location.href).searchParams.get('q')?.trim().slice(0, 160) || '175/65 R14';
let catalogs = {},
  catalogError = false,
  catalogReady = false;
let googleRows = [],
  googleQuery = '',
  widget,
  timeout,
  searchState = '';
const dateText = (value) =>
  new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(value));
$('query').value = query;

function showStores() {
  $('shops').replaceChildren();
  $('registered').replaceChildren();
  for (const s of shops()) {
    const label = el('label', null, 'shop'),
      check = el('input'),
      name = el('span');
    check.type = 'checkbox';
    check.checked = selected.has(s.id);
    check.addEventListener('change', () => {
      if (check.checked) selected.add(s.id);
      else selected.delete(s.id);
      save('selected', [...selected]);
      search();
    });
    name.append(el('strong', s.name), el('small', s.city || s.domain));
    label.append(check, name);
    $('shops').append(label);
    const row = el('div', null, 'registered');
    row.append(el('span', s.name + ' · ' + s.domain));
    if (extras.includes(s)) {
      const remove = el('button', 'Remover', 'remove');
      remove.setAttribute('aria-label', 'Remover ' + s.name);
      remove.onclick = () => {
        extras = extras.filter((x) => x.id !== s.id);
        selected.delete(s.id);
        persistStores();
      };
      row.append(remove);
    }
    $('registered').append(row);
  }
}
// Atualiza a lista e a busca depois de uma alteração persistida nas lojas.
function persistStores() {
  save('stores', extras);
  save('selected', [...selected]);
  showStores();
  search();
}
$('manage').onclick = () => $('settings').showModal();
$('close').onclick = () => $('settings').close();
$('add').onsubmit = (e) => {
  e.preventDefault();
  const domain = domainOf($('domain').value.trim()),
    name = $('shop-name').value.trim();
  const error = !name
    ? 'Informe o nome da loja.'
    : !domain
      ? 'Informe apenas o domínio da loja.'
      : shops().some((s) => s.domain === domain)
        ? 'Esta loja já está cadastrada.'
        : '';
  $('form-error').textContent = error;
  if (error) return;
  extras.push({ id: domain, domain, name, city: $('city').value.trim() });
  selected.add(domain);
  persistStores();
  $('add').reset();
};
function compare(queryText) {
  query = queryText.trim().slice(0, 160);
  if (!query) return;
  $('query').value = query;
  // Mantém o termo na URL para que uma busca possa ser compartilhada e aberta
  // novamente sem alterar o endereço ao alternar filtros.
  const url = new URL(location.href);
  url.searchParams.set('q', query);
  history.replaceState(null, '', url);
  search();
}
$('search').onsubmit = (e) => {
  e.preventDefault();
  if ($('query').value.trim()) compare($('query').value);
};
document
  .querySelectorAll('.suggestions button')
  .forEach((b) => (b.onclick = () => compare(b.textContent)));
$('order').onchange = render;

function renderOffer(row, shop, best) {
  const card = el('article', null, 'offer'),
    info = el('div'),
    price = el('div', null, 'pricebox');
  info.append(
    el('div', [shop.name, shop.city].filter(Boolean).join(' · '), 'shopline'),
    el('h3', row.name),
  );
  const spec = [];
  if (row.sku) spec.push('Cód. ' + row.sku);
  if (row.available === true) spec.push('Em estoque na consulta');
  if (row.available === false) spec.push('Indisponível na consulta');
  if (spec.length) info.append(el('div', spec.join(' · '), 'spec'));
  if (row.checked)
    info.append(el('div', 'Consulta em ' + dateText(row.checked) + ' (Brasília)', 'when'));
  if (best) info.append(el('span', 'Menor preço para este produto', 'best'));
  // Exibe o valor e a forma de pagamento em campos separados para não comparar
  // silenciosamente preço à vista, preço parcelado e valores por conjunto.
  if (row.price) {
    if (row.from) price.append(el('div', 'A partir de', 'terms'));
    price.append(el('div', money(row.price), 'amount'));
    const terms = [row.payment];
    if (row.quantity) terms.push(row.quantity === 1 ? 'unidade' : 'conjunto de ' + row.quantity);
    if (row.cached) terms.push('último valor registrado');
    price.append(el('div', terms.join(' · '), 'terms'));
    if (row.installments && row.installment)
      price.append(
        el(
          'div',
          row.installments +
            '× de ' +
            money(row.installment) +
            ' (total ' +
            money(row.installments * row.installment) +
            ')',
          'terms',
        ),
      );
  } else price.append(el('div', row.expired ? 'Oferta vencida' : 'Preço sob consulta', 'terms'));
  price.append(link(row.price ? 'Ver oferta na loja' : 'Consultar na loja', row.url));
  card.append(info, price);
  return card;
}
// Combina ofertas verificadas pelo coletor com páginas de produto do Google.
// O preço em cache só aparece enquanto a última coleta tiver até sete dias.
function render() {
  const list = $('items'),
    notes = $('notices');
  list.replaceChildren();
  notes.replaceChildren();
  $('result-title').textContent = 'Ofertas para “' + query + '”';
  const active = shops().filter((s) => selected.has(s.id)),
    rows = [];
  for (const shop of active) {
    const cat = catalogs[shop.id],
      seen = new Set();
    for (const item of cat?.items || []) {
      if (!matches(item, query) || !safeUrl(item.url, shop.domain)) continue;
      const fresh = recent(cat.checked),
        ended = expired(item.validUntil);
      const r = {
        ...item,
        store: shop.id,
        checked: cat.checked,
        confirmed: fresh && cat.status !== 'unavailable',
        cached: cat.status === 'unavailable',
        expired: ended,
        price: fresh && !ended ? item.price : null,
      };
      rows.push(r);
      seen.add(item.url.replace(/\/$/, ''));
    }
    for (const r of googleRows)
      if (r.product && r.store === shop.id && !seen.has(r.url.replace(/\/$/, ''))) {
        rows.push(r);
        seen.add(r.url.replace(/\/$/, ''));
      }
    let detail = '';
    if (cat?.status === 'unavailable') detail = 'Consulta ao catálogo indisponível.';
    else if (cat?.status === 'partial') detail = 'A consulta cobriu parte do catálogo.';
    else if (cat?.checked && !recent(cat.checked))
      detail = 'Os preços registrados precisam de atualização.';
    else if (cat && !rows.some((r) => r.store === shop.id))
      detail = 'Nenhuma oferta encontrada no catálogo para esta busca.';
    else if (!cat && catalogReady)
      detail = catalogError ? 'Falha ao carregar o catálogo.' : 'Consulta pelo índice do Google.';
    if (detail) {
      const p = el('p', null, 'notice');
      p.append(
        el('strong', shop.name + ' · '),
        detail + ' ',
        link('Abrir loja', 'https://' + shop.domain + '/'),
      );
      notes.append(p);
    }
  }
  const by = $('order').value;
  rows.sort((a, b) =>
    by === 'store'
      ? shops()
          .find((s) => s.id === a.store)
          .name.localeCompare(shops().find((s) => s.id === b.store).name, 'pt-BR')
      : by === 'name'
        ? a.name.localeCompare(b.name, 'pt-BR')
        : (a.price ?? Infinity) - (b.price ?? Infinity) || a.name.localeCompare(b.name, 'pt-BR'),
  );
  const best = bestOffers(rows);
  for (const row of rows)
    list.append(
      renderOffer(
        row,
        active.find((s) => s.id === row.store),
        best.has(row),
      ),
    );
  const n = rows.length,
    k = new Set(rows.map((r) => r.store)).size;
  $('summary').textContent = n
    ? n + ' ' + (n === 1 ? 'resultado' : 'resultados') + ' em ' + k + ' ' + (k === 1 ? 'loja' : 'lojas')
    : 'Comparação de preços';
  if (!n)
    list.append(
      el(
        'div',
        !active.length
          ? 'Selecione pelo menos uma loja.'
          : !catalogReady
            ? 'Carregando ofertas…'
            : searchState === 'waiting'
              ? 'Buscando outras ofertas no Google…'
              : 'Nenhuma oferta disponível para esta busca. Experimente outra medida ou código.',
        'empty',
      ),
    );
}
function setWeb(state, message) {
  searchState = state;
  $('web-status').textContent = message;
  render();
}
// A API do Google só existe depois de o script carregar e de o elemento ser
// criado no callback de inicialização.
function executeGoogle() {
  if (!googleQuery || !widget) return;
  try {
    widget.execute(googleQuery);
  } catch {
    setWeb('failed', 'Busca do Google indisponível.');
  }
}
// O índice complementa os catálogos, mas não substitui a coleta de preço, pois
// seus snippets podem não trazer preço ou podem refletir uma indexação antiga.
function search() {
  clearTimeout(timeout);
  googleRows = [];
  const domains = shops()
    .filter((s) => selected.has(s.id))
    .map((s) => 'site:' + s.domain);
  googleQuery = domains.length ? query + ' (' + domains.join(' OR ') + ')' : '';
  widget?.clearAllResults();
  if (!googleQuery) {
    setWeb('idle', 'Selecione pelo menos uma loja.');
    return;
  }
  setWeb('waiting', 'Consultando o índice do Google…');
  timeout = setTimeout(
    () => setWeb('failed', 'O Google não respondeu. Os resultados dos catálogos continuam disponíveis.'),
    12000,
  );
  executeGoogle();
}
window.__gcse = {
  parsetags: 'explicit',
  initializationCallback() {
    const api = window.google.search.cse.element;
    // Busca separada permite mostrar controles próprios e manter o layout da
    // comparação independente dos elementos visuais do Google.
    api.render({
      div: 'google-results',
      tag: 'searchresults-only',
      gname: 'lojas',
      attributes: { autoSearchOnLoad: false, enableHistory: false },
    });
    widget = api.getElement('lojas');
    executeGoogle();
  },
  searchCallbacks: {
    web: {
      ready(_name, q, _promos, results) {
        // Ignora respostas de consultas anteriores que chegaram depois de o
        // usuário trocar o termo ou as lojas selecionadas.
        if (q !== googleQuery) return;
        clearTimeout(timeout);
        googleRows = results
          .map((r) =>
            googleOffer(
              r,
              shops().filter((s) => selected.has(s.id)),
            ),
          )
          .filter(Boolean);
        setWeb(
          'ready',
          googleRows.length
            ? googleRows.length +
                (googleRows.length === 1
                  ? ' página encontrada nas lojas selecionadas.'
                  : ' páginas encontradas nas lojas selecionadas.')
            : 'O Google não retornou páginas das lojas selecionadas.',
        );
        if (googleRows.length && !document.querySelector('.offer')) $('web').open = true;
      },
    },
  },
};
showStores();
search();
const script = document.createElement('script');
script.src = 'https://cse.google.com/cse.js?cx=' + engine;
script.async = true;
script.onerror = () => {
  clearTimeout(timeout);
  setWeb('failed', 'Falha ao carregar a busca do Google.');
};
document.head.append(script);
try {
  const response = await fetch('./catalog.json', { cache: 'no-cache' });
  if (!response.ok) throw new Error();
  catalogs = (await response.json()).stores;
} catch {
  catalogError = true;
}
catalogReady = true;
render();
