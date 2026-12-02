const { Router } = require('express');
const { createHmac } = require('node:crypto');
const { authMiddleware } = require('../middlewares/auth.middleware');
const { queryAll, queryOne, execute, withTransaction } = require('../config/database');
require('../config/environment');

const router = Router(); router.use(authMiddleware);
const secret = process.env.FRANCHISE_SURVEY_KEY || process.env.JWT_SECRET;
const problem = (message, status = 400) => Object.assign(new Error(message), { status });
const currentPeriod = () => {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit' }).formatToParts(new Date());
  return `${parts.find(part => part.type === 'year').value}-${parts.find(part => part.type === 'month').value}`;
};
const digest = (user, survey, period) => createHmac('sha256', secret).update(`${survey}:${period}:${user.id}`).digest('hex');
const surveyName = req => {
  if (!['nes', 'nps'].includes(req.params.survey)) throw problem('Pesquisa não encontrada.', 404);
  return req.params.survey;
};
const canSee = (user, survey) => user.id === 'usr_root' || user.role === 'root' ||
  (user.role === 'diretoria' && user.permissions?.[`nav:franchise_${survey}`] !== false) ||
  (user.storeId && user.permissions?.[`nav:franchise_${survey}`] !== false);
const action = work => async (req, res) => {
  try { res.setHeader('Cache-Control', 'private, no-store'); res.json(await work(req)); }
  catch (error) {
    if (!error.status) console.error('[pesquisas da rede]', error.message);
    res.status(error.status || 500).json({ error: error.status ? error.message : 'Não foi possível processar a pesquisa.' });
  }
};
const ensure = (user, survey) => {
  if (!secret) throw problem('Configure a chave de proteção das pesquisas no servidor.', 503);
  if (!canSee(user, survey)) throw problem('Acesso à pesquisa indisponível.', 403);
};

router.get('/:survey/status', action(async req => {
  const survey = surveyName(req); ensure(req.user, survey);
  if (!req.user.storeId) throw problem('Usuário sem unidade vinculada.', 403);
  const period = currentPeriod();
  const row = await queryOne('SELECT submittedAt FROM franchise_survey_responses WHERE survey=? AND period=? AND respondentDigest=?',
    [survey, period, digest(req.user, survey, period)]);
  return { period, submittedAt: row?.submittedAt ?? null };
}));

router.post('/:survey/respond', action(req => withTransaction(async () => {
  const survey = surveyName(req); ensure(req.user, survey);
  if (!req.user.storeId) throw problem('Usuário sem unidade vinculada.', 403);
  const answer = req.body?.answer;
  if (survey === 'nes' && !['nervoso', 'triste', 'normal', 'feliz', 'encantado'].includes(answer)) throw problem('Escolha uma emoção válida.');
  if (survey === 'nps' && (!Number.isInteger(answer) || answer < 0 || answer > 10)) throw problem('Informe nota de 0 a 10.');
  const store = await queryOne('SELECT id FROM stores WHERE id=? AND active=1', [req.user.storeId]);
  if (!store) throw problem('Unidade indisponível.');
  const period = currentPeriod();
  const respondentDigest = digest(req.user, survey, period);
  if (await queryOne('SELECT submittedAt FROM franchise_survey_responses WHERE survey=? AND period=? AND respondentDigest=?', [survey, period, respondentDigest])) throw problem('Você já respondeu esta pesquisa neste mês.', 409);
  const submittedAt = new Date().toISOString();
  await execute('INSERT INTO franchise_survey_responses(survey,period,storeId,respondentDigest,answer,submittedAt) VALUES(?,?,?,?,?,?)',
    [survey, period, store.id, respondentDigest, String(answer), submittedAt]);
  return { period, submittedAt };
})));

router.get('/:survey/dashboard', action(async req => {
  const survey = surveyName(req); ensure(req.user, survey);
  const period = req.query.period ?? currentPeriod();
  if (typeof period !== 'string' || !/^20\d{2}-(0[1-9]|1[0-2])$/.test(period)) throw problem('Período inválido.');
  const manager = req.user.id === 'usr_root' || req.user.role === 'root' || req.user.role === 'diretoria';
  const rows = await queryAll(`SELECT storeId,answer FROM franchise_survey_responses WHERE survey=? AND period=?${manager ? '' : ' AND storeId=?'}`,
    manager ? [survey, period] : [survey, period, req.user.storeId]);
  const stores = await queryAll(`SELECT id,name FROM stores ${manager ? '' : 'WHERE id=?'} ORDER BY name`, manager ? [] : [req.user.storeId]);
  const aggregate = answers => {
    if (answers.length < 5) return { sampleSize: null, suppressed: true };
    if (survey === 'nes') return { sampleSize: answers.length, suppressed: false,
      counts: Object.fromEntries(['nervoso', 'triste', 'normal', 'feliz', 'encantado'].map(emotion => [emotion, answers.filter(item => item === emotion).length])) };
    const scores = answers.map(Number);
    const detractors = scores.filter(score => score <= 6).length;
    const promoters = scores.filter(score => score >= 9).length;
    return { sampleSize: scores.length, suppressed: false, detractors,
      passives: scores.filter(score => score >= 7 && score <= 8).length, promoters,
      nps: Math.round((promoters - detractors) / scores.length * 100) };
  };
  const hasSmallStore = stores.some(store => {
    const total = rows.filter(row => row.storeId === store.id).length;
    return total > 0 && total < 5;
  });
  return { period, overall: hasSmallStore ? { sampleSize: null, suppressed: true } : aggregate(rows.map(row => row.answer)), stores: stores.map(store => ({
    storeId: store.id, storeName: store.name, ...aggregate(rows.filter(row => row.storeId === store.id).map(row => row.answer)),
  })) };
}));

module.exports = router;
