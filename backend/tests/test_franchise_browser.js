// Real Chrome smoke test for the franchise UI. Uses only temporary data and localhost.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { spawn } = require('node:child_process');
const bcrypt = require('bcryptjs');

const root = path.resolve(__dirname, '..', '..');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'mega12-ui-'));
const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const password = `UiTest-${require('node:crypto').randomBytes(20).toString('hex')}`;
const secret = require('node:crypto').randomBytes(32).toString('hex');
let server, chrome, socket;

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function freePort() {
  const listener = net.createServer();
  await new Promise(resolve => listener.listen(0, '127.0.0.1', resolve));
  const port = listener.address().port;
  await new Promise(resolve => listener.close(resolve));
  return port;
}
async function until(fn, label, timeout = 25000) {
  const start = Date.now();
  let last;
  while (Date.now() - start < timeout) {
    try { const result = await fn(); if (result) return result; } catch (error) { last = error; }
    await sleep(180);
  }
  throw new Error(`Tempo esgotado: ${label}${last ? ` (${last.message})` : ''}`);
}
async function seed() {
  process.env.DB_DIR = temp;
  process.env.DB_FILENAME = 'ui-test.db';
  process.env.JWT_SECRET = secret;
  const db = require('../src/config/database');
  await db.getDatabase();
  const now = new Date().toISOString();
  for (const id of ['ui_test_a', 'ui_test_b']) {
    await db.execute('INSERT INTO stores(id,name,cluster,defaultWeight,active) VALUES(?,?,?,?,?)', [id, `Loja ${id}`, 'A', 1, 1]);
  }
  const hash = await bcrypt.hash(password, 10);
  for (const [id, role, storeId] of [['ui_manager', 'diretoria', null], ['ui_store_a', 'unidade', 'ui_test_a'], ['ui_store_b', 'unidade', 'ui_test_b']]) {
    await db.execute('INSERT INTO users(id,nome,email,senha,role,ativo,storeId,permissions,createdAt,updatedAt) VALUES(?,?,?,?,?,?,?,?,?,?)',
      [id, id, `${id}@example.test`, hash, role, 1, storeId, '{}', now, now]);
  }
  await db.execute('INSERT INTO store_cash_references(storeId,effectiveDate,amountCents,source,recordedAt) VALUES(?,?,?,?,?)',
    ['ui_test_a', '2026-11-30', 30000000, 'Teste local', now]);
  await db.execute(`INSERT INTO store_daily_closings(id,storeId,closingDate,status,salesCents,cashCents,createdAt,updatedAt)
    VALUES(?,?,?,?,?,?,?,?)`, ['ui_cash_dec_01', 'ui_test_a', '2026-12-01', 'aguardando', 1000000, 1000000, now, now]);
  await db.execute('INSERT INTO store_daily_expenses(id,closingId,description,amountCents,movementType) VALUES(?,?,?,?,?)',
    ['ui_cash_expense', 'ui_cash_dec_01', 'Despesa fictícia', 200000, 'despesa']);
  db.flushDatabaseToDisk();
}

async function connectChrome(port) {
  const page = await until(async () => {
    if (chrome.exitCode !== null) throw new Error(`Chrome encerrou com código ${chrome.exitCode}`);
    const response = await fetch(`http://127.0.0.1:${port}/json`, { signal: AbortSignal.timeout(700) });
    return (await response.json()).find(target => target.type === 'page');
  }, 'Chrome DevTools');
  socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.addEventListener('open', resolve, { once: true }); socket.addEventListener('error', reject, { once: true }); });
  let sequence = 0;
  const pending = new Map();
  socket.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    if (!message.id) return;
    const task = pending.get(message.id);
    if (!task) return;
    pending.delete(message.id);
    message.error ? task.reject(new Error(message.error.message)) : task.resolve(message.result);
  });
  const call = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence;
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
  await call('Page.enable');
  await call('Runtime.enable');
  return {
    call,
    async eval(expression) {
      const result = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true });
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
      return result.result.value;
    },
  };
}

async function main() {
  assert.ok(fs.existsSync(chromePath), 'Chrome não encontrado para teste visual.');
  assert.ok(fs.existsSync(path.join(root, 'web', 'dist', 'index.html')), 'Execute npm --prefix web run build antes deste teste.');
  await seed();
  console.log('Dados fictícios preparados em banco temporário.');
  const appPort = await freePort();
  const devtoolsPort = await freePort();
  server = spawn(process.execPath, ['server.js'], {
    cwd: path.join(root, 'backend'), windowsHide: true, stdio: 'ignore',
    env: { ...process.env, DB_DIR: temp, DB_FILENAME: 'ui-test.db', PORT: String(appPort), JWT_SECRET: secret },
  });
  await until(async () => (await fetch(`http://127.0.0.1:${appPort}/api/health`, { signal: AbortSignal.timeout(700) })).ok, 'API local');
  console.log('API de teste iniciou.');
  chrome = spawn(chromePath, [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--no-default-browser-check',
    `--remote-debugging-port=${devtoolsPort}`, `--user-data-dir=${path.join(temp, 'chrome')}`,
    '--window-size=1365,900', 'about:blank',
  ], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
  chrome.stderr.on('data', chunk => { chrome.lastError = String(chunk).slice(-500); });
  chrome.on('error', error => { chrome.lastError = error.message; });
  chrome.on('exit', code => { if (code !== 0 && code !== null) console.error('Chrome:', code, chrome.lastError || 'sem detalhes'); });
  const browser = await connectChrome(devtoolsPort);
  console.log('Chrome DevTools conectado.');
  const base = `http://127.0.0.1:${appPort}`;
  const navigate = async route => {
    await browser.call('Page.navigate', { url: `${base}${route}` });
    await until(() => browser.eval('document.readyState === "complete"'), `carregar ${route}`);
  };
  const has = text => browser.eval(`document.body.innerText.includes(${JSON.stringify(text)})`);
  const h1 = () => browser.eval('Array.from(document.querySelectorAll("h1")).map(node => node.textContent.trim()).join(" | ")');
  const fill = (selector, value) => browser.eval(`(() => {
    const input = document.querySelector(${JSON.stringify(selector)});
    if (!input) throw new Error('Campo ausente: ' + ${JSON.stringify(selector)});
    const descriptor = Object.getOwnPropertyDescriptor(input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, 'value');
    descriptor.set.call(input, ${JSON.stringify(value)});
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return input.value;
  })()`);
  const choose = (selector, label) => browser.eval(`(() => {
    const select = document.querySelector(${JSON.stringify(selector)});
    if (!select) throw new Error('Seleção ausente: ' + ${JSON.stringify(selector)});
    const option = Array.from(select.options).find(item => item.textContent.trim().includes(${JSON.stringify(label)}));
    if (!option) throw new Error('Opção ausente: ' + ${JSON.stringify(label)});
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(select, option.value);
    select.dispatchEvent(new Event('change', { bubbles: true }));
    return option.value;
  })()`);
  const clickText = (selector, label) => browser.eval(`(() => {
    const element = Array.from(document.querySelectorAll(${JSON.stringify(selector)})).find(node => node.textContent.trim().includes(${JSON.stringify(label)}));
    if (!element) throw new Error('Ação ausente: ' + ${JSON.stringify(label)});
    element.click(); return true;
  })()`);
  const login = async account => {
    await navigate('/login');
    await until(() => browser.eval('Boolean(document.querySelector("input[type=password]"))'), 'formulário de login');
    await fill('input[type=text]', `${account}@example.test`);
    await fill('input[type=password]', password);
    await clickText('button', 'Entrar no Sistema');
    await until(() => browser.eval(`(() => { try { return JSON.parse(localStorage.getItem('mega12_user')).id === ${JSON.stringify(account)}; } catch { return false; } })()`), `login ${account}`);
  };
  const logout = async () => {
    await browser.eval('localStorage.removeItem("mega12_user")');
    await navigate('/login');
  };

  await navigate('/login');
  await login('ui_manager');
  await navigate('/unidades/caixa');
  await until(() => has('Controle de Caixa das Unidades'), 'painel de caixa');
  await until(() => has('300.000,00'), 'saldo anterior à aprovação');
  assert.equal(await browser.eval('Boolean(document.querySelector("button[title*=mês], input[type=month], input[type=date]"))'), false, 'O painel de caixa não deve ter seletor de período');
  const review = await browser.eval(`(async () => {
    const token = JSON.parse(localStorage.getItem('mega12_user')).token;
    const response = await fetch('/api/store-closings/ui_cash_dec_01/review', {
      method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision: 'aprovado', note: '' }),
    });
    return response.status;
  })()`);
  assert.equal(review, 200, 'Aprovação de fechamento fictício no ambiente local');
  await browser.eval('window.dispatchEvent(new Event("focus"))');
  await until(() => has('308.000,00'), 'saldo acumulado após aprovação');
  await navigate('/unidades/caixa');
  await until(() => has('308.000,00'), 'saldo acumulado após recarga');
  console.log('Caixa: sem seletor de período; aprovação de dezembro refletida na tela e após recarga');
  const modules = ['units','documents','purchases','announcements','checklists','agenda','university','implementation','analytics','journey','nes','nps','lgpd'];
  for (const module of modules) {
    await navigate(`/franquias/${module}`);
    const title = await until(async () => {
      const value = await h1();
      return value && !value.includes('Rede Mega 12') ? value : null;
    }, `abrir ${module}`);
    await sleep(300);
    const alert = await browser.eval('Array.from(document.querySelectorAll("[role=alert]")).map(node => node.textContent.trim()).join(" | ")');
    assert.equal(alert, '', `Falha na tela ${module}: ${alert}`);
    console.log(`Diretoria / ${module}: ${title}`);
  }

  await navigate('/franquias/units');
  await until(() => has('Nova unidade'), 'formulário de unidades');
  await fill('form input[pattern]', 'ui_created');
  await fill('form input[maxlength="160"]', 'Loja criada no navegador');
  await clickText('form button[type=submit], form button:not([type])', 'Criar unidade');
  await until(() => has('Unidade salva.'), 'gravar unidade');
  await navigate('/franquias/units');
  await until(() => has('Loja criada no navegador'), 'persistência de unidade após recarga');
  console.log('Unidade: salva e recuperada após recarregar');

  await navigate('/franquias/announcements');
  await until(() => has('Novo comunicado'), 'gestão de comunicados');
  await clickText('button', 'Novo comunicado');
  await until(() => browser.eval(`Boolean(document.querySelector(${JSON.stringify('input[placeholder="Assunto do aviso"]')}))`), 'formulário de comunicado');
  await fill('input[placeholder="Assunto do aviso"]', 'Aviso do teste visual');
  await fill('textarea[placeholder="Escreva o comunicado para as unidades"]', 'Mensagem fictícia para a loja A.');
  await clickText('form label', 'Unidades selecionadas');
  await until(() => browser.eval('Array.from(document.querySelectorAll("form label")).some(label => label.textContent.includes("Loja ui_test_a"))'), 'lista de destinatários');
  await clickText('form label', 'Loja ui_test_a');
  await clickText('form button', 'Publicar comunicado');
  await until(() => has('Comunicado publicado e gravado'), 'publicação de comunicado');
  await navigate('/franquias/announcements');
  await until(() => has('Aviso do teste visual'), 'comunicado após recarga');
  console.log('Comunicado: publicação e persistência OK');

  await logout();
  await login('ui_store_a');
  await navigate('/loja');
  await until(() => has('Fechamento diário'), 'portal da loja');
  assert.equal(await browser.eval('Boolean(document.querySelector("form#store-closing-form"))'), true, 'Formulário de fechamento deve aparecer na página');
  assert.equal(await has('Enviar para conferência'), true, 'Ação de envio deve permanecer disponível');
  assert.equal(await has('Total do fechamento'), true, 'Resumo do fechamento deve aparecer na página');
  console.log('Portal da loja: formulário existente integrado à página e calendário acessível');
  for (const module of modules.filter(name => name !== 'documents')) {
    await navigate(`/franquias/${module}`);
    await until(async () => (await h1()).split(' | ').length >= 3, `abrir ${module} na loja`);
    await sleep(300);
    const alert = await browser.eval('Array.from(document.querySelectorAll("[role=alert]")).map(node => node.textContent.trim()).join(" | ")');
    assert.equal(alert, '', `Falha na loja / ${module}: ${alert}`);
  }
  console.log('Loja A: 12 módulos permitidos abertos sem erros');
  await navigate('/franquias/units');
  await until(async () => (await h1()).includes('Unidades'), 'unidades da loja');
  assert.equal(await has('Loja criada no navegador'), false, 'Loja não pode ver outra unidade');
  assert.equal(await has('Nova unidade'), false, 'Loja não pode editar cadastro');
  console.log('Unidade: isolamento e ausência de ações de gestão OK');

  await navigate('/franquias/documents');
  await sleep(500);
  assert.equal((await h1()).includes('Pessoas e Docs'), false, 'Documentos devem requerer permissão específica da loja');
  console.log('Documentos: permissão específica exigida');

  await navigate('/franquias/announcements');
  await until(() => has('Aviso do teste visual'), 'entrega à loja A');
  await clickText('article button', 'Confirmar leitura');
  await until(() => has('Lido em'), 'confirmação de leitura');
  await navigate('/franquias/announcements');
  await until(() => has('Lido em'), 'leitura preservada após recarga');
  console.log('Loja A: recebido e leitura persistida');

  await logout();
  await login('ui_store_b');
  await navigate('/franquias/announcements');
  await until(() => has('Nenhum comunicado para sua unidade.'), 'caixa vazia da loja B');
  assert.equal(await has('Aviso do teste visual'), false, 'Loja B não pode receber mensagem direcionada à loja A');
  console.log('Loja B: comunicado de outra loja oculto');

  await browser.call('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await logout();
  await login('ui_manager');
  const overflow = [];
  for (const module of modules) {
    await navigate(`/franquias/${module}`);
    await until(() => browser.eval('Boolean(document.querySelector("section[aria-labelledby] h1"))'), `tela móvel ${module}`);
    const width = await browser.eval('({ viewport: window.innerWidth, document: document.documentElement.scrollWidth })');
    if (width.document > width.viewport + 2) overflow.push(`${module}: ${width.document}/${width.viewport}`);
  }
  assert.deepEqual(overflow, [], `Páginas com rolagem horizontal no celular: ${overflow.join(', ')}`);
  console.log('Diretoria: 13 páginas sem rolagem horizontal em 390 px');

  await browser.call('Emulation.clearDeviceMetricsOverride');
  await navigate('/franquias/purchases');
  await until(() => has('Cadastrar material'), 'cadastro de materiais');
  await fill('form input[maxlength="60"]', 'VISUAL-001');
  await fill('form input[maxlength="160"]', 'Sacola de teste');
  await fill('form input[maxlength="100"]', 'Expediente');
  await fill('form input[type="number"]', '12.50');
  await clickText('form button', 'Cadastrar');
  await until(() => has('Operação salva.'), 'cadastro de produto');
  await navigate('/franquias/purchases');
  await until(() => has('Sacola de teste'), 'produto após recarga');
  console.log('Compras: produto cadastrado e recuperado');

  await navigate('/franquias/checklists');
  await until(() => has('Novo modelo'), 'cadastro de checklist');
  await fill('form input[maxlength="160"]', 'Vistoria visual');
  await fill('form input[maxlength="100"]', 'Operação');
  await fill('form input[aria-label="Pergunta 1"]', 'Loja está organizada?');
  await clickText('form button', 'Salvar modelo');
  await until(() => has('Alteração salva no banco'), 'salvar modelo');
  await navigate('/franquias/checklists');
  await until(() => browser.eval('Array.from(document.querySelectorAll("form select option")).some(option => option.textContent.includes("Vistoria visual"))'), 'modelo após recarga');
  await choose('form:nth-of-type(2) label:nth-of-type(1) select', 'Vistoria visual');
  await choose('form:nth-of-type(2) label:nth-of-type(2) select', 'Loja ui_test_a');
  await fill('form input[type=date]', new Date(Date.now() + 86400000).toISOString().slice(0, 10));
  await clickText('form button', 'Agendar');
  await until(() => has('Vistoria visual · Loja ui_test_a'), 'agendar vistoria');
  await navigate('/franquias/checklists');
  await until(() => has('Vistoria visual · Loja ui_test_a'), 'vistoria após recarga');
  console.log('Checklists: modelo e agendamento persistidos');

  await logout();
  await login('ui_store_a');
  await navigate('/franquias/purchases');
  await until(() => has('Sacola de teste'), 'produto visível para loja');
  await fill('article input[type=number]', '2');
  await clickText('button', 'Enviar pedido');
  await until(() => has('Operação salva.'), 'enviar pedido');
  await navigate('/franquias/purchases');
  await until(() => has('Sacola de teste'), 'pedido após recarga');
  assert.equal(await browser.eval('Array.from(document.querySelectorAll("article")).some(item => item.textContent.includes("Sacola de teste") && item.textContent.includes("Solicitado"))'), true, 'Pedido não persistiu');
  console.log('Loja A: pedido criado e persistido');

  await navigate('/franquias/checklists');
  await until(() => has('Iniciar vistoria'), 'vistoria atribuída à loja');
  await clickText('article button', 'Iniciar vistoria');
  await until(() => has('Enviar para validação'), 'vistoria iniciada');
  await choose('article select[aria-label="Resposta 1"]', 'Sim');
  await clickText('article button', 'Enviar para validação');
  await until(() => has('Em validação'), 'vistoria enviada');
  await navigate('/franquias/checklists');
  await until(() => has('Em validação'), 'vistoria enviada após recarga');
  console.log('Loja A: vistoria respondida e enviada para validação');

  await logout();
  await login('ui_manager');
  await navigate('/franquias/purchases');
  await until(() => has('Aprovar'), 'pedido recebido na matriz');
  await clickText('article button', 'Aprovar');
  await until(() => has('Marcar separado'), 'pedido aprovado');
  await clickText('article button', 'Marcar separado');
  await until(() => has('Separado'), 'pedido separado');
  await navigate('/franquias/checklists');
  await until(() => has('Validar vistoria'), 'vistoria para validação');
  await clickText('article button', 'Validar vistoria');
  await until(() => has('Concluído'), 'vistoria validada');
  console.log('Matriz: pedido aprovado e separado; vistoria validada');

  await logout();
  await login('ui_store_a');
  await navigate('/franquias/purchases');
  await until(() => has('Confirmar recebimento'), 'pedido separado na loja');
  await clickText('article button', 'Confirmar recebimento');
  await until(() => has('Recebido'), 'recebimento confirmado');
  await navigate('/franquias/purchases');
  await until(() => has('Recebido'), 'recebimento após recarga');
  console.log('Loja A: recebimento persistido');

  await logout();
  await login('ui_manager');
  await navigate('/franquias/journey');
  await until(() => has('Nova jornada'), 'cadastro de jornada');
  await fill('form input[maxlength="160"]', 'Jornada fictícia');
  await until(() => browser.eval('Array.from(document.querySelectorAll("form select option")).some(option => option.textContent.includes("Loja ui_test_a"))'), 'unidades para jornada');
  await choose('form select', 'Loja ui_test_a');
  await fill('form input[aria-label="Atividade 1"]', 'Conferir vitrine');
  await clickText('form button', 'Criar jornada');
  await until(() => has('Jornada atualizada.'), 'salvar jornada');
  await navigate('/franquias/journey');
  await until(() => has('Jornada fictícia · Loja ui_test_a'), 'jornada após recarga');
  console.log('Jornada: criada e recuperada');

  await navigate('/franquias/lgpd');
  await until(() => has('Publicar versão do termo'), 'cadastro de termo');
  await fill('form input[pattern]', 'consentimento-teste');
  await fill('form input[maxlength="160"]', 'Termo fictício de teste');
  await choose('form select', 'Consentimento específico');
  await fill('form input[maxlength="1000"]', 'Somente validação local com contas fictícias.');
  await fill('form textarea', 'Texto fictício sem efeito jurídico, criado apenas para teste local.');
  await until(() => browser.eval('Array.from(document.querySelectorAll("form fieldset label")).some(label => label.textContent.includes("Loja ui_test_a"))'), 'unidades para termo');
  await clickText('form fieldset label', 'Loja ui_test_a');
  await clickText('form button', 'Publicar termo');
  await until(() => has('Registro salvo.'), 'publicar termo');
  await navigate('/franquias/lgpd');
  await until(() => has('Termo fictício de teste'), 'termo após recarga');
  console.log('Termos: consentimento fictício publicado e persistido');

  await logout();
  await login('ui_store_a');
  await navigate('/franquias/nes');
  await until(() => has('Sua resposta neste mês'), 'questionário NES');
  await clickText('form label', 'feliz');
  await clickText('form button', 'Enviar resposta');
  await until(() => has('Sua resposta deste mês foi registrada'), 'NES respondido');
  await navigate('/franquias/nes');
  await until(() => has('Sua resposta deste mês foi registrada'), 'NES após recarga');
  assert.equal(await has('Indicadores disponíveis a partir de cinco'), true, 'Grupo pequeno não foi suprimido no NES');
  console.log('NES: resposta única, persistência e amostra suprimida');

  await navigate('/franquias/nps');
  await until(() => has('Sua resposta neste mês'), 'questionário NPS');
  await choose('form select', '9');
  await clickText('form button', 'Enviar resposta');
  await until(() => has('Sua resposta deste mês foi registrada'), 'NPS respondido');
  await navigate('/franquias/nps');
  await until(() => has('Sua resposta deste mês foi registrada'), 'NPS após recarga');
  assert.equal(await has('Indicadores disponíveis a partir de cinco'), true, 'Grupo pequeno não foi suprimido no NPS');
  console.log('NPS: nota persistida e amostra suprimida');

  await navigate('/franquias/journey');
  await until(() => has('Concluir atividade'), 'jornada atribuída à loja');
  await fill('article textarea', 'Atividade fictícia concluída no teste local.');
  await clickText('article button', 'Concluir atividade');
  await until(() => has('Concluída'), 'atividade concluída');
  await navigate('/franquias/journey');
  await until(() => has('Atividade fictícia concluída'), 'atividade após recarga');
  console.log('Jornada: atividade concluída pela loja');

  await navigate('/franquias/lgpd');
  await until(() => has('Termo fictício de teste'), 'termo destinado à loja');
  await clickText('article label', 'Li a finalidade');
  await clickText('article button', 'Consentir');
  await until(() => has('Revogar consentimento'), 'consentimento registrado');
  await navigate('/franquias/lgpd');
  await until(() => has('Revogar consentimento'), 'consentimento após recarga');
  await clickText('article button', 'Revogar consentimento');
  await until(() => has('Consentir'), 'consentimento revogado');
  console.log('Termos: consentimento e revogação persistidos');

  await logout();
  await login('ui_manager');
  await navigate('/franquias/journey');
  await until(() => has('Encerrar jornada'), 'jornada pronta para encerramento');
  await clickText('article button', 'Encerrar jornada');
  await until(() => has('Concluída'), 'jornada encerrada');
  await navigate('/franquias/lgpd');
  await until(() => has('Consultar trilha de eventos'), 'auditoria do termo');
  await clickText('article button', 'Consultar trilha de eventos');
  await until(() => has('revoked'), 'auditoria de revogação');
  console.log('Matriz: jornada encerrada e auditoria de revogação consultada');
  await browser.eval(`(() => {
    const user = JSON.parse(localStorage.getItem('mega12_user'));
    localStorage.setItem('mega12_user', JSON.stringify({ ...user, token: 'invalid-token' }));
  })()`);
  await navigate('/unidades/caixa');
  await until(() => browser.eval('Boolean(document.querySelector("input[type=password]"))'), 'redirecionar ao login após 401');
  assert.equal(await has('Token de autenticação inválido ou expirado'), true, 'A tela de login deve explicar a sessão inválida');
  assert.equal(await browser.eval('localStorage.getItem("mega12_user")'), null, 'Token inválido deve ser removido');
  console.log('Sessão inválida: 401 abre o login com mensagem e remove o token');
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  try { socket?.close(); chrome?.kill(); server?.kill(); } catch {}
  await sleep(1200);
  const resolved = path.resolve(temp);
  const safe = resolved.startsWith(fs.realpathSync(os.tmpdir()) + path.sep) && path.basename(resolved).startsWith('mega12-ui-');
  if (safe) fs.rmSync(resolved, { recursive: true, force: true, maxRetries: 5, retryDelay: 250 });
});
