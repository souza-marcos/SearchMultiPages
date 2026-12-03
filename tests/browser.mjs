import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { readLibercarCards } from '../scripts/libercar.mjs';
import { chromium } from 'playwright-core';

// A subpasta simula o endereço usuario.github.io/repositorio/ do Pages.
const server = createServer(async (req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname;
  const file = path === '/piloto/' ? 'index.html' : path.replace(/^\/piloto\//, '');
  if (!['index.html', 'app.mjs', 'catalog.mjs', 'catalog.json', 'style.css'].includes(file)) {
    res.writeHead(404).end();
    return;
  }
  const type = { html: 'text/html', mjs: 'text/javascript', json: 'application/json', css: 'text/css' }[
    file.split('.').pop()
  ];
  res.writeHead(200, { 'Content-Type': type });
  res.end(await readFile(new URL('../public/' + file, import.meta.url)));
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.setContent(
    '<article><h3><a href="https://libercar.com.br/produto/a">Pneu de teste</a></h3><span class="payment-discount"><del>R$ 335,90</del><ins data-wcsp-incash-ins>R$ 278,12</ins><span class="payment-name">no pix</span></span></article>',
  );
  const [sale] = await page.locator('article').evaluateAll(readLibercarCards);
  assert.equal(sale.cash, 'R$ 278,12');
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const origin = 'http://127.0.0.1:' + server.address().port + '/piloto/';
  // Uma resposta controlada exercita também o caso em que o Google entrega preço.
  await page.route('https://cse.google.com/cse.js?*', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: `
    let renderedName;
    window.google={search:{cse:{element:{
      render:config=>{renderedName=config.gname;},
      getElement:name=>name===renderedName?{
        clearAllResults(){},
        execute(q){setTimeout(()=>window.__gcse.searchCallbacks.web.ready(name,q,[],q.startsWith('abc')?[{
          url:'https://libercar.com.br/produto/abc',titleNoFormatting:'ABC',
          richSnippet:{product:[{name:'Peça ABC'}],offer:[{price:'17.89',pricecurrency:'BRL'}]}
        }]:[]),0)}
      }:null
    }}}};
    window.__gcse.initializationCallback();`,
    }),
  );
  await page.goto(origin);
  await page.waitForSelector('.offer');
  assert.ok((await page.locator('.offer').count()) >= 2);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const checks = page.locator('#shops input');
  for (const check of await checks.all()) await check.uncheck();
  await page.getByText('Selecione pelo menos uma loja.', { exact: true }).first().waitFor();
  assert.equal(await page.locator('.offer').count(), 0);
  await checks.first().check();
  await page.locator('#query').fill('abc');
  await page.locator('#search button').click();
  await page.getByText('Peça ABC', { exact: true }).waitFor();
  assert.match(await page.locator('.amount').innerText(), /17,89/);
  await page.locator('#query').fill('Produto-sem-correspondência');
  await page.locator('#search button').click();
  await page.getByText('Nenhuma oferta disponível', { exact: false }).waitFor();
  await page.click('#manage');
  await page.fill('#shop-name', 'Minha loja');
  await page.fill('#domain', 'loja.exemplo.com.br');
  await page.locator('#add button').click();
  await page.click('#close');
  await page.reload();
  assert.ok(await page.getByRole('checkbox', { name: /Minha loja/ }).isChecked());
  await page.click('#manage');
  await page.getByRole('button', { name: 'Remover Minha loja' }).click();
  await page.click('#close');
  assert.equal(await page.getByRole('checkbox', { name: /Minha loja/ }).count(), 0);
  await page.unroute('https://cse.google.com/cse.js?*');
  await page.route('https://cse.google.com/cse.js?*', (r) => r.abort());
  await page.goto(origin);
  await page.waitForSelector('.offer');
  assert.match(await page.locator('#web-status').textContent(), /Falha/);
  assert.equal(errors.length, 0, errors.join('\n'));
  console.log(
    'OK: subpasta, celular, consulta, preço indexado, falha do Google, seleção e cadastro de lojas.',
  );
} finally {
  await browser?.close();
  server.close();
}
