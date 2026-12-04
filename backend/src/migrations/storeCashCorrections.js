function ensureStoreCashCorrections(db) {
  const existing = new Set(db.exec('PRAGMA table_info(store_daily_closings)')[0].values.map(column => column[1]));
  for (const [name, type] of Object.entries({differenceCents: 'INTEGER', differenceSource: 'TEXT', differenceReason: 'TEXT'})) {
    if (!existing.has(name)) db.run(`ALTER TABLE store_daily_closings ADD COLUMN ${name} ${type}`);
  }
  db.run(`CREATE TABLE IF NOT EXISTS store_closing_rectifications (
    id TEXT PRIMARY KEY, closingId TEXT NOT NULL REFERENCES store_daily_closings(id),
    actorId TEXT NOT NULL, reason TEXT NOT NULL, beforeJson TEXT NOT NULL,
    afterJson TEXT NOT NULL, createdAt TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_store_rectifications_closing ON store_closing_rectifications(closingId,createdAt);
  CREATE TABLE IF NOT EXISTS store_cash_discrepancies (
    id TEXT PRIMARY KEY, storeId TEXT NOT NULL REFERENCES stores(id),
    eventDate TEXT NOT NULL, source TEXT NOT NULL CHECK(source IN ('dinheiro','pixKais','pixStone','pixCnpj','cartaoDebito','cartaoCredito')),
    amountCents INTEGER NOT NULL CHECK(amountCents > 0), reason TEXT NOT NULL,
    actorId TEXT NOT NULL, createdAt TEXT NOT NULL, reversedAt TEXT, reversedBy TEXT, reversalReason TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_store_cash_discrepancies_store ON store_cash_discrepancies(storeId,eventDate);`);
}
module.exports = { ensureStoreCashCorrections };
