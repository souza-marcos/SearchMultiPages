// Extrai um cartão por vez dentro do contexto do navegador para aproveitar
// atributos estruturados do produto sem tentar interpretar HTML no servidor.
export function readLibercarCards(cards) {
  return cards.map((card) => {
    const title = card.querySelector('h3 a');
    const text = (sel) => card.querySelector(sel)?.textContent.trim() || '';
    return {
      name: title?.textContent.trim(),
      url: title?.href,
      sku: text('.wd-sku'),
      gtin:
        card.querySelector('[itemprop="gtin13"], [itemprop="gtin14"], [itemprop="gtin12"]')?.content ||
        undefined,
      brand: card.querySelector('[itemprop="brand"]')?.content || undefined,
      mpn: card.querySelector('[itemprop="mpn"]')?.content || undefined,
      cash: text('[data-wcsp-incash-ins], [data-wcsp-incash-price]'),
      payment: text('.payment-discount .payment-name'),
      count: text('[data-wcsp-card-best-no-fee]'),
      installment: text('[data-wcsp-best-no-fee-price]'),
      available: card.querySelector('.in-stock')
        ? true
        : card.querySelector('.out-of-stock')
          ? false
          : null,
    };
  });
}
