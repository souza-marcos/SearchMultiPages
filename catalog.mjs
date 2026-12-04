export const engine = 'e3cef4e1b69854428';
export const regional = [
  { id: 'libercar', name: 'Libercar', city: 'Ipatinga', domain: 'libercar.com.br' },
  {
    id: 'oleo',
    name: 'Óleo e Pneus Brasil',
    city: 'Governador Valadares',
    domain: 'oleopneusbrasil.com.br',
  },
  { id: 'mr', name: 'MR Pneus Vale do Aço', city: 'Ipatinga', domain: 'mrpneusvaledoaco.com.br' },
];

// Unifica acentos, pontuação e grafias de medidas para que a busca local
// encontre a mesma peça em catálogos com formatos diferentes.
export function normalized(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/(\d{3})\s*[/ -]\s*(\d{2})\s*[- ]?\s*([rd])\s*(\d{2})/g, '$1$2$3$4')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}
// Exige todos os termos em nome, código ou identificadores da peça para evitar
// que uma busca por vários termos retorne correspondências parciais.
export function matches(item, query) {
  const words = normalized(query).split(' ').filter(Boolean);
  const description = normalized(
    [item.name, item.sku, item.brand, item.gtin, item.mpn, item.category].join(' '),
  );
  return words.every((word) => description.includes(word));
}
// Aceita apenas URLs HTTPS do domínio cadastrado, inclusive subdomínios, antes
// de exibir links recebidos dos catálogos ou do Google.
export function safeUrl(raw, domain) {
  try {
    const u = new URL(raw);
    if (
      u.protocol === 'https:' &&
      !u.username &&
      !u.password &&
      !u.port &&
      (u.hostname === domain || u.hostname.endsWith('.' + domain))
    )
      return u.href;
  } catch {}
  return null;
}
// Guarda valores monetários em centavos até a formatação para evitar erros de
// arredondamento causados por números decimais binários.
export function money(cents) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(cents / 100);
}
// Interpreta uma data sem horário como válida até o fim do dia local em Minas
// Gerais para não retirar promoções antes de seu último dia.
export function expired(date, now = Date.now()) {
  if (!date) return false;
  const end = /^\d{4}-\d{2}-\d{2}$/.test(date) ? date + 'T23:59:59-03:00' : date;
  const limit = Date.parse(end);
  return !Number.isFinite(limit) || limit < now;
}
// Limita a confiança em valores coletados a sete dias. Depois desse prazo o
// app mantém o produto e o link, mas pede ao usuário que confira o preço.
export function recent(date, now = Date.now()) {
  const age = now - Date.parse(date);
  return Number.isFinite(age) && age >= -60000 && age <= 7 * 86400000;
}
// O SKU de uma loja não identifica o produto no catálogo de outra.
// Só marca menor preço quando há identidade compartilhável, preço confirmado,
// quantidade unitária conhecida e mesma condição de pagamento em duas lojas.
export function bestOffers(rows) {
  const groups = new Map();
  for (const r of rows) {
    if (
      !(r.price > 0) ||
      !r.quantity ||
      r.from ||
      r.indexed ||
      !r.confirmed ||
      !['Pix', 'À vista', 'Cartão'].includes(r.payment) ||
      r.available === false
    )
      continue;
    const identity = r.gtin || (r.brand && r.mpn && normalized(r.brand) + ':' + normalized(r.mpn));
    if (!identity) continue;
    const key = [identity, r.quantity, r.payment].join('|');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  const best = new Set();
  for (const offers of groups.values()) {
    if (new Set(offers.map((o) => o.store)).size < 2) continue;
    const min = Math.min(...offers.map((o) => o.price));
    if (offers.some((o) => o.price > min))
      offers.filter((o) => o.price === min).forEach((o) => best.add(o));
  }
  return best;
}
// O componente do Google devolve redirecionamentos e rich snippets opcionais.
// O preço só é aproveitado quando há um produto e uma oferta em BRL inequívocos.
export function googleOffer(result, stores) {
  let url;
  try {
    const source = new URL(result.url);
    url =
      source.origin === 'https://www.google.com' && source.pathname === '/url'
        ? source.searchParams.get('q') || source.searchParams.get('url')
        : source.href;
  } catch {
    return null;
  }
  const shop = stores.find((s) => safeUrl(url, s.domain));
  if (!shop) return null;
  const snippet = result.richSnippet || {};
  const products = [snippet.product || []].flat();
  const offers = [snippet.offer || []].flat();
  const meta = [snippet.metatags || []].flat()[0] || {};
  const p = products.length === 1 ? products[0] : null;
  const metaProduct = !products.length && meta['og:type'] === 'product';
  const o =
    p && offers.length === 1
      ? offers[0]
      : metaProduct && !offers.length
        ? {
            price: meta['product:price:amount'],
            pricecurrency: meta['product:price:currency'],
          }
        : null;
  const numeric = /^\d+(?:[.,]\d{1,2})?$/.test(o?.price) ? Number(String(o.price).replace(',', '.')) : 0;
  const ended = expired(o?.pricevaliduntil);
  const price =
    numeric > 0 && String(o?.pricecurrency).toUpperCase() === 'BRL' && !ended
      ? Math.round(numeric * 100)
      : null;
  return {
    store: shop.id,
    name: p?.name || result.titleNoFormatting || shop.name,
    url,
    product: Boolean(p || metaProduct),
    price,
    indexed: true,
    payment: 'Preço indexado',
    quantity: null,
    gtin: p?.gtin13,
    expired: ended,
    validUntil: o?.pricevaliduntil,
  };
}
