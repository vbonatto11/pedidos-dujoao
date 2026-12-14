// Produto novo pelo painel: ação novoProduto (planilha) e formulário da aba Produtos.
const { chromium } = require('playwright');
const OUT = process.argv[2] || require('path').join(require('os').tmpdir(), 'dujoao-telas');
const B = 'http://localhost:8790';
const post = async (o) => (await fetch(B + '/exec', { method: 'POST', body: JSON.stringify(o) })).json();
const estado = async () => (await fetch(B + '/__estado')).json();
let falhas = 0;
const ok = (c, m) => { console.log((c ? 'OK   ' : 'FALHA') + ' ' + m); if (!c) falhas++; };
const esp = (s) => String(s).replace(/\s+/g, ' ').trim();
const idsDaPlanilha = (est) => { const t = est.abas.Produtos; const c = t[0].indexOf('ID'); return t.slice(1).map((l) => l && l[c]).filter(Boolean); };

let b;
(async () => {
  await fetch(B + '/__reset');
  await fetch(B + '/exec?acao=catalogo');

  // ---------- planilha (API) ----------
  let r = await post({ acao: 'novoProduto', produto: { categoria: 'Linguiça Vulcão', nome: 'X', preco: 10 } });
  ok(!r.ok && r.codigo === 'sessao', 'sem senha: recusado');
  const token = (await post({ acao: 'entrar', senha: 'senha-teste-123' })).token;
  const novo = (produto) => post({ acao: 'novoProduto', token, produto });
  for (const [prod, msg] of [
    [{ categoria: '', nome: 'Linguiça Teste', preco: 10 }, 'sem categoria'],
    [{ categoria: 'Linguiça Vulcão', nome: 'A', preco: 10 }, 'nome curto demais'],
    [{ categoria: 'Linguiça Vulcão', nome: 'Linguiça Teste', preco: 0 }, 'preço zero'],
    [{ categoria: 'Linguiça Vulcão', nome: 'Linguiça Teste', preco: 'abc' }, 'preço inválido'],
  ]) { r = await novo(prod); ok(!r.ok && r.codigo === 'validacao', 'validação: ' + msg); }

  r = await novo({ categoria: 'Linguiça Vulcão', nome: 'Linguiça Vulcão Calabresa', curto: 'Calabresa', detalhe: 'Calabresa e mussarela', preco: 49.9, unidade: 'un' });
  ok(r.ok && r.id === 'vulcao-calabresa', 'ID segue o padrão da categoria: ' + r.id);
  let ids = idsDaPlanilha(await estado());
  ok(ids.indexOf('vulcao-calabresa') === ids.indexOf('vulcao-romeu-julieta') + 1, 'linha entra logo depois do último sabor de Vulcão');
  const p = r.catalogo.find((x) => x.id === 'vulcao-calabresa');
  ok(p && p.categoria === 'Linguiça Vulcão' && p.curto === 'Calabresa' && p.preco === 49.9 && p.disponivel === true && p.unidade === 'un', 'catálogo devolvido com o produto à venda');
  r = await novo({ categoria: 'linguiça vulcao', nome: 'LINGUIÇA VULCÃO  calabresa', preco: 50 });
  ok(!r.ok && r.codigo === 'duplicado', 'nome repetido (maiúsculas, acento, espaços) é recusado');
  r = await novo({ categoria: 'Linguiça Vulcão', nome: 'Linguiça Vulcão Nozes Especial', curto: 'Nozes', preco: 52 });
  ok(r.ok && r.id === 'vulcao-nozes-2', 'ID que já existe ganha número: ' + r.id);
  r = await novo({ categoria: 'Kits', nome: 'Kit Churrasco', preco: 99.9 });
  ids = idsDaPlanilha(await estado());
  ok(r.ok && r.id === 'kit-churrasco' && ids[ids.length - 1] === 'kit-churrasco', 'categoria nova vai para o fim: ' + r.id);
  r = await novo({ categoria: 'Congelados', nome: 'Costela suína', preco: 42.5, unidade: 'kg' });
  ok(r.ok && r.catalogo.find((x) => x.id === r.id).unidade === 'kg', 'produto por quilo: ' + r.id);
  const cat = await (await fetch(B + '/exec?acao=catalogo')).json();
  ok(cat.produtos.length === 23, 'site recebe os 4 produtos novos (23 no total)');

  // ---------- painel ----------
  await fetch(B + '/__reset');
  b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const q = await ctx.newPage();
  const erros = [];
  q.on('pageerror', (e) => erros.push(e.message));
  await q.goto(B + '/painel.html', { waitUntil: 'networkidle' });
  await q.fill('#senha', 'senha-teste-123'); await q.click('#entrar'); await q.waitForSelector('#app:not([hidden])');
  await q.click('#aba-produtos');
  ok(await q.isVisible('#np-abrir') && await q.isHidden('#novo-produto'), 'botão Novo produto, formulário fechado');
  await q.click('#np-abrir');
  ok(await q.isVisible('#novo-produto') && (await q.getAttribute('#np-abrir', 'aria-expanded')) === 'true', 'formulário abre');
  const opcoes = await q.$$eval('#np-categoria option', (l) => l.map((o) => o.textContent));
  ok(opcoes.join('|') === 'Prontos para consumo|Linguiças suínas|Linguiça Vulcão|Congelados|Resfriados|Nova categoria…', 'categorias: ' + opcoes.join(' | '));
  ok(await q.isHidden('#np-cat-nova-campo'), 'campo de categoria nova escondido');

  await q.selectOption('#np-categoria', 'Linguiça Vulcão');
  await q.fill('#np-nome', 'Linguiça Vulcão Gorgonzola');
  ok((await q.inputValue('#np-curto')) === 'Gorgonzola', 'nome no site sugerido: Gorgonzola');
  await q.fill('#np-detalhe', 'Mussarela, palmito e gorgonzola');
  await q.fill('#np-preco', '49,9');
  await q.click('#np-detalhe');
  ok((await q.inputValue('#np-preco')) === '49,90', 'preço formatado 49,90');
  await q.screenshot({ path: OUT + '/np-1-formulario.png', fullPage: true });
  await q.click('#np-salvar');
  await q.waitForFunction(() => /Linguiça Vulcão Gorgonzola adicionado/.test(document.getElementById('toast').textContent), null, { timeout: 6000 });
  ok(true, 'Gorgonzola adicionado');
  ok((await q.inputValue('#np-nome')) === '' && (await q.inputValue('#np-categoria')) === 'Linguiça Vulcão', 'formulário limpo, categoria mantida para o próximo');
  ok(await q.evaluate(() => document.activeElement.id) === 'np-nome', 'foco volta para o nome');
  ok(await q.isVisible('#produtos-lista .produto[data-id="vulcao-gorgonzola"].produto--novo'), 'aparece destacado na lista');

  await q.fill('#np-nome', 'Linguiça Vulcão Burrata');
  await q.fill('#np-detalhe', 'Mussarela, alho frito, tomate seco e manjericão');
  await q.fill('#np-preco', '49,90');
  await q.press('#np-preco', 'Enter');
  await q.waitForFunction(() => /Linguiça Vulcão Burrata adicionado/.test(document.getElementById('toast').textContent), null, { timeout: 6000 });
  const vulcao = await q.$$eval('#produtos-lista .produto', (l) => l.map((e) => e.getAttribute('data-id')).filter((id) => id.indexOf('vulcao-') === 0));
  ok(vulcao.join(',') === 'vulcao-3-queijos,vulcao-cheddar,vulcao-nozes,vulcao-romeu-julieta,vulcao-gorgonzola,vulcao-burrata', 'lista: 6 sabores de Vulcão na ordem');
  ok(/Burrata/.test(await q.inputValue('#np-curto')) === false, 'nome no site limpo depois de adicionar');

  // repetido, preço inválido
  await q.fill('#np-nome', 'linguiça vulcão burrata');
  await q.fill('#np-preco', '49,90');
  await q.click('#np-salvar');
  ok(/Já existe um produto com esse nome/.test(await q.textContent('#np-alerta')), 'repetido avisa antes de enviar');
  await q.fill('#np-nome', 'Linguiça Vulcão Pepperoni');
  await q.fill('#np-preco', 'abc');
  await q.click('#np-salvar');
  ok(/Confira o preço/.test(await q.textContent('#np-alerta')) && (await q.getAttribute('#np-preco-caixa', 'class')).includes('erro'), 'preço inválido avisa');

  // categoria nova e produto por quilo
  await q.selectOption('#np-categoria', '__nova');
  ok(await q.isVisible('#np-cat-nova-campo'), 'categoria nova mostra o campo');
  await q.fill('#np-cat-nova', 'Kits');
  await q.fill('#np-nome', 'Kit Churrasco');
  await q.fill('#np-preco', '99,90');
  await q.click('#np-salvar');
  await q.waitForFunction(() => /Kit Churrasco adicionado/.test(document.getElementById('toast').textContent), null, { timeout: 6000 });
  ok((await q.$$eval('#produtos-lista .cat-titulo', (l) => l.map((e) => e.textContent))).pop() === 'Kits', 'seção Kits na lista');
  await q.selectOption('#np-categoria', 'Congelados');
  await q.fill('#np-nome', 'Costela suína');
  await q.check('input[name="np-unidade"][value="kg"]', { force: true });
  ok(await q.isVisible('#np-preco-un'), 'quilo mostra /kg no preço');
  await q.fill('#np-preco', '42,50');
  await q.click('#np-salvar');
  await q.waitForFunction(() => /Costela suína adicionado/.test(document.getElementById('toast').textContent), null, { timeout: 6000 });
  ok(/\/kg/.test(await q.textContent('#produtos-lista .produto[data-id="costela-suina"]')), 'costela na lista com /kg');
  await q.screenshot({ path: OUT + '/np-2-lista.png', fullPage: true });

  // script antigo
  await q.route('**/exec', async (route) => {
    if ((route.request().postData() || '').includes('"acao":"novoProduto"')) return route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":false,"codigo":"acao","erro":"Ação desconhecida."}' });
    return route.continue();
  });
  await q.selectOption('#np-categoria', 'Linguiça Vulcão');
  await q.fill('#np-nome', 'Linguiça Vulcão Pepperoni');
  await q.fill('#np-preco', '49,90');
  await q.click('#np-salvar');
  await q.waitForFunction(() => /atualize o script/.test(document.getElementById('np-alerta').textContent), null, { timeout: 6000 });
  ok(true, 'script antigo: pede para atualizar');
  await q.unroute('**/exec');
  await q.click('#np-fechar');
  ok(await q.isHidden('#novo-produto'), 'Fechar esconde o formulário');

  // site
  const s = await ctx.newPage();
  s.on('pageerror', (e) => erros.push('site: ' + e.message));
  await s.goto(B + '/', { waitUntil: 'networkidle' });
  for (const id of ['vulcao-gorgonzola', 'vulcao-burrata']) {
    ok((await s.textContent('.item[data-id="' + id + '"] .item__foto')) === '4unidades', id + ' no site com o selo 4 unidades');
  }
  ok(/Kits/.test(await s.textContent('#cardapio')) && /Kit Churrasco/.test(await s.textContent('#cardapio')), 'site mostra a seção Kits');
  await (await s.$('.item[data-id="vulcao-burrata"]')).screenshot({ path: OUT + '/np-3-site-burrata.png' });

  ok(!erros.length, 'sem erros' + (erros.length ? ': ' + erros.join(' | ') : ''));
  await b.close();
  console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTudo certo.');
  process.exitCode = falhas ? 1 : 0;
})().catch(async (e) => { console.error(e); process.exitCode = 1; if (b) await b.close(); });
