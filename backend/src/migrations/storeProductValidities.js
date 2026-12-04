function ensureStoreProductValidities(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS store_product_validities (
      id TEXT PRIMARY KEY,
      orderId TEXT NOT NULL,
      orderNumber TEXT,
      supplierName TEXT,
      itemId TEXT,
      productId TEXT NOT NULL,
      productName TEXT NOT NULL,
      productCode TEXT,
      productImage TEXT,
      categoria TEXT,
      expirationDate TEXT NOT NULL,
      batchNumber TEXT,
      separationDate TEXT NOT NULL,
      separatedBy TEXT,
      storeId TEXT NOT NULL,
      storeName TEXT,
      cidade TEXT,
      quantityAllocated INTEGER NOT NULL,
      alert15dStatus TEXT DEFAULT 'pendente',
      alert15dSnoozedUntil TEXT,
      alert15dConfirmedAt TEXT,
      alert15dConfirmedBy TEXT,
      stockRemaining INTEGER,
      dueDayAcknowledged INTEGER DEFAULT 0,
      dueDayAcknowledgedAt TEXT,
      createdAt TEXT DEFAULT (datetime('now')),
      updatedAt TEXT DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_validity_store ON store_product_validities(storeId, expirationDate);
    CREATE INDEX IF NOT EXISTS idx_validity_alert ON store_product_validities(alert15dStatus);
  `);
}

module.exports = { ensureStoreProductValidities };
