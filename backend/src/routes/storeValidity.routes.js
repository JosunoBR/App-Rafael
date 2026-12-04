const express = require('express');
const router = express.Router();

// Rota para cadastrar nova validade de produto (chamada ao finalizar conferencia na doca)
// Somente perfis com permissão de comprador/gestão podem cadastrar
router.post('/', (req, res) => {
  const { orderId, orderNumber, supplierName, itemId, productId, productName, productCode, productImage, categoria, expirationDate, batchNumber, separationDate, separatedBy, storeId, storeName, cidade, quantityAllocated } = req.body || {};

  if (!orderId || !productId || !expirationDate || !storeId) {
    return res.status(400).json({ error: 'Campos obrigatórios: orderId, productId, expirationDate, storeId' });
  }

  const db = req.app.get('db');
  const id = `${orderId}-${productId}-${storeId}-${Date.now()}`;

  const sql = `
    INSERT INTO store_product_validities (
      id, orderId, orderNumber, supplierName, itemId, productId, productName, productCode, productImage, categoria,
      expirationDate, batchNumber, separationDate, separatedBy, storeId, storeName, cidade, quantityAllocated,
      alert15dStatus, stockRemaining, dueDayAcknowledged, createdAt, updatedAt
    ) VALUES (
      ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pendente', NULL, datetime('now'), datetime('now')
    )
  `;

  const params = [
    id, orderId, orderNumber || null, supplierName || null, itemId || null, productId, productName || null, productCode || null, categoria || null,
    expirationDate, batchNumber || null, separationDate || null, separatedBy || null,
    storeId, storeName || null, cidade || null, quantityAllocated !== undefined ? quantityAllocated : 0,
  ];

  try {
    db.run(sql, params, function(err) {
      if (err) {
        console.error('Erro ao inserir validade:', err);
        return res.status(500).json({ error: 'Erro ao cadastrar validade', details: err.message });
      }
      return res.json({
        success: true,
        validityId: id,
        message: 'Validade cadastrada com sucesso',
      });
    });
  } catch (e) {
    console.error('Excecao ao inserir validade:', e);
    return res.status(500).json({ error: 'Excecao interna', details: e.message });
  }
});

module.exports = router;
