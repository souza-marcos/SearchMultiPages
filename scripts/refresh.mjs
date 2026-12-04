import { readLibercarCards } from './libercar.mjs';
import { chromium } from 'playwright-core';
import { readFile, writeFile, rename } from 'node:fs/promises';
import { regional, safeUrl } from '../public/catalog.mjs';

const file = new URL('../public/catalog.json', import.meta.url);
const now = new Date().toISOString();
const previous = JSON.parse(await readFile(file, 'utf8').catch(() => '{}'));
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const snapshot = { stores: {} };
// Os sites apresentam valores em reais no HTML. Converter a vírgula decimal
// para centavos mantém as comparações e a persistência exatas.
function cents(text) {
  const m = text?.match(/R\$\s*([\d.]+,\d{2})/);
  return m ? Number(m[1].replace(/[.,]/g, '')) : null;
}
// Falhas HTTP ou timeout invalidam a coleta desta loja, sem interromper as
// demais consultas executadas em paralelo.
async function visit(page, url) {
  const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 25000 });
  if (!response?.ok()) throw new Error('HTTP ' + response?.status());
}
// Percorre as páginas do catálogo da Libercar e deduplica por SKU. O preço
// anunciado no Pix e o parcelamento são campos diferentes para o usuário.
async function libercar(page) {
  let next = 'https://libercar.com.br/produtos/',
    partial = false;
  const items = new Map(),
    seenPages = new Set();
  while (next && !seenPages.has(next) && seenPages.size < 60) {
    seenPages.add(next);
    try {
      await visit(page, next);
      await page.locator('.product-grid-item').first().waitFor({ timeout: 8000 });
      const batch = await page.locator('.product-grid-item').evaluateAll(readLibercarCards);
      const before = items.size;
      for (const r of batch) {
        if (!r.name || !r.url || !r.sku) continue;
        const generic = new URL(r.url).pathname === '/produto/';
        items.set(r.sku, {
          name: r.name,
          sku: r.sku,
          gtin: r.gtin,
          brand: r.brand,
          mpn: r.mpn,
          url: generic ? next : r.url,
          price: cents(r.cash),
          payment: /pix/i.test(r.payment) ? 'Pix' : 'À vista',
          installments: Number(r.count) || null,
          installment: cents(r.installment),
          quantity: /\b(?:kit|par|jogo)\b/i.test(r.name) ? null : 1,
          category: /\d{3}\/\d{2}[RD]\d{2}/i.test(r.name) ? 'pneu' : '',
          available: r.available,
        });
      }
      if (items.size === before) {
        partial = true;
        break;
      }
      const link = await page
        .locator('a.wd-load-more[href], a.next.page-numbers')
        .first()
        .getAttribute('href', { timeout: 1200 })
        .catch(() => null);
      next = link && safeUrl(new URL(link, next).href, regional[0].domain);
    } catch (error) {
      if (!items.size) throw error;
      console.warn('Libercar: catálogo parcial.', error.message.split('\n')[0]);
      partial = true;
      break;
    }
  }
  return { items: [...items.values()], partial: partial || Boolean(next) };
}
// A loja renderiza seu catálogo com JavaScript, então a coleta lê os cartões
// depois que o navegador terminou de montá-los.
async function oleo(page) {
  await visit(page, 'https://oleopneusbrasil.com.br/pneus/');
  const links = page.getByRole('link', { name: 'Ficha Técnica', exact: true });
  await links.first().waitFor({ timeout: 18000 });
  const rows = await links.evaluateAll((anchors) =>
    anchors
      .map((a) => {
        let card = a.parentElement;
        while (card && !card.querySelector('h3')) card = card.parentElement;
        if (!card || card.querySelectorAll('h3').length !== 1) return null;
        return { name: card.querySelector('img')?.alt, text: card.innerText, url: a.href };
      })
      .filter(Boolean),
  );
  return {
    items: rows
      .filter((r) => r.name)
      .map((r) => ({
        name: r.name,
        url: r.url,
        category: 'pneu',
        price: cents(r.text),
        from: /a partir de/i.test(r.text),
        payment: 'À vista',
        quantity: 1,
      })),
  };
}
// Esta loja exibe ofertas por medida em vez de páginas individuais. Quando o
// texto não informa se o preço é por unidade ou por par, a quantidade fica vazia.
async function mr(page) {
  const url = 'https://mrpneusvaledoaco.com.br/';
  await visit(page, url);
  const lines = (await page.locator('body').innerText())
    .split(/\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  const items = [];
  const tire = /^[\wÀ-ÿ .-]+\s+\d{3}\/\d{2}\s*R\d{2}$/i;
  for (const [i, name] of lines.entries()) {
    if (!tire.test(name)) continue;
    const tail = [];
    for (const line of lines.slice(i + 1)) {
      if (tire.test(line) || tail.length >= 8) break;
      tail.push(line);
    }
    const value = tail.find((line) => /^Apenas\s+R\$/i.test(line));
    const match = value?.match(/R\$\s*(\d+)(?:,(\d{2}))?\s*$/);
    if (!match) continue;
    const pair = tail.some((line) => /2 pneus|\bpar de pneus/i.test(line));
    items.push({
      name,
      url,
      category: 'pneu',
      price: Number(match[1]) * 100 + Number(match[2] || 0),
      quantity: pair ? 2 : null,
      payment: 'Preço anunciado',
    });
  }
  return { items };
}
const collect = { libercar, oleo, mr };
try {
  await Promise.all(
    regional.map(async (shop) => {
      const page = await browser.newPage({ locale: 'pt-BR' });
      try {
        const { items, partial } = await collect[shop.id](page);
        const valid = items.filter((i) => i.name && safeUrl(i.url, shop.domain));
        if (!valid.length) throw new Error('Nenhuma oferta identificada');
        snapshot.stores[shop.id] = {
          status: partial ? 'partial' : 'ok',
          checked: now,
          attempted: now,
          items: valid,
        };
        console.log(shop.name, valid.length, partial ? '(parcial)' : '');
      } catch (error) {
        console.warn(shop.name, error.message.split('\n')[0]);
        // Preserva a última coleta como referência, mantendo data e status de
        // falha para que a interface não a apresente como preço atual.
        const old = previous.stores?.[shop.id];
        snapshot.stores[shop.id] = {
          status: 'unavailable',
          attempted: now,
          checked: old?.checked || null,
          items: old?.items || [],
        };
      } finally {
        await page.close();
      }
    }),
  );
} finally {
  await browser.close();
}
// Grava primeiro num arquivo temporário e renomeia ao final para evitar que o
// Pages receba um JSON truncado se a execução for interrompida durante a escrita.
await writeFile(new URL('./catalog.json.tmp', file), JSON.stringify(snapshot, null, 2) + '\n');
await rename(new URL('./catalog.json.tmp', file), file);
