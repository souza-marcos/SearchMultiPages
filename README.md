# ValePeça

Comparador regional de autopeças para GitHub Pages. A página inicial já traz uma busca por `175/65 R14`. Você pode pesquisar por medida, produto ou código, escolher as lojas e abrir a oferta original. **Gerenciar lojas** salva domínios adicionais no navegador.

## Publicar no GitHub Pages

1. Envie o projeto para a branch `main` do seu repositório, incluindo a pasta `.github/workflows`.
2. No GitHub, em **Settings → Pages → Build and deployment → Source**, selecione **GitHub Actions**.
3. Na aba **Actions**, abra **Atualizar ofertas e publicar no Pages** e clique em **Run workflow** na branch `main`. O workflow coleta os catálogos, sincroniza o site com a branch `gh-pages` e inicia a publicação. Abra **Settings → Pages** para ver o endereço.
4. Abra o mecanismo `e3cef4e1b69854428` no [painel do Google](https://programmablesearchengine.google.com/controlpanel/all). Em **Sites a pesquisar**, inclua os três domínios abaixo. A mesma configuração é necessária para novos domínios em um mecanismo restrito. O ID do mecanismo pode ser trocado em `public/catalog.mjs`.

```text
libercar.com.br
oleopneusbrasil.com.br
mrpneusvaledoaco.com.br
```

O workflow de atualização prepara os arquivos e o workflow de publicação fica disponível em `.github/workflows/deploy-pages.yml`. Ele também é copiado para a branch `gh-pages`, de onde inicia o deploy autorizado pelo ambiente deste repositório. Os caminhos relativos funcionam tanto em um domínio próprio quanto em `usuario.github.io/nome-do-repositorio/`. O navegador executa o componente oficial do Google. O ID público do mecanismo é a única configuração desse componente.

## Preços e atualização

O workflow consulta os sites no push, na execução manual e duas vezes ao dia (09:17 e 21:17 UTC). O coletor usa o Chrome disponível no runner Ubuntu, lê as ofertas exibidas e gera `public/catalog.json`. O último catálogo publicado fica em cache para a próxima execução. O repositório inclui uma consulta inicial para rodar a aplicação logo após o download.

- **Libercar** — o coletor percorre as páginas do catálogo e lê o valor no Pix, o parcelamento e o SKU de cada cartão.
- **Óleo e Pneus Brasil** — o coletor lê os cartões do catálogo de pneus após a renderização da página e preserva a condição “a partir de”.
- **MR Pneus Vale do Aço** — o coletor identifica as ofertas por medida e quantidade anunciada. Uma falha de acesso fica visível junto ao nome da loja.
- **Google** — a cada busca, o componente pesquisa nos domínios selecionados. A aplicação usa os dados estruturados de resultados individuais e identifica os preços indexados. Resultados sem preço mantêm o link para a loja. Uma loja adicionada pelo visitante entra nesse fluxo. Para coletar seu catálogo diretamente, é preciso implementar e validar a leitura dessa fonte em `scripts/refresh.mjs`.

Se uma loja falhar, o app preserva a data e a condição do último valor conferido. Após sete dias, pede nova consulta à loja. Uma oferta com validade explícita expirada perde o preço. O destaque de menor preço exige lojas distintas, identidade de produto por GTIN ou fabricante e referência, mesma quantidade e condição de pagamento. A ordenação padrão usa o valor anunciado e cada cartão informa sua condição.

## Rodar localmente

Para servir a versão incluída, basta Python 3:

```sh
python3 -m http.server 8000 --directory public
```

Abra **http://localhost:8000**. Para atualizar os dados localmente, use Node.js 22, npm e Google Chrome instalado no canal estável:

```sh
npm ci
npm test
npm run refresh
```

A verificação de interface em Chrome pode ser executada com `npm run test:browser`. Ela inicia e encerra seu próprio servidor local.
