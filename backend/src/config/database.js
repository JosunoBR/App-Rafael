const initSqlJs = require('sql.js');
const fs = require('fs');
const path = require('path');
const { AsyncLocalStorage } = require('async_hooks');
const config = require('./environment');

const dbDir = process.env.DB_DIR || path.resolve(__dirname, '../../data');
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}

const dbPath = path.join(dbDir, config.DB_FILENAME);

// Reset completo do banco de dados via variável de ambiente RESET_DATABASE=true
// Quando ativa, o arquivo do banco é excluído antes da inicialização, forçando
// a criação de um novo banco vazio com as tabelas padrão e seeds iniciais.
if (process.env.RESET_DATABASE === 'true') {
  try {
    if (fs.existsSync(dbPath)) {
      fs.unlinkSync(dbPath);
      console.log(`🗑️  RESET_DATABASE=true: banco de dados "${dbPath}" foi excluído. Um novo banco será criado do zero.`);
    } else {
      console.log('🗑️  RESET_DATABASE=true: nenhum banco de dados existente foi encontrado. Um novo banco será criado do zero.');
    }
  } catch (resetErr) {
    console.error('Erro ao tentar resetar o banco de dados:', resetErr.message);
  }
}

let dbInstance = null;

async function getDatabase() {
  if (dbInstance) return dbInstance;

  const SQL = await initSqlJs();

  if (fs.existsSync(dbPath)) {
    // 🛡️ Criar backup preventivo automático antes de carregar
    try {
      const backupDir = path.join(dbDir, 'backups');
      if (!fs.existsSync(backupDir)) {
        fs.mkdirSync(backupDir, { recursive: true });
      }
      const dateStr = new Date().toISOString().replace(/[:.]/g, '-');
      const backupFile = path.join(backupDir, `mega12_${dateStr}.db`);
      fs.copyFileSync(dbPath, backupFile);
      console.log(`🛡️ Backup preventivo criado com sucesso: ${path.basename(backupFile)}`);

      // Manter até 20 backups históricos rotativos
      const existingBackups = fs.readdirSync(backupDir)
        .filter(f => f.startsWith('mega12_') && f.endsWith('.db'))
        .sort();
      while (existingBackups.length > 20) {
        const oldest = existingBackups.shift();
        fs.unlinkSync(path.join(backupDir, oldest));
      }
    } catch (bakErr) {
      console.warn('Aviso na criação de backup preventivo:', bakErr.message);
    }

    const fileBuffer = fs.readFileSync(dbPath);
    dbInstance = new SQL.Database(fileBuffer);
  } else {
    dbInstance = new SQL.Database();
  }

  // Ativar verificação e integridade de chaves estrangeiras no SQLite
  try {
    dbInstance.run("PRAGMA foreign_keys = ON;");
  } catch (e) {
    console.warn('Aviso ao ativar PRAGMA foreign_keys:', e.message);
  }

  // Criar tabelas se não existirem
  dbInstance.run(`
    CREATE TABLE IF NOT EXISTS fiscal_config (
      id TEXT PRIMARY KEY,
      icmsAliquota REAL NOT NULL DEFAULT 0.11,
      ipiAliquota REAL NOT NULL DEFAULT 0.00,
      pisCofinsAliquota REAL NOT NULL DEFAULT 0.03,
      custosFixos REAL NOT NULL DEFAULT 0.26,
      creditoEntradaICMS REAL NOT NULL DEFAULT 0.195,
      updatedAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS stores (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      shortName TEXT,
      cluster TEXT NOT NULL,
      defaultWeight REAL NOT NULL,
      active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS franchise_announcements (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 160),
      body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 10000),
      audience TEXT NOT NULL CHECK(audience IN ('all','selected')),
      status TEXT NOT NULL DEFAULT 'published' CHECK(status IN ('published','archived')),
      authorId TEXT NOT NULL,
      authorName TEXT NOT NULL,
      createdAt TEXT NOT NULL,
      archivedAt TEXT,
      archivedBy TEXT
    );
    CREATE TABLE IF NOT EXISTS franchise_announcement_targets (
      announcementId TEXT NOT NULL REFERENCES franchise_announcements(id) ON DELETE CASCADE,
      storeId TEXT NOT NULL REFERENCES stores(id) ON DELETE RESTRICT,
      PRIMARY KEY (announcementId, storeId)
    );
    CREATE INDEX IF NOT EXISTS idx_franchise_announcements_created ON franchise_announcements(createdAt DESC);
    CREATE INDEX IF NOT EXISTS idx_franchise_announcements_status ON franchise_announcements(status,createdAt DESC);
    CREATE INDEX IF NOT EXISTS idx_franchise_announcement_targets_store ON franchise_announcement_targets(storeId,announcementId);
    CREATE TABLE IF NOT EXISTS franchise_announcement_reads (
      announcementId TEXT NOT NULL REFERENCES franchise_announcements(id) ON DELETE CASCADE,
      userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      storeId TEXT NOT NULL REFERENCES stores(id) ON DELETE RESTRICT,
      readAt TEXT NOT NULL,
      PRIMARY KEY (announcementId,userId)
    );
    CREATE INDEX IF NOT EXISTS idx_franchise_announcement_reads_store ON franchise_announcement_reads(storeId,announcementId);
    CREATE TABLE IF NOT EXISTS franchise_checklist_templates (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      questionsJson TEXT NOT NULL,
      createdBy TEXT NOT NULL,
      createdAt TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS franchise_checklist_runs (
      id TEXT PRIMARY KEY,
      templateId TEXT NOT NULL REFERENCES franchise_checklist_templates(id),
      storeId TEXT NOT NULL REFERENCES stores(id),
      scheduledAt TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('scheduled','in_progress','validation','completed')),
      answersJson TEXT,
      assignedBy TEXT NOT NULL,
      submittedBy TEXT,
      submittedAt TEXT,
      validatedBy TEXT,
      validatedAt TEXT,
      createdAt TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_franchise_checklist_runs_store ON franchise_checklist_runs(storeId,scheduledAt);
    CREATE TABLE IF NOT EXISTS franchise_supply_products (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      unit TEXT NOT NULL,
      priceCents INTEGER NOT NULL CHECK(priceCents >= 0),
      active INTEGER NOT NULL DEFAULT 1,
      createdAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS franchise_supply_orders (
      id TEXT PRIMARY KEY,
      storeId TEXT NOT NULL REFERENCES stores(id),
      itemsJson TEXT NOT NULL,
      totalCents INTEGER NOT NULL CHECK(totalCents >= 0),
      status TEXT NOT NULL CHECK(status IN ('requested','approved','fulfilled','received','rejected')),
      requestedBy TEXT NOT NULL,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL,
      reviewedBy TEXT,
      receivedBy TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_franchise_supply_orders_store ON franchise_supply_orders(storeId,createdAt);
    CREATE TABLE IF NOT EXISTS franchise_agenda_events (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      storeId TEXT REFERENCES stores(id),
      startsAt TEXT NOT NULL,
      endsAt TEXT NOT NULL,
      participants TEXT NOT NULL DEFAULT '',
      agenda TEXT NOT NULL DEFAULT '',
      minutes TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL CHECK(status IN ('scheduled','completed','cancelled')),
      createdBy TEXT NOT NULL,
      updatedBy TEXT NOT NULL,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_franchise_agenda_events_store ON franchise_agenda_events(storeId,startsAt);
    CREATE TABLE IF NOT EXISTS franchise_projects (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      storeId TEXT NOT NULL REFERENCES stores(id),
      description TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL CHECK(status IN ('active','completed')),
      createdBy TEXT NOT NULL,
      createdAt TEXT NOT NULL,
      completedAt TEXT
    );
    CREATE TABLE IF NOT EXISTS franchise_project_tasks (
      id TEXT PRIMARY KEY,
      projectId TEXT NOT NULL REFERENCES franchise_projects(id),
      title TEXT NOT NULL,
      dueDate TEXT,
      status TEXT NOT NULL CHECK(status IN ('open','submitted','approved')),
      assignedTo TEXT,
      completionNote TEXT NOT NULL DEFAULT '',
      submittedBy TEXT,
      submittedAt TEXT,
      approvedBy TEXT,
      approvedAt TEXT,
      createdAt TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_franchise_project_tasks_project ON franchise_project_tasks(projectId,status);
    CREATE TABLE IF NOT EXISTS franchise_evidence (
      id TEXT PRIMARY KEY,
      parentType TEXT NOT NULL CHECK(parentType IN ('checklist','project_task')),
      parentId TEXT NOT NULL,
      storeId TEXT NOT NULL REFERENCES stores(id),
      name TEXT NOT NULL,
      mimeType TEXT NOT NULL,
      sizeBytes INTEGER NOT NULL,
      iv TEXT NOT NULL,
      authTag TEXT NOT NULL,
      uploadedBy TEXT NOT NULL,
      uploadedAt TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_franchise_evidence_parent ON franchise_evidence(parentType,parentId);
    CREATE TABLE IF NOT EXISTS franchise_courses (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      availableAt TEXT NOT NULL,
      durationMinutes INTEGER NOT NULL DEFAULT 0,
      storeIdsJson TEXT NOT NULL,
      lessonsJson TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      createdBy TEXT NOT NULL,
      createdAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS franchise_lesson_progress (
      courseId TEXT NOT NULL REFERENCES franchise_courses(id),
      lessonId TEXT NOT NULL,
      userId TEXT NOT NULL REFERENCES users(id),
      storeId TEXT NOT NULL REFERENCES stores(id),
      completedAt TEXT NOT NULL,
      PRIMARY KEY (courseId,lessonId,userId)
    );
    CREATE INDEX IF NOT EXISTS idx_franchise_lesson_progress_store ON franchise_lesson_progress(storeId,courseId);
    CREATE TABLE IF NOT EXISTS franchise_survey_responses (
      survey TEXT NOT NULL CHECK(survey IN ('nes','nps')),
      period TEXT NOT NULL,
      storeId TEXT NOT NULL REFERENCES stores(id),
      respondentDigest TEXT NOT NULL,
      answer TEXT NOT NULL,
      submittedAt TEXT NOT NULL,
      PRIMARY KEY (survey,period,respondentDigest)
    );
    CREATE INDEX IF NOT EXISTS idx_franchise_survey_period ON franchise_survey_responses(survey,period,storeId);
    CREATE TABLE IF NOT EXISTS franchise_journeys (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      storeId TEXT NOT NULL REFERENCES stores(id),
      responsibleId TEXT,
      tagsJson TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL CHECK(status IN ('active','completed')),
      createdBy TEXT NOT NULL,
      createdAt TEXT NOT NULL,
      completedAt TEXT
    );
    CREATE TABLE IF NOT EXISTS franchise_journey_activities (
      id TEXT PRIMARY KEY,
      journeyId TEXT NOT NULL REFERENCES franchise_journeys(id),
      title TEXT NOT NULL,
      dueDate TEXT,
      status TEXT NOT NULL CHECK(status IN ('open','done')),
      note TEXT NOT NULL DEFAULT '',
      completedBy TEXT,
      completedAt TEXT,
      createdAt TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_franchise_journey_activities ON franchise_journey_activities(journeyId,status);
    CREATE TABLE IF NOT EXISTS franchise_journey_audit (
      id TEXT PRIMARY KEY,
      journeyId TEXT NOT NULL REFERENCES franchise_journeys(id),
      activityId TEXT,
      action TEXT NOT NULL CHECK(action IN ('created','activity_done','completed')),
      actorId TEXT NOT NULL,
      occurredAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS franchise_terms (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL,
      version INTEGER NOT NULL CHECK(version > 0),
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      purpose TEXT NOT NULL DEFAULT '',
      kind TEXT NOT NULL CHECK(kind IN ('acknowledgment','consent')),
      storeIdsJson TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('active','superseded')),
      createdBy TEXT NOT NULL,
      createdAt TEXT NOT NULL,
      UNIQUE(code,version)
    );
    CREATE TABLE IF NOT EXISTS franchise_term_receipts (
      termId TEXT NOT NULL REFERENCES franchise_terms(id),
      userId TEXT NOT NULL REFERENCES users(id),
      storeId TEXT REFERENCES stores(id),
      acceptedAt TEXT NOT NULL,
      revokedAt TEXT,
      PRIMARY KEY(termId,userId)
    );
    CREATE TABLE IF NOT EXISTS franchise_term_audit (
      id TEXT PRIMARY KEY,
      termId TEXT NOT NULL REFERENCES franchise_terms(id),
      actorId TEXT NOT NULL,
      action TEXT NOT NULL CHECK(action IN ('published','acknowledged','consented','revoked')),
      occurredAt TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_franchise_term_audit_term ON franchise_term_audit(termId,occurredAt);
    CREATE TABLE IF NOT EXISTS franchise_document_files (
      id TEXT PRIMARY KEY,
      storeId TEXT NOT NULL REFERENCES stores(id),
      personId TEXT REFERENCES users(id),
      encryptedName TEXT NOT NULL,
      nameIv TEXT NOT NULL,
      nameTag TEXT NOT NULL,
      fileIv TEXT NOT NULL,
      fileTag TEXT NOT NULL,
      mimeType TEXT NOT NULL,
      sizeBytes INTEGER NOT NULL,
      uploadedBy TEXT NOT NULL,
      uploadedAt TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_franchise_document_files_store ON franchise_document_files(storeId,personId,uploadedAt);
    CREATE TABLE IF NOT EXISTS franchise_announcement_audit (
      id TEXT PRIMARY KEY,
      announcementId TEXT NOT NULL REFERENCES franchise_announcements(id),
      action TEXT NOT NULL CHECK(action IN ('published','archived')),
      actorId TEXT NOT NULL,
      occurredAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS franchise_audit_log (
      id TEXT PRIMARY KEY,
      module TEXT NOT NULL,
      action TEXT NOT NULL,
      resourceId TEXT,
      resourceType TEXT,
      actorId TEXT NOT NULL,
      actorRole TEXT NOT NULL,
      occurredAt TEXT NOT NULL,
      detailsJson TEXT DEFAULT '{}',
      ipAddress TEXT
    );

    CREATE TABLE IF NOT EXISTS store_daily_memos (
      id TEXT PRIMARY KEY,
      storeId TEXT NOT NULL REFERENCES stores(id) ON DELETE RESTRICT,
      memoDate TEXT NOT NULL,
      content TEXT NOT NULL CHECK(length(content) <= 10000),
      version INTEGER NOT NULL CHECK(version > 0),
      authorId TEXT NOT NULL,
      authorName TEXT NOT NULL,
      createdAt TEXT NOT NULL,
      UNIQUE(storeId,memoDate,version)
    );
    CREATE INDEX IF NOT EXISTS idx_store_daily_memos_date ON store_daily_memos(memoDate,storeId);
    CREATE TABLE IF NOT EXISTS store_memo_attachments (
      id TEXT PRIMARY KEY,
      storeId TEXT NOT NULL REFERENCES stores(id) ON DELETE RESTRICT,
      memoDate TEXT NOT NULL,
      memoVersion INTEGER NOT NULL,
      originalName TEXT NOT NULL,
      storageName TEXT NOT NULL UNIQUE,
      sizeBytes INTEGER NOT NULL CHECK(sizeBytes > 0),
      uploadedBy TEXT NOT NULL,
      uploadedAt TEXT NOT NULL,
      FOREIGN KEY (storeId,memoDate,memoVersion) REFERENCES store_daily_memos(storeId,memoDate,version)
    );
    CREATE INDEX IF NOT EXISTS idx_store_memo_attachments_date ON store_memo_attachments(storeId,memoDate);

    CREATE TABLE IF NOT EXISTS files (
      id TEXT PRIMARY KEY,
      storageName TEXT NOT NULL UNIQUE,
      originalName TEXT NOT NULL,
      mimeType TEXT NOT NULL,
      sizeBytes INTEGER NOT NULL CHECK(sizeBytes > 0),
      module TEXT NOT NULL,
      resourceId TEXT NOT NULL,
      uploadedBy TEXT NOT NULL,
      uploadedAt TEXT NOT NULL,
      downloadCount INTEGER NOT NULL DEFAULT 0,
      lastDownloadedAt TEXT,
      checksum TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS store_holidays (
      id TEXT PRIMARY KEY,
      storeId TEXT REFERENCES stores(id) ON DELETE RESTRICT,
      holidayDate TEXT NOT NULL,
      name TEXT NOT NULL,
      action TEXT NOT NULL CHECK(action IN ('fechar','reabrir')),
      targetId TEXT REFERENCES store_holidays(id),
      status TEXT NOT NULL CHECK(status IN ('pendente','aprovado','recusado','cancelado')),
      reason TEXT NOT NULL DEFAULT '',
      requestedBy TEXT NOT NULL,
      createdAt TEXT NOT NULL,
      reviewedBy TEXT,
      reviewedAt TEXT,
      reviewNote TEXT
    );
    CREATE UNIQUE INDEX IF NOT EXISTS holiday_pending_date ON store_holidays(COALESCE(storeId,''),holidayDate) WHERE status='pendente';
    CREATE UNIQUE INDEX IF NOT EXISTS holiday_approved_date ON store_holidays(COALESCE(storeId,''),holidayDate) WHERE status='aprovado' AND action='fechar';
    CREATE TABLE IF NOT EXISTS store_holiday_audit (
      id TEXT PRIMARY KEY,
      holidayId TEXT NOT NULL REFERENCES store_holidays(id),
      action TEXT NOT NULL,
      actorId TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      createdAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS store_daily_closings (
      id TEXT PRIMARY KEY,
      storeId TEXT NOT NULL REFERENCES stores(id),
      closingDate TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'aguardando' CHECK(status IN ('aguardando','aprovado','devolvido')),
      salesCents INTEGER NOT NULL CHECK(salesCents >= 0),
      salesCount INTEGER CHECK(salesCount >= 0),
      cashCents INTEGER NOT NULL DEFAULT 0,
      pixKaisCents INTEGER NOT NULL DEFAULT 0,
      pixStoneCents INTEGER NOT NULL DEFAULT 0,
      pixCnpjCents INTEGER NOT NULL DEFAULT 0,
      debitCents INTEGER NOT NULL DEFAULT 0,
      creditCents INTEGER NOT NULL DEFAULT 0,
      memo TEXT NOT NULL DEFAULT '',
      submittedBy TEXT,
      reviewedBy TEXT,
      reviewNote TEXT,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL,
      reviewedAt TEXT,
      UNIQUE(storeId, closingDate)
    );
    CREATE INDEX IF NOT EXISTS idx_store_closings_month ON store_daily_closings(storeId, closingDate, status);
    CREATE TABLE IF NOT EXISTS store_daily_expenses (
      id TEXT PRIMARY KEY,
      closingId TEXT NOT NULL REFERENCES store_daily_closings(id),
      description TEXT NOT NULL,
      amountCents INTEGER NOT NULL CHECK(amountCents > 0),
      financialEntryId TEXT UNIQUE
    );

    CREATE TABLE IF NOT EXISTS suppliers (
      id TEXT PRIMARY KEY,
      razaoSocial TEXT NOT NULL,
      nomeFantasia TEXT,
      cnpj TEXT,
      vendedorPadrao TEXT,
      contatoVendedor TEXT,
      condicaoPagamentoPadrao TEXT,
      aliquotaStPadrao REAL DEFAULT 0,
      aliquotaIpiPadrao REAL DEFAULT 0,
      descontoOffPadrao REAL DEFAULT 0,
      telefoneEmpresa TEXT,
      endereco TEXT,
      email TEXT,
      observacoesDescarga TEXT,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS central_stock (
      id TEXT PRIMARY KEY,
      productId TEXT,
      codigoInterno TEXT,
      codigoFornecedor TEXT,
      codigoBarras TEXT,
      codigo TEXT,
      descricao TEXT NOT NULL,
      categoria TEXT,
      fotoUrl TEXT,
      saldoUnidades INTEGER NOT NULL DEFAULT 0,
      precoUnitario REAL NOT NULL DEFAULT 0,
      pdvSugerido REAL NOT NULL DEFAULT 12.0,
      localizacaoGalpao TEXT,
      fornecedorOrigem TEXT,
      dataUltimaEntrada TEXT,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS purchase_orders (
      id TEXT PRIMARY KEY,
      numeroPedido TEXT NOT NULL UNIQUE,
      fornecedor TEXT NOT NULL,
      supplierId TEXT,
      aliquotaSt REAL DEFAULT 0,
      vendedor TEXT,
      contatoVendedor TEXT,
      condicaoPagamento TEXT,
      dataPedido TEXT,
      dataEmissao TEXT,
      dataEntregaPrevista TEXT,
      percentualDescontoOff REAL DEFAULT 0,
      percentualNota REAL DEFAULT 100,
      observacoes TEXT,
      status TEXT DEFAULT 'Em Cotação',
      separationStatus TEXT DEFAULT 'Pendente',
      totalLiquido REAL DEFAULT 0,
      totalPecas INTEGER DEFAULT 0,
      installmentsJson TEXT,
      fiscalConfigJson TEXT,
      aliquotaIpi REAL DEFAULT 0,
      aliquotaFrete REAL DEFAULT 0,
      aliquotaIcmsEntrada REAL DEFAULT 12,
      aliquotaCustoFixo REAL DEFAULT 26,
      aliquotaIcmsSaida REAL DEFAULT 19.5,
      aliquotaPisCofinsIr REAL DEFAULT 6,
      itemsJson TEXT NOT NULL DEFAULT '[]',
      separationDistributionJson TEXT,
      paymentConfigJson TEXT,
      valorNotaFiscalEntregue REAL DEFAULT 0,
      ajusteFiscalDiferenca REAL DEFAULT 0,
      ajusteFiscalData TEXT,
      ajusteFiscalUsuario TEXT,
      inspectionJson TEXT,
      removedItemsJson TEXT DEFAULT '[]',
      lastModifiedById TEXT,
      lastModifiedByName TEXT,
      lastModifiedByRole TEXT,
      lastModifiedAt TEXT,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS order_items (
      id TEXT PRIMARY KEY,
      orderId TEXT NOT NULL,
      codigoInterno TEXT,
      codigoFornecedor TEXT,
      codigoBarras TEXT,
      codigo TEXT,
      descricao TEXT NOT NULL,
      fotoUrl TEXT,
      qtdNoPacote REAL DEFAULT 1,
      qtdPacotes REAL DEFAULT 0,
      qtdTotalUnidades INTEGER NOT NULL DEFAULT 0,
      precoUnitario REAL NOT NULL DEFAULT 0,
      valorTotalBruto REAL NOT NULL DEFAULT 0,
      percentualDesconto REAL DEFAULT 0,
      valorDescontoItem REAL DEFAULT 0,
      valorTotalLiquido REAL DEFAULT 0,
      pdvAlvo REAL NOT NULL DEFAULT 12.0,
      custoLoja REAL DEFAULT 0,
      custoFornecedor REAL DEFAULT 0,
      despesasPdvUnit REAL DEFAULT 0,
      creditoIcmsUnit REAL DEFAULT 0,
      custoRealEfetivo REAL DEFAULT 0,
      margemRealUnit REAL DEFAULT 0,
      margemPercentual REAL DEFAULT 0,
      qtdReservaEstoque INTEGER DEFAULT 0,
      separacaoManual INTEGER DEFAULT 0,
      separacaoLojasJson TEXT,
      ruptura INTEGER DEFAULT 0,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL,
      FOREIGN KEY (orderId) REFERENCES purchase_orders(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS order_installments (
      id TEXT PRIMARY KEY,
      orderId TEXT NOT NULL,
      numeroParcela INTEGER NOT NULL,
      totalParcelas INTEGER NOT NULL,
      dataVencimento TEXT NOT NULL,
      valor REAL NOT NULL DEFAULT 0,
      valorOriginal REAL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'A Vencer',
      dataPagamento TEXT,
      observacao TEXT,
      documentoRef TEXT,
      metodoPagamento TEXT DEFAULT 'Boleto',
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL,
      FOREIGN KEY (orderId) REFERENCES purchase_orders(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS order_avarias (
      id TEXT PRIMARY KEY,
      orderId TEXT NOT NULL,
      itemId TEXT NOT NULL,
      codigoProduto TEXT,
      descricaoProduto TEXT,
      storeId TEXT NOT NULL,
      nomeLoja TEXT,
      quantidade INTEGER NOT NULL DEFAULT 0,
      unidadeMedida TEXT DEFAULT 'UN',
      custoUnitario REAL DEFAULT 0,
      valorPrejuizoTotal REAL DEFAULT 0,
      motivo TEXT NOT NULL,
      conferente TEXT,
      dataRegistro TEXT NOT NULL,
      createdAt TEXT NOT NULL,
      FOREIGN KEY (orderId) REFERENCES purchase_orders(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS separation_audit_logs (
      id TEXT PRIMARY KEY,
      orderId TEXT NOT NULL,
      numeroPedido TEXT NOT NULL,
      conferenteNome TEXT NOT NULL,
      conferenteId TEXT,
      statusAnterior TEXT,
      novoStatus TEXT NOT NULL,
      totalItensConferidos INTEGER DEFAULT 0,
      totalDivergencias INTEGER DEFAULT 0,
      observacoes TEXT,
      fotosJson TEXT,
      romaneioDataJson TEXT,
      timestamp TEXT NOT NULL,
      createdAt TEXT NOT NULL,
      FOREIGN KEY (orderId) REFERENCES purchase_orders(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS order_distribution_logs (
      id TEXT PRIMARY KEY,
      orderId TEXT NOT NULL,
      numeroPedido TEXT NOT NULL,
      fornecedor TEXT,
      usuarioId TEXT,
      usuarioNome TEXT NOT NULL,
      usuarioRole TEXT NOT NULL,
      acao TEXT NOT NULL,
      lojasAfetadasJson TEXT,
      totalPecasDistribuidas INTEGER DEFAULT 0,
      detalhesJson TEXT,
      observacoes TEXT,
      timestamp TEXT NOT NULL,
      createdAt TEXT NOT NULL,
      FOREIGN KEY (orderId) REFERENCES purchase_orders(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS financial_audit_logs (
      id TEXT PRIMARY KEY,
      entryId TEXT,
      orderId TEXT,
      numeroPedido TEXT,
      descricao TEXT,
      usuarioId TEXT,
      usuarioNome TEXT NOT NULL,
      usuarioRole TEXT NOT NULL,
      acao TEXT NOT NULL,
      campoAlterado TEXT,
      valorAnterior TEXT,
      valorNovo TEXT,
      snapshotJson TEXT,
      observacao TEXT,
      timestamp TEXT NOT NULL,
      createdAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS idempotency_records (
      idempotencyKey TEXT PRIMARY KEY,
      requestFingerprint TEXT NOT NULL,
      responseStatus INTEGER NOT NULL,
      responseJson TEXT NOT NULL,
      createdAt TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_idempotency_created
      ON idempotency_records(createdAt);

    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      codigo TEXT NOT NULL UNIQUE,
      descricao TEXT NOT NULL,
      categoria TEXT NOT NULL,
      subcategoria TEXT,
      fornecedorPadraoId TEXT,
      fornecedorPadraoNome TEXT,
      precoUnitarioPadrao REAL NOT NULL,
      pdvSugerido REAL NOT NULL DEFAULT 12.0,
      qtdPorPacote INTEGER NOT NULL DEFAULT 1,
      fotoUrl TEXT,
      ncm TEXT,
      eanBarcode TEXT,
      ativo INTEGER NOT NULL DEFAULT 1,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      nome TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      senha TEXT NOT NULL,
      role TEXT NOT NULL,
      cargo TEXT,
      telefone TEXT,
      ativo INTEGER NOT NULL DEFAULT 1,
      storeId TEXT REFERENCES stores(id),
      permissions TEXT DEFAULT '{}',
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS separation_presets (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT,
      storeWeightsJson TEXT NOT NULL,
      reserveStockPercent REAL NOT NULL DEFAULT 10,
      isDefault INTEGER NOT NULL DEFAULT 0,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS fiscal_presets (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT,
      ipiAliquota REAL NOT NULL DEFAULT 0.00,
      aliquotaSt REAL NOT NULL DEFAULT 0.00,
      freteAliquota REAL NOT NULL DEFAULT 0.00,
      creditoEntradaICMS REAL NOT NULL DEFAULT 0.12,
      custosFixos REAL NOT NULL DEFAULT 0.26,
      icmsAliquota REAL NOT NULL DEFAULT 0.19,
      pisCofinsAliquota REAL NOT NULL DEFAULT 0.06,
      isDefault INTEGER NOT NULL DEFAULT 0,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payment_conditions (
      id TEXT PRIMARY KEY,
      descricao TEXT NOT NULL,
      qtdParcelas INTEGER NOT NULL DEFAULT 1,
      parcelasDiasJson TEXT NOT NULL DEFAULT '[]',
      especie TEXT DEFAULT 'Boleto',
      banco TEXT DEFAULT '',
      ativo INTEGER NOT NULL DEFAULT 1,
      padrao INTEGER NOT NULL DEFAULT 0,
      observacao TEXT DEFAULT '',
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS financial_entries (
      id TEXT PRIMARY KEY,
      tipo TEXT NOT NULL DEFAULT 'despesa', -- 'despesa' | 'pedido_parcela'
      orderId TEXT,
      installmentId TEXT,
      descricao TEXT NOT NULL,
      categoria TEXT NOT NULL DEFAULT 'OPERACIONAL', -- 'FIXO', 'PRODUTOS', 'RH', 'OPERACIONAL', 'IMPOSTOS', 'INVESTIMENTOS', 'OUTROS'
      fornecedor TEXT,
      storeId TEXT,
      lojaNome TEXT,
      empresa TEXT DEFAULT 'ALS', -- 'ALS', 'CONECTA', 'MEGA 12 MATRIZ'
      formaPagamento TEXT NOT NULL DEFAULT 'BOLETO', -- 'BOLETO', 'DINHEIRO', 'PIX', 'DEPOSITO', 'CARTAO', 'CHEQUE'
      bancoConta TEXT DEFAULT '',
      documentoRef TEXT DEFAULT '',
      parcelaNumero INTEGER DEFAULT 1,
      parcelaTotal INTEGER DEFAULT 1,
      parcelaDesc TEXT DEFAULT 'Única',
      dataVencimento TEXT NOT NULL, -- YYYY-MM-DD
      valor REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'A Vencer', -- 'A Vencer', 'Vence Hoje', 'Em Atraso', 'Pago', 'Cancelado'
      dataPagamento TEXT, -- YYYY-MM-DD
      valorPago REAL DEFAULT 0,
      observacao TEXT DEFAULT '',
      recorrente INTEGER DEFAULT 0,
      recorrenciaId TEXT,
      statusPrevisao TEXT NOT NULL DEFAULT 'CONFIRMADO', -- 'PREVISTO' | 'CONFIRMADO'
      comprovanteNome TEXT,
      comprovanteTipo TEXT,
      comprovanteTamanho INTEGER,
      comprovanteArquivo TEXT,
      comprovanteUrl TEXT,
      comprovantesJson TEXT,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL,
      FOREIGN KEY (orderId) REFERENCES purchase_orders(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_fin_vencimento ON financial_entries(dataVencimento);
    CREATE INDEX IF NOT EXISTS idx_fin_status ON financial_entries(status);
    CREATE INDEX IF NOT EXISTS idx_fin_categoria ON financial_entries(categoria);
    CREATE INDEX IF NOT EXISTS idx_fin_loja ON financial_entries(lojaNome);
    CREATE INDEX IF NOT EXISTS idx_fin_order ON financial_entries(orderId);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_fin_unique_order_inst 
      ON financial_entries(orderId, installmentId) 
      WHERE orderId IS NOT NULL AND installmentId IS NOT NULL AND installmentId != '';
    CREATE UNIQUE INDEX IF NOT EXISTS idx_fin_unique_order_parc 
      ON financial_entries(orderId, parcelaNumero) 
      WHERE orderId IS NOT NULL AND parcelaNumero IS NOT NULL;

    CREATE TABLE IF NOT EXISTS order_deletion_logs (
      id TEXT PRIMARY KEY,
      orderId TEXT NOT NULL,
      numeroPedido TEXT NOT NULL,
      tipoPedido TEXT NOT NULL, -- 'transferencia_cd' | 'compra_fornecedor'
      fornecedor TEXT,
      solicitadoPorNome TEXT NOT NULL,
      solicitadoPorEmail TEXT NOT NULL,
      autorizadoPorNome TEXT NOT NULL,
      autorizadoPorEmail TEXT NOT NULL,
      motivo TEXT NOT NULL,
      totalPecasEstornadas INTEGER DEFAULT 0,
      totalValor REAL DEFAULT 0,
      snapshotJson TEXT NOT NULL,
      dataExclusao TEXT NOT NULL,
      createdAt TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_del_order ON order_deletion_logs(numeroPedido);
    CREATE INDEX IF NOT EXISTS idx_del_data ON order_deletion_logs(dataExclusao);
  `);

  // Migrações automáticas de colunas
  try {
    const tableInfo = dbInstance.exec("PRAGMA table_info(purchase_orders)");
    if (tableInfo[0]) {
      const colNames = tableInfo[0].values.map(v => v[1]);
      const requiredCols = {
        dataPedido: "TEXT",
        dataEmissao: "TEXT",
        dataEntregaPrevista: "TEXT",
        totalBruto: "REAL DEFAULT 0",
        totalIpi: "REAL DEFAULT 0",
        totalDesconto: "REAL DEFAULT 0",
        totalLiquido: "REAL DEFAULT 0",
        totalGeral: "REAL DEFAULT 0",
        totalVolumes: "INTEGER DEFAULT 0",
        totalPecas: "INTEGER DEFAULT 0",
        separationStatus: "TEXT DEFAULT 'Pendente'",
        observacoes: "TEXT",
        fiscalConfigJson: "TEXT",
        aliquotaIpi: "REAL DEFAULT 0",
        aliquotaFrete: "REAL DEFAULT 0",
        aliquotaIcmsEntrada: "REAL DEFAULT 12",
        aliquotaCustoFixo: "REAL DEFAULT 26",
        aliquotaIcmsSaida: "REAL DEFAULT 19.5",
        aliquotaPisCofinsIr: "REAL DEFAULT 6",
        itemsJson: "TEXT NOT NULL DEFAULT '[]'",
        separationDistributionJson: "TEXT",
        installmentsJson: "TEXT",
        percentualNota: "REAL DEFAULT 100",
        percentualDescontoOff: "REAL DEFAULT 0",
        aliquotaSt: "REAL DEFAULT 0",
        supplierId: "TEXT",
        vendedor: "TEXT",
        contatoVendedor: "TEXT",
        condicaoPagamento: "TEXT",
        formaPagamento: "TEXT",
        previsaoPagamento: "TEXT",
        paymentConfigJson: "TEXT",
        tipoFrete: "TEXT DEFAULT 'CIF'",
        valorFrete: "REAL DEFAULT 0",
        descontoComercialTotal: "REAL DEFAULT 0",
        descontoComercialTipo: "TEXT DEFAULT '%'",
        inspectionJson: "TEXT",
        removedItemsJson: "TEXT DEFAULT '[]'",
        isDraft: "INTEGER DEFAULT 0",
        recebidoMatriz: "INTEGER DEFAULT 0",
        dataRecebimentoMatriz: "TEXT",
        recebidoPor: "TEXT",
        numeroNotaFiscal: "TEXT",
        boletosLiberados: "INTEGER DEFAULT 0",
        boletosLiberadosPor: "TEXT",
        boletosLiberadosEm: "TEXT",
        distribuicaoConcluida: "INTEGER DEFAULT 0",
        distribuidoPor: "TEXT",
        dataDistribuicao: "TEXT",
        observacaoDistribuicao: "TEXT",
        separacaoConcluida: "INTEGER DEFAULT 0",
        separadoPor: "TEXT",
        dataSeparacao: "TEXT",
        observacaoSeparacao: "TEXT",
        finalizadoPor: "TEXT",
        dataFinalizacao: "TEXT",
        aprovadoPor: "TEXT",
        dataAprovacao: "TEXT",
        valorNotaFiscalEntregue: "REAL DEFAULT 0",
        ajusteFiscalDiferenca: "REAL DEFAULT 0",
        ajusteFiscalData: "TEXT",
        ajusteFiscalUsuario: "TEXT",
        version: "INTEGER DEFAULT 1",
        lastModifiedById: "TEXT",
        lastModifiedByName: "TEXT",
        lastModifiedByRole: "TEXT",
        lastModifiedAt: "TEXT"
      };

      Object.entries(requiredCols).forEach(([col, def]) => {
        if (!colNames.includes(col)) {
          try { dbInstance.run(`ALTER TABLE purchase_orders ADD COLUMN ${col} ${def}`); } catch (e) {}
        }
      });

      // 🔄 Migração de compatibilidade da esteira (5 etapas): converte 'Em Distribuição' para 'Em Separação' ou 'Aprovado'
      try {
        dbInstance.run(`
          UPDATE purchase_orders 
          SET status = CASE 
            WHEN distribuicaoConcluida = 1 THEN 'Em Separação' 
            ELSE 'Aprovado' 
          END 
          WHERE status = 'Em Distribuição';
        `);
        if (typeof dbInstance.getRowsModified === 'function' && dbInstance.getRowsModified() > 0) {
          scheduleDatabaseSave(0);
        }
      } catch (sepMigErr) {
        console.warn('Aviso ao migrar status Em Distribuição para 5 etapas:', sepMigErr.message);
      }

      // 🛡️ Integridade de Dados: Garante unicidade estrita e case-insensitive do número do pedido
      try {
        dbInstance.run(`CREATE UNIQUE INDEX IF NOT EXISTS idx_purchase_orders_numero_nocase ON purchase_orders(numeroPedido COLLATE NOCASE);`);
      } catch (idxErr) {
        console.warn('Aviso ao criar indice unico de numeroPedido:', idxErr.message);
      }
    }

    const prodTableInfo = dbInstance.exec("PRAGMA table_info(products)");
    if (prodTableInfo[0]) {
      const colNames = prodTableInfo[0].values.map(v => v[1]);
      const requiredProdCols = {
        codigoInterno: "TEXT",
        codigoFornecedor: "TEXT",
        codigoBarras: "TEXT",
        subcategoria: "TEXT",
        supplierId: "TEXT",
        nomeFornecedor: "TEXT",
        fotoUrl: "TEXT",
        qtdPorPacote: "REAL DEFAULT 1"
      };

      Object.entries(requiredProdCols).forEach(([col, def]) => {
        if (!colNames.includes(col)) {
          try { dbInstance.run(`ALTER TABLE products ADD COLUMN ${col} ${def}`); } catch (e) {}
        }
      });
    }

    const supTableInfo = dbInstance.exec("PRAGMA table_info(suppliers)");
    if (supTableInfo[0]) {
      const colNames = supTableInfo[0].values.map(v => v[1]);
      const requiredSupCols = {
        pedidoPadraoJson: "TEXT",
        percentualNotaPadrao: "REAL DEFAULT 100",
        observacoes: "TEXT",
        telefoneEmpresa: "TEXT",
        endereco: "TEXT",
        email: "TEXT"
      };

      Object.entries(requiredSupCols).forEach(([col, def]) => {
        if (!colNames.includes(col)) {
          try { dbInstance.run(`ALTER TABLE suppliers ADD COLUMN ${col} ${def}`); } catch (e) {}
        }
      });
    }

    const orderItemsTableInfo = dbInstance.exec("PRAGMA table_info(order_items)");
    if (orderItemsTableInfo[0]) {
      const colNames = orderItemsTableInfo[0].values.map(v => v[1]);
      const requiredItemCols = {
        codigoInterno: "TEXT",
        codigoFornecedor: "TEXT",
        percentualDesconto: "REAL DEFAULT 0",
        valorDescontoItem: "REAL DEFAULT 0",
        valorTotalLiquido: "REAL DEFAULT 0",
        qtdNoPacote: "REAL DEFAULT 1",
        qtdPorPacote: "REAL DEFAULT 1",
        qtdPacotes: "REAL DEFAULT 0",
        codigoBarras: "TEXT",
        custoLoja: "REAL DEFAULT 0",
        custoFornecedor: "REAL DEFAULT 0",
        separacaoLojasJson: "TEXT",
        separacaoManual: "INTEGER DEFAULT 0",
        qtdReservaEstoque: "INTEGER DEFAULT 0",
        ruptura: "INTEGER DEFAULT 0",
        createdAt: "TEXT",
        updatedAt: "TEXT"
      };

      Object.entries(requiredItemCols).forEach(([col, def]) => {
        if (!colNames.includes(col)) {
          try { dbInstance.run(`ALTER TABLE order_items ADD COLUMN ${col} ${def}`); } catch (e) {}
        }
      });
    }

    const orderInstTableInfo = dbInstance.exec("PRAGMA table_info(order_installments)");
    if (orderInstTableInfo[0]) {
      const colNames = orderInstTableInfo[0].values.map(v => v[1]);
      const requiredInstCols = {
        isBoletoFrete: "INTEGER DEFAULT 0",
        tipoTitulo: "TEXT DEFAULT 'mercadoria'",
        metodoPagamento: "TEXT DEFAULT 'Boleto'",
        createdAt: "TEXT",
        updatedAt: "TEXT"
      };

      Object.entries(requiredInstCols).forEach(([col, def]) => {
        if (!colNames.includes(col)) {
          try { dbInstance.run(`ALTER TABLE order_installments ADD COLUMN ${col} ${def}`); } catch (e) {}
        }
      });
    }

    try {
      const finTableInfo = dbInstance.exec("PRAGMA table_info(financial_entries)");
      if (finTableInfo[0]) {
        const colNames = finTableInfo[0].values.map(v => v[1]);
        if (!colNames.includes('comprovantesJson')) {
          try { dbInstance.run("ALTER TABLE financial_entries ADD COLUMN comprovantesJson TEXT"); } catch (e) {}
        }
      }
    } catch (finErr) {
      console.warn('Aviso ao verificar coluna comprovantesJson em financial_entries:', finErr.message);
    }

    // Migração de datas legadas para o formato brasileiro oficial (DD/MM/YYYY)
    try {
      dbInstance.run(`
        UPDATE financial_entries 
        SET dataVencimento = printf('%s/%s/%s', SUBSTR(dataVencimento, 9, 2), SUBSTR(dataVencimento, 6, 2), SUBSTR(dataVencimento, 1, 4))
        WHERE dataVencimento LIKE '____-__-__'
      `);
      dbInstance.run(`
        UPDATE financial_entries 
        SET dataPagamento = printf('%s/%s/%s', SUBSTR(dataPagamento, 9, 2), SUBSTR(dataPagamento, 6, 2), SUBSTR(dataPagamento, 1, 4))
        WHERE dataPagamento LIKE '____-__-__'
      `);
      dbInstance.run(`
        UPDATE order_installments 
        SET dataVencimento = printf('%s/%s/%s', SUBSTR(dataVencimento, 9, 2), SUBSTR(dataVencimento, 6, 2), SUBSTR(dataVencimento, 1, 4))
        WHERE dataVencimento LIKE '____-__-__'
      `);
      dbInstance.run(`
        UPDATE order_installments 
        SET dataPagamento = printf('%s/%s/%s', SUBSTR(dataPagamento, 9, 2), SUBSTR(dataPagamento, 6, 2), SUBSTR(dataPagamento, 1, 4))
        WHERE dataPagamento LIKE '____-__-__'
      `);
    } catch (dateErr) {
      console.warn('Aviso ao migrar datas para formato brasileiro:', dateErr.message);
    }
    // Migração de colunas da tabela stores (suporte a Nome Abreviado / Coluna)
    try {
      const storesTableInfo = dbInstance.exec("PRAGMA table_info(stores)");
      if (storesTableInfo[0]) {
        const colNames = storesTableInfo[0].values.map(v => v[1]);
        if (!colNames.includes('shortName')) {
          try { dbInstance.run("ALTER TABLE stores ADD COLUMN shortName TEXT"); } catch (e) {}
        }
      }
      // Inicializa shortName para lojas padrão ou com shortName vazio
      dbInstance.run(`
        UPDATE stores SET shortName = 'PG Centro' WHERE id = 'pg_centro' AND (shortName IS NULL OR shortName = '');
        UPDATE stores SET shortName = 'CD Central' WHERE id = 'deposito_central' AND (shortName IS NULL OR shortName = '');
        UPDATE stores SET shortName = name WHERE (shortName IS NULL OR shortName = '');
      `);
    } catch (e) {}
    // Migração de colunas da tabela financial_entries (suporte a boletos previstos e confirmados)
    try {
      const finTableInfo = dbInstance.exec("PRAGMA table_info(financial_entries)");
      if (finTableInfo[0]) {
        const colNames = finTableInfo[0].values.map(v => v[1]);
        if (!colNames.includes('statusPrevisao')) {
          try { dbInstance.run("ALTER TABLE financial_entries ADD COLUMN statusPrevisao TEXT DEFAULT 'CONFIRMADO'"); } catch (e) {}
        }
        if (!colNames.includes('recorrenciaId')) {
          try { dbInstance.run("ALTER TABLE financial_entries ADD COLUMN recorrenciaId TEXT"); } catch (e) {}
        }
        if (!colNames.includes('comprovanteNome')) {
          try { dbInstance.run("ALTER TABLE financial_entries ADD COLUMN comprovanteNome TEXT"); } catch (e) {}
        }
        if (!colNames.includes('comprovanteTipo')) {
          try { dbInstance.run("ALTER TABLE financial_entries ADD COLUMN comprovanteTipo TEXT"); } catch (e) {}
        }
        if (!colNames.includes('comprovanteTamanho')) {
          try { dbInstance.run("ALTER TABLE financial_entries ADD COLUMN comprovanteTamanho INTEGER"); } catch (e) {}
        }
        if (!colNames.includes('comprovanteArquivo')) {
          try { dbInstance.run("ALTER TABLE financial_entries ADD COLUMN comprovanteArquivo TEXT"); } catch (e) {}
        }
        if (!colNames.includes('comprovanteUrl')) {
          try { dbInstance.run("ALTER TABLE financial_entries ADD COLUMN comprovanteUrl TEXT"); } catch (e) {}
        }
      }
      try {
        dbInstance.run("CREATE INDEX IF NOT EXISTS idx_fin_status_previsao ON financial_entries(statusPrevisao)");
        dbInstance.run("CREATE INDEX IF NOT EXISTS idx_fin_recorrencia ON financial_entries(recorrenciaId)");
        dbInstance.run(`
          CREATE UNIQUE INDEX IF NOT EXISTS idx_fin_unique_order_inst 
            ON financial_entries(orderId, installmentId) 
            WHERE orderId IS NOT NULL AND installmentId IS NOT NULL AND installmentId != '';
        `);
        dbInstance.run(`
          CREATE UNIQUE INDEX IF NOT EXISTS idx_fin_unique_order_parc 
            ON financial_entries(orderId, parcelaNumero) 
            WHERE orderId IS NOT NULL AND parcelaNumero IS NOT NULL;
        `);
      } catch (e) {}
    } catch (e) {}
    // Sanitização de nomes de fornecedores de transferência e remoção de títulos indevidos
    try {
      dbInstance.run("UPDATE purchase_orders SET fornecedor = REPLACE(fornecedor, 'Depósito Central Mega 12', 'Depósito Central') WHERE fornecedor LIKE '%Depósito Central Mega 12%'");
      dbInstance.run("DELETE FROM financial_entries WHERE orderId LIKE 'order_transf_cd_%' OR documentoRef LIKE 'CD-%' OR fornecedor LIKE '%Transferência%'");
      dbInstance.run("DELETE FROM order_installments WHERE orderId LIKE 'order_transf_cd_%' OR orderId IN (SELECT id FROM purchase_orders WHERE supplierId = 'cd_matriz')");
    } catch (e) {}

    // Migração de permissões granulares por usuário na tabela users
    try {
      const usersTableInfo = dbInstance.exec("PRAGMA table_info(users)");
      if (usersTableInfo[0]) {
        const userCols = usersTableInfo[0].values.map(v => v[1]);
        if (!userCols.includes('storeId')) dbInstance.run('ALTER TABLE users ADD COLUMN storeId TEXT REFERENCES stores(id)');
        if (!userCols.includes('permissions')) {
          try { dbInstance.run("ALTER TABLE users ADD COLUMN permissions TEXT DEFAULT '{}'"); } catch (e) {}
        }
      }
    } catch (e) {}

    // Migração de configJson em payment_conditions para suporte a formas duplas/mistas
    try {
      const pcTableInfo = dbInstance.exec("PRAGMA table_info(payment_conditions)");
      if (pcTableInfo[0]) {
        const pcCols = pcTableInfo[0].values.map(v => v[1]);
        if (!pcCols.includes('configJson')) {
          try { dbInstance.run("ALTER TABLE payment_conditions ADD COLUMN configJson TEXT DEFAULT '{}'"); } catch (e) {}
        }
      }
    } catch (e) {}

    // Migração de observacao e quantidadeUnidades em order_avarias
    try {
      const avariasTableInfo = dbInstance.exec("PRAGMA table_info(order_avarias)");
      if (avariasTableInfo[0]) {
        const avCols = avariasTableInfo[0].values.map(v => v[1]);
        if (!avCols.includes('observacao')) {
          try { dbInstance.run("ALTER TABLE order_avarias ADD COLUMN observacao TEXT"); } catch (e) {}
        }
        if (!avCols.includes('quantidadeUnidades')) {
          try { dbInstance.run("ALTER TABLE order_avarias ADD COLUMN quantidadeUnidades INTEGER DEFAULT 1"); } catch (e) {}
        }
      }
    } catch (e) {}
  } catch (err) {
    console.error('Aviso na verificação de migrações:', err.message);
  }

  // Garantir usuário raiz (root) único e seguro no sistema (Security by Design)
  try {
    const bcrypt = require('bcryptjs');
    const rootPassword = process.env.ROOT_PASSWORD || 'Athlon64';
    const rootHash = bcrypt.hashSync(rootPassword, 10);
    const now = new Date().toISOString();

    // Verifica se usuário root já existe
    const rootCheck = dbInstance.exec("SELECT id FROM users WHERE LOWER(email) = 'root' OR id = 'usr_root' OR LOWER(nome) = 'root'");
    if (!rootCheck[0] || rootCheck[0].values.length === 0) {
      dbInstance.run(`
        INSERT INTO users (id, nome, email, senha, role, cargo, telefone, ativo, createdAt, updatedAt)
        VALUES ('usr_root', 'Root', 'root', ?, 'diretoria', 'Administrador Raiz (Root)', '', 1, ?, ?)
      `, [rootHash, now, now]);
      console.log('✔ Usuário root inicializado no banco de dados com credenciais administrativas.');
    } else {
      // Garante que privilégios e credenciais administrativas estejam atualizados para diretoria
      dbInstance.run(`
        UPDATE users 
        SET senha = ?, role = 'diretoria', ativo = 1, updatedAt = ? 
        WHERE LOWER(email) = 'root' OR id = 'usr_root' OR LOWER(nome) = 'root'
      `, [rootHash, now]);
    }
  } catch (userErr) {
    console.error("Aviso na inicializacao do usuario root:", userErr.message);
  }

  // Garantir condições padrão de pagamento no banco de dados
  try {
    const DEFAULT_PAYMENT_CONDITIONS = [
      { id: 'cond_30_60_90', descricao: '30/60/90 Dias', qtdParcelas: 3, parcelasDias: [30, 60, 90], especie: 'Boleto', ativo: 1, padrao: 1 },
      { id: 'cond_7_14_21_28', descricao: '7/14/21/28 Dias', qtdParcelas: 4, parcelasDias: [7, 14, 21, 28], especie: 'Boleto', ativo: 1, padrao: 0 },
      { id: 'cond_14_21_28_35_42_49_56', descricao: '14/21/28/35/42/49/56 Dias', qtdParcelas: 7, parcelasDias: [14, 21, 28, 35, 42, 49, 56], especie: 'Boleto', ativo: 1, padrao: 0 },
      { id: 'cond_28_35_42', descricao: '28/35/42 Dias', qtdParcelas: 3, parcelasDias: [28, 35, 42], especie: 'Boleto', ativo: 1, padrao: 0 },
      { id: 'cond_28_35_42_49_56', descricao: '28/35/42/49/56 Dias', qtdParcelas: 5, parcelasDias: [28, 35, 42, 49, 56], especie: 'Boleto', ativo: 1, padrao: 0 },
      { id: 'cond_30_60', descricao: '30/60 Dias', qtdParcelas: 2, parcelasDias: [30, 60], especie: 'Boleto', ativo: 1, padrao: 0 },
      { id: 'cond_30_45_60', descricao: '30/45/60 Dias', qtdParcelas: 3, parcelasDias: [30, 45, 60], especie: 'Boleto', ativo: 1, padrao: 0 },
      { id: 'cond_30_40_50_60', descricao: '30/40/50/60 Dias', qtdParcelas: 4, parcelasDias: [30, 40, 50, 60], especie: 'Boleto', ativo: 1, padrao: 0 },
      { id: 'cond_30_45_60_75_90', descricao: '30/45/60/75/90 Dias', qtdParcelas: 5, parcelasDias: [30, 45, 60, 75, 90], especie: 'Boleto', ativo: 1, padrao: 0 },
      { id: 'cond_30_40_50_60_70_80_90', descricao: '30/40/50/60/70/80/90 Dias', qtdParcelas: 7, parcelasDias: [30, 40, 50, 60, 70, 80, 90], especie: 'Boleto', ativo: 1, padrao: 0 },
      { id: 'cond_30_60_90_120', descricao: '30/60/90/120 Dias', qtdParcelas: 4, parcelasDias: [30, 60, 90, 120], especie: 'Boleto', ativo: 1, padrao: 0 },
      { id: 'cond_30_45_60_75_90_105_120', descricao: '30/45/60/75/90/105/120 Dias', qtdParcelas: 7, parcelasDias: [30, 45, 60, 75, 90, 105, 120], especie: 'Boleto', ativo: 1, padrao: 0 },
      { id: 'cond_30_40_50_60_70_80_90_100_110_120', descricao: '30/40/50/60/70/80/90/100/110/120 Dias', qtdParcelas: 10, parcelasDias: [30, 40, 50, 60, 70, 80, 90, 100, 110, 120], especie: 'Boleto', ativo: 1, padrao: 0 },
      { id: 'cond_30_60_90_120_150', descricao: '30/60/90/120/150 Dias', qtdParcelas: 5, parcelasDias: [30, 60, 90, 120, 150], especie: 'Boleto', ativo: 1, padrao: 0 },
      { id: 'cond_30_45_60_75_90_105_120_135_150', descricao: '30/45/60/75/90/105/120/135/150 Dias', qtdParcelas: 9, parcelasDias: [30, 45, 60, 75, 90, 105, 120, 135, 150], especie: 'Boleto', ativo: 1, padrao: 0 },
      { id: 'cond_30_40_50_60_70_80_90_100_110_120_130_140_150', descricao: '30/40/50/60/70/80/90/100/110/120/130/140/150 Dias', qtdParcelas: 13, parcelasDias: [30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150], especie: 'Boleto', ativo: 1, padrao: 0 },
      { id: 'cond_45_60_75_90', descricao: '45/60/75/90 Dias', qtdParcelas: 4, parcelasDias: [45, 60, 75, 90], especie: 'Boleto', ativo: 1, padrao: 0 },
      { id: 'cond_45_55_65_75_85_95_105_115', descricao: '45/55/65/75/85/95/105/115 Dias', qtdParcelas: 8, parcelasDias: [45, 55, 65, 75, 85, 95, 105, 115], especie: 'Boleto', ativo: 1, padrao: 0 },
      { id: 'cond_45_60_75_90_105_120', descricao: '45/60/75/90/105/120 Dias', qtdParcelas: 6, parcelasDias: [45, 60, 75, 90, 105, 120], especie: 'Boleto', ativo: 1, padrao: 0 },
      { id: 'cond_45_60_75_90_105_120_135_150', descricao: '45/60/75/90/105/120/135/150 Dias', qtdParcelas: 8, parcelasDias: [45, 60, 75, 90, 105, 120, 135, 150], especie: 'Boleto', ativo: 1, padrao: 0 },
      { id: 'cond_45_55_65_75_85_95_105_115_125_135_145_155', descricao: '45/55/65/75/85/95/105/115/125/135/145/155 Dias', qtdParcelas: 12, parcelasDias: [45, 55, 65, 75, 85, 95, 105, 115, 125, 135, 145, 155], especie: 'Boleto', ativo: 1, padrao: 0 },
      { id: 'cond_30', descricao: '30 Dias (1x)', qtdParcelas: 1, parcelasDias: [30], especie: 'Boleto', ativo: 1, padrao: 0 },
      { id: 'cond_vista', descricao: '100% À Vista (TED/PIX)', qtdParcelas: 1, parcelasDias: [0], especie: 'Depósito / Transferência', ativo: 1, padrao: 0 },
      { id: 'cond_dep_boleto_30_60_90', descricao: 'Entrada + 30/60/90 Dias (Misto)', qtdParcelas: 4, parcelasDias: [0, 30, 60, 90], especie: 'Boleto / Depósito', ativo: 1, padrao: 0, isFormaDupla: true, depositoParcelasCount: 1, saldoParcelasCount: 3 }
    ];

    const hasPadraoCheck = dbInstance.exec("SELECT id FROM payment_conditions WHERE padrao = 1");
    const hasPadrao = hasPadraoCheck[0] && hasPadraoCheck[0].values.length > 0;
    const now = new Date().toISOString();

    for (const c of DEFAULT_PAYMENT_CONDITIONS) {
      const exists = dbInstance.exec("SELECT id FROM payment_conditions WHERE id = ? OR descricao = ?", [c.id, c.descricao]);
      if (!exists[0] || exists[0].values.length === 0) {
        const configJson = JSON.stringify({
          isFormaDupla: Boolean(c.isFormaDupla),
          depositoParcelasCount: c.depositoParcelasCount,
          saldoParcelasCount: c.saldoParcelasCount
        });
        const padraoVal = (!hasPadrao && c.padrao === 1) ? 1 : 0;
        try {
          dbInstance.run(`
            INSERT INTO payment_conditions (id, descricao, qtdParcelas, parcelasDiasJson, especie, banco, ativo, padrao, observacao, configJson, createdAt, updatedAt)
            VALUES (?, ?, ?, ?, ?, '', ?, ?, '', ?, ?, ?)
          `, [
            c.id,
            c.descricao,
            c.qtdParcelas,
            JSON.stringify(c.parcelasDias),
            c.especie,
            c.ativo,
            padraoVal,
            configJson,
            now,
            now
          ]);
        } catch (e) {
          dbInstance.run(`
            INSERT INTO payment_conditions (id, descricao, qtdParcelas, parcelasDiasJson, especie, banco, ativo, padrao, observacao, createdAt, updatedAt)
            VALUES (?, ?, ?, ?, ?, '', ?, ?, '', ?, ?)
          `, [
            c.id,
            c.descricao,
            c.qtdParcelas,
            JSON.stringify(c.parcelasDias),
            c.especie,
            c.ativo,
            padraoVal,
            now,
            now
          ]);
        }
      }
    }
  } catch (pcErr) {
    console.error("Aviso ao semear condições de pagamento padrão:", pcErr.message);
  }

  // 🛡️ Manutenção Preventiva: Limpeza automática de registros de idempotência com mais de 24 horas
  try {
    const expiredRes = dbInstance.exec("SELECT count(*) FROM idempotency_records WHERE createdAt < datetime('now', '-24 hours')");
    const expiredCount = expiredRes[0]?.values[0]?.[0] || 0;
    if (expiredCount > 0) {
      dbInstance.run("DELETE FROM idempotency_records WHERE createdAt < datetime('now', '-24 hours');");
      console.log(`🧹 Limpeza preventiva: ${expiredCount} registro(s) expirados de idempotência expurgados.`);
    }
  } catch (cleanErr) {
    console.warn('Aviso ao executar limpeza de idempotência:', cleanErr.message);
  }

  require('../migrations/storeExpenseTypes').ensureStoreExpenseTypes(dbInstance);
  require('../migrations/storeCashReferences').ensureStoreCashReferences(dbInstance, path.join(dbDir, 'cash-balance-import.json'));
  if (!dbInstance.exec('PRAGMA table_info(store_daily_closings)')[0].values.some(column => column[1] === 'submittedByName')) {
    dbInstance.run('ALTER TABLE store_daily_closings ADD COLUMN submittedByName TEXT');
  }
  require('../migrations/unitLoginSchema').ensureUnitLoginSchema(dbInstance);
  require('../migrations/goalsSchema').ensureGoalsSchema(dbInstance);
  saveDatabaseToDisk();

  return dbInstance;
}

// Persistência em disco com debounce e gravação atômica assíncrona
let saveTimeout = null;
let isWritingDisk = false;
let pendingDiskSave = false;
const transactionContext = new AsyncLocalStorage();
let transactionBarrier = Promise.resolve();
let transactionDirty = false;

function scheduleDatabaseSave(delayMs = 2000) {
  if (transactionContext.getStore()) {
    transactionDirty = true;
    return;
  }
  if (saveTimeout) clearTimeout(saveTimeout);
  saveTimeout = setTimeout(() => {
    saveDatabaseToDiskAsync();
  }, delayMs);
}

async function saveDatabaseToDiskAsync() {
  if (!dbInstance) return;
  if (saveTimeout) {
    clearTimeout(saveTimeout);
    saveTimeout = null;
  }
  if (isWritingDisk) {
    pendingDiskSave = true;
    return;
  }
  isWritingDisk = true;
  try {
    const data = dbInstance.export();
    const buffer = Buffer.from(data);
    const tmpPath = `${dbPath}.tmp`;
    await fs.promises.writeFile(tmpPath, buffer);
    await fs.promises.rename(tmpPath, dbPath);
  } catch (err) {
    console.error('Erro ao salvar banco no disco assincronamente:', err);
  } finally {
    isWritingDisk = false;
    if (pendingDiskSave) {
      pendingDiskSave = false;
      scheduleDatabaseSave(500);
    }
  }
}

function saveDatabaseToDisk() {
  if (!dbInstance) return;
  if (saveTimeout) {
    clearTimeout(saveTimeout);
    saveTimeout = null;
  }
  try {
    const data = dbInstance.export();
    const buffer = Buffer.from(data);
    const tmpPath = `${dbPath}.tmp`;
    fs.writeFileSync(tmpPath, buffer);
    fs.renameSync(tmpPath, dbPath);
  } catch (err) {
    console.error('Erro ao salvar banco no disco sincronamente:', err);
  }
}

function flushDatabaseToDisk() {
  if (transactionContext.getStore()) {
    transactionDirty = true;
    return;
  }
  saveDatabaseToDisk();
}

// Garante flush imediato ao receber sinais de finalização do container
process.on('SIGTERM', () => {
  flushDatabaseToDisk();
});
process.on('SIGINT', () => {
  flushDatabaseToDisk();
});

// Helpers de Execução de Queries
async function queryAll(sql, params = []) {
  if (!transactionContext.getStore()) await transactionBarrier;
  const db = await getDatabase();
  const res = db.exec(sql, params);
  if (!res[0]) return [];
  const columns = res[0].columns;
  return res[0].values.map(val => {
    const obj = {};
    columns.forEach((col, i) => { obj[col] = val[i]; });
    return obj;
  });
}

async function queryOne(sql, params = []) {
  const list = await queryAll(sql, params);
  return list.length > 0 ? list[0] : null;
}

async function execute(sql, params = []) {
  if (!transactionContext.getStore()) await transactionBarrier;
  const db = await getDatabase();
  db.run(sql, params);
  // Operação em memória concluída instantaneamente; disco é persistido em segundo plano com debounce
  scheduleDatabaseSave(2000);
}

async function withTransaction(work) {
  if (typeof work !== 'function') throw new TypeError('A transação exige uma função de trabalho.');

  // Uma transação aninhada participa da transação já aberta.
  if (transactionContext.getStore()) {
    return work(await getDatabase());
  }

  let releaseBarrier;
  const previousBarrier = transactionBarrier;
  transactionBarrier = new Promise(resolve => { releaseBarrier = resolve; });
  await previousBarrier;

  let db;
  try {
    db = await getDatabase();
    db.run('BEGIN IMMEDIATE TRANSACTION');
    transactionDirty = false;
    const result = await transactionContext.run({ active: true }, () => work(db));
    db.run('COMMIT');
    const mustSave = transactionDirty;
    transactionDirty = false;
    releaseBarrier();
    if (mustSave) {
      // Se outra transação já estiver na fila, só exporta o banco depois dela.
      // Exportar o sql.js no meio de uma transação poderia persistir estado parcial.
      transactionBarrier.then(() => scheduleDatabaseSave(0));
    }
    return result;
  } catch (error) {
    if (db) {
      try { db.run('ROLLBACK'); } catch (_) {}
    }
    transactionDirty = false;
    releaseBarrier();
    throw error;
  }
}

module.exports = {
  getDatabase,
  saveDatabaseToDisk,
  scheduleDatabaseSave,
  flushDatabaseToDisk,
  dbPath,
  queryAll,
  queryOne,
  execute,
  withTransaction
};
