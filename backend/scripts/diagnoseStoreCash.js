// Read-only cash reconciliation against one SQLite file. Never imports database.js,
// which would run migrations and save the database during initialization.
const fs = require('node:fs');
const path = require('node:path');
const initSqlJs = require('sql.js');
const { balanceAtDateSql } = require('../src/services/storeCashBalance.service');

const date = process.argv[2];
if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '') ||
    Number.isNaN(Date.parse(`${date}T12:00:00Z`)) ||
    new Date(`${date}T12:00:00Z`).toISOString().slice(0, 10) !== date) {
  console.error('Uso: node scripts/diagnoseStoreCash.js AAAA-MM-DD');
  process.exit(1);
}

const dbDir = process.env.DB_DIR || path.resolve(__dirname, '../data');
const dbPath = path.join(dbDir, process.env.DB_FILENAME || 'mega12.db');
const previous = new Date(`${date}T12:00:00Z`);
previous.setUTCDate(previous.getUTCDate() - 1);
const previousDate = previous.toISOString().slice(0, 10);

async function main() {
  const stat = fs.statSync(dbPath);
  const SQL = await initSqlJs();
  const db = new SQL.Database(new Uint8Array(fs.readFileSync(dbPath)));
  const read = (sql, params = []) => {
    const statement = db.prepare(sql);
    try { statement.bind(params); return statement.step() ? statement.getAsObject() : {}; }
    finally { statement.free(); }
  };
  try {
    const snapshots = read(`SELECT COUNT(*) AS units, MAX(effectiveDate) AS latestDate
      FROM store_cash_references WHERE effectiveDate <= ?`, [date]);
    const status = read(`SELECT COUNT(*) AS total,
      SUM(CASE WHEN status='aprovado' THEN 1 ELSE 0 END) AS approved,
      SUM(CASE WHEN status='aguardando' THEN 1 ELSE 0 END) AS pending,
      SUM(CASE WHEN status='devolvido' THEN 1 ELSE 0 END) AS returned,
      MAX(CASE WHEN status='aprovado' THEN reviewedAt END) AS lastApprovedAt
      FROM store_daily_closings WHERE closingDate=?`, [date]);
    const approved = read(`SELECT COUNT(*) AS units, COALESCE(SUM(c.cashCents),0) AS cashCents,
      COALESCE(SUM((SELECT COALESCE(SUM(e.amountCents),0) FROM store_daily_expenses e WHERE e.closingId=c.id)),0) AS outflowCents
      FROM store_daily_closings c WHERE c.closingDate=? AND c.status='aprovado'`, [date]);
    // Dates are validated above before being interpolated as SQL literals.
    const before = read(`SELECT COALESCE(SUM(${balanceAtDateSql('s.id', `'${previousDate}'`)}),0) AS cents FROM stores s`);
    const after = read(`SELECT COALESCE(SUM(${balanceAtDateSql('s.id', `'${date}'`)}),0) AS cents FROM stores s`);
    const money = cents => `R$ ${(Number(cents || 0) / 100).toFixed(2)}`;
    console.log(JSON.stringify({
      date, database: dbPath, databaseModifiedAt: stat.mtime.toISOString(),
      lastReference: snapshots.latestDate, referenceEntriesThroughDate: snapshots.units,
      closings: { total: status.total || 0, approved: status.approved || 0,
        pending: status.pending || 0, returned: status.returned || 0, lastApprovedAt: status.lastApprovedAt || null },
      approvedUnits: approved.units || 0,
      approvedCash: money(approved.cashCents), approvedOutflows: money(approved.outflowCents),
      previousBalance: money(before.cents), dateBalance: money(after.cents),
      computedChange: money(after.cents - before.cents),
      expectedChangeFromApprovedClosings: money(approved.cashCents - approved.outflowCents),
      referenceOnDate: Boolean(read('SELECT 1 AS found FROM store_cash_references WHERE effectiveDate=? LIMIT 1', [date]).found),
    }, null, 2));
  } finally { db.close(); }
}

main().catch(error => { console.error(`Falha na consulta local: ${error.message}`); process.exitCode = 1; });
