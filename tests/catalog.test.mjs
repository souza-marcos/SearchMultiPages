import test from 'node:test';
import assert from 'node:assert/strict';
import {
  matches,
  bestOffers,
  expired,
  recent,
  googleOffer,
  regional,
  safeUrl,
} from '../public/catalog.mjs';

test('consulta com medida, nome, acentos e SKU', () => {
  const item = { name: 'Pneu 175/65R14 Órbita', sku: 'ABC-42' };
  for (const q of ['175/65 R14', '175 65 r14', 'orbita 175/65r14', 'ABC-42'])
    assert.ok(matches(item, q));
  assert.ok(!matches(item, '205/55 R16'));
});
test('destaca apenas produtos idênticos e condições comparáveis em lojas diferentes', () => {
  const a = {
    store: 'a',
    gtin: '7891234567895',
    price: 100,
    quantity: 1,
    payment: 'Pix',
    confirmed: true,
  };
  const b = { ...a, store: 'b', price: 120 };
  for (const override of [
    { store: 'a' },
    { gtin: '7890000000000' },
    { quantity: 2 },
    { payment: 'À vista' },
    { confirmed: false },
    { from: true },
    { indexed: true },
    { available: false },
    { price: 100 },
  ])
    assert.equal(bestOffers([a, { ...b, ...override }]).size, 0);
  assert.deepEqual([...bestOffers([a, b])], [a]);
  assert.equal(
    bestOffers([
      { ...a, gtin: null },
      { ...b, gtin: null },
    ]).size,
    0,
  );
});
test('respeita validade de ofertas e idade da coleta', () => {
  assert.ok(expired('2026-11-30', Date.parse('2026-12-01T03:00:00Z')));
  assert.ok(!expired('2026-11-30', Date.parse('2026-12-01T02:59:59Z')));
  assert.ok(!recent('2026-11-20T00:00:00Z', Date.parse('2026-12-03T00:00:00Z')));
});
test('respostas do Google com moeda, domínio e identificação inequívocos', () => {
  const p = { name: 'Pneu' },
    o = { price: '278.12', pricecurrency: 'BRL' };
  const r = { url: 'https://libercar.com.br/produto/a', richSnippet: { product: [p], offer: [o] } };
  assert.equal(googleOffer(r, regional).price, 27812);
  for (const patch of [
    { product: [] },
    { offer: [o, o] },
    { offer: [{ ...o, pricecurrency: 'USD' }] },
    { offer: [{ ...o, pricevaliduntil: '2000-11-30' }] },
  ])
    assert.equal(
      googleOffer({ ...r, richSnippet: { ...r.richSnippet, ...patch } }, regional).price,
      null,
    );
  assert.equal(googleOffer({ ...r, url: 'https://outsider.example' }, regional), null);
  assert.equal(safeUrl('https://libercar.com.br.other.example', 'libercar.com.br'), null);
});
test('resolve destino em links retornados pelo componente real do Google', () => {
  const url = 'https://libercar.com.br/produto/a';
  const r = { url: 'https://www.google.com/url?q=' + encodeURIComponent(url) };
  assert.equal(googleOffer(r, regional).url, url);
  assert.equal(googleOffer(r, regional).product, false);
  assert.equal(
    googleOffer({ ...r, url: r.url.replace('www.google.com', 'redirect.example') }, regional),
    null,
  );
});
