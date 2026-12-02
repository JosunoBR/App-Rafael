# Investigação do saldo do caixa após as aprovações de 01/12/2026

## Evidência confirmada

- O cálculo em `backend/src/services/storeCashBalance.service.js` soma a referência por unidade e os fechamentos **aprovados** até a data consultada; subtrai todos os movimentos de saída do fechamento.
- `GET /api/store-closings/cash-balances?month=2026-12` calcula o saldo até 31/12; `month=2026-11` calcula somente até 30/11. A página Caixa preserva o mês escolhido em `sessionStorage` sob `mega12_stores_cash_month`.
- Num teste SQLite isolado, uma referência de R$ 300.000 em 30/11, entrada em dinheiro de R$ 10.000 e saídas de R$ 2.000 em 01/12 produziram R$ 300.000 antes e **R$ 308.000 após a aprovação**.
- O banco desta pasta é uma cópia antiga: referência em 26/11, sem fechamentos de 01/12. Seu saldo de R$ 271.087,55 em 01/12 **não descreve a Hostinger**.
- O deploy previsto pelo repositório usa `/var/www/app-rafael` e `pm2 reload mega12-sistema`. Não foi possível consultar o VPS nem confirmar se o processo está com esse commit, arquivo de banco ou quantidade de instâncias.

## Consulta somente de leitura no terminal da Hostinger

Esta consulta não executa migrações nem escreve no banco; evita mostrar nomes de lojas e pessoas. Executar no terminal da VPS e compartilhar a saída, sem senhas ou tokens:

```bash
cd /var/www/app-rafael/backend
git -C .. rev-parse --short HEAD
pm2 list
node - <<'NODE'
const fs = require('fs');
const path = require('path');
const init = require('sql.js');
(async () => {
  const file = path.join(process.env.DB_DIR || 'data', process.env.DB_FILENAME || 'mega12.db');
  const info = fs.statSync(file);
  const SQL = await init();
  const db = new SQL.Database(new Uint8Array(fs.readFileSync(file)));
  const get = (sql, args = []) => db.exec(sql, args)[0]?.values || [];
  console.log('Banco:', path.resolve(file), 'modificado:', info.mtime.toISOString());
  console.log('Fechamentos 01/12 [status, quantidade, dinheiro em centavos]:', get(
    'SELECT status,COUNT(*),COALESCE(SUM(cashCents),0) FROM store_daily_closings WHERE closingDate=? GROUP BY status',
    ['2026-12-01']));
  console.log('Saídas dos aprovados 01/12 [centavos]:', get(
    "SELECT COALESCE(SUM(e.amountCents),0) FROM store_daily_expenses e JOIN store_daily_closings c ON c.id=e.closingId WHERE c.closingDate=? AND c.status='aprovado'",
    ['2026-12-01']));
  console.log('Últimas referências [data, lojas, centavos]:', get(
    'SELECT effectiveDate,COUNT(*),SUM(amountCents) FROM store_cash_references GROUP BY effectiveDate ORDER BY effectiveDate DESC LIMIT 3'));
  db.close();
})().catch(error => { console.error('Consulta falhou:', error.message); process.exitCode = 1; });
NODE
```

Se a contagem de **aprovados em 01/12** for zero, a aprovação não foi persistida nesse arquivo, ou o processo usa outro banco. Se houver aprovações mas a tela mostrar **11/2026**, o saldo de dezembro não entra no período selecionado. Se houver aprovações e a tela mostrar **12/2026**, comparar o valor retornado pela API com a soma do banco e checar se o PM2 usa mais de um processo ou um arquivo diferente. O saldo de referência deve ser avaliado por loja e data antes de corrigir qualquer valor de produção.
