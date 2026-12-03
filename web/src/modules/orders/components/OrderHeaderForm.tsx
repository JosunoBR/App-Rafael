import React, { useState, useRef, useEffect, useMemo } from 'react';
import { 
  Building2, 
  User, 
  Calendar, 
  CreditCard, 
  Percent, 
  FileText, 
  ChevronDown, 
  ChevronUp, 
  Truck, 
  Hash, 
  Plus, 
  Edit3, 
  Clock, 
  AlertTriangle, 
  CheckCircle2, 
  Sparkles,
  Star,
  BookmarkCheck,
  PackageCheck,
  X,
  Search,
  Check,
  RotateCcw,
  ArrowRightLeft,
  Zap,
  Repeat
} from 'lucide-react';
import { OrderHeader, Supplier, PaymentCondition, PurchaseOrder } from '../../../shared/types';
import { handleCurrencyInput, formatCurrency, maskPhone, maskDate, toBrDate, toIsoDate } from '../../../utils/masks';
import { LEGACY_DEFAULT_OBSERVACOES, getNextOrderNumber } from '../../../utils/storage';
import { fetchNextOrderNumberFromDb } from '../../../utils/api';
import { PaymentConditionsModal } from './PaymentConditionsModal';
import { loadPaymentConditions } from '../../../utils/paymentConditionStorage';
import { 
  PARCELAS_OPTIONS, 
  PRAZO_OPTIONS, 
  SALDO_PRAZO_OPTIONS,
  DEPOSITO_PRAZO_OPTIONS,
  QUICK_PAYMENT_PRESETS,
  findMatchingPresetForParcelas,
  parsePaymentConditionString, 
  formatPaymentConditionString,
  addDaysToDate,
  getDaysDifference
} from '../../../utils/installments';

const FORMA_PAGAMENTO_OPTIONS = [
  { value: 'Boleto', label: '📄 Boleto' },
  { value: 'Depósito', label: '🏦 Depósito / PIX' },
  { value: 'Cheque', label: '📜 Cheque' },
  { value: 'Boleto / Depósito', label: '📄/🏦 Boleto / Depósito' },
  { value: 'Dinheiro', label: '💵 Dinheiro' }
];

const TIPO_FRETE_OPTIONS = [
  { value: 'CIF', label: '🚚 CIF (Por Conta do Fornecedor)' },
  { value: 'FOB', label: '🚛 FOB (Por Conta da Mega 12)' },
  { value: 'Retira', label: '🏬 Retira (Retirada no Fornecedor)' }
];

interface OrderHeaderFormProps {
  header: OrderHeader;
  suppliers: Supplier[];
  existingOrders?: PurchaseOrder[];
  onChange: (updatedHeader: OrderHeader) => void;
  onOpenSupplierModal: (supplierToEdit?: Supplier | null) => void;
  orderTotal?: number;
  orderGrossTotal?: number;
  onSaveAsSupplierTemplate?: () => void;
  onLoadSupplierTemplate?: (supplierId?: string) => void;
  hasSupplierTemplate?: boolean;
  supplierTemplateItemsCount?: number;
  showToast?: (msg: string, type?: 'success' | 'info' | 'error') => void;
  isLocked?: boolean;
  canEditDeliveryDate?: boolean;
  canEditPaymentDates?: boolean;
}

export const OrderHeaderForm: React.FC<OrderHeaderFormProps> = ({ 
  header, 
  suppliers, 
  existingOrders = [],
  onChange,
  onOpenSupplierModal,
  orderTotal,
  orderGrossTotal,
  onSaveAsSupplierTemplate,
  onLoadSupplierTemplate,
  hasSupplierTemplate = false,
  supplierTemplateItemsCount = 0,
  showToast,
  isLocked = false,
  canEditDeliveryDate,
  canEditPaymentDates
}) => {
  const isReceiptConfirmed = Boolean(header.recebidoMatriz);
  const isDeliveryDateEditable = canEditDeliveryDate !== undefined 
    ? canEditDeliveryDate 
    : (!isReceiptConfirmed || !isLocked);

  // Ponto 3: Datas de pagamento livremente editáveis para o perfil financeiro/faturamento
  const isPaymentDatesEditable = canEditPaymentDates !== undefined
    ? canEditPaymentDates
    : (!isLocked || !isReceiptConfirmed);

  const [isExpanded, setIsExpanded] = useState(true);
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [supplierFilterText, setSupplierFilterText] = useState('');
  const [syncFeedback, setSyncFeedback] = useState<{ message: string; type: 'success' | 'info' | 'error' } | null>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Estados de edição em tempo real para campos monetários e parcelas do cabeçalho
  const [editingValorEntrada, setEditingValorEntrada] = useState<string | null>(null);
  const [editingValorFrete, setEditingValorFrete] = useState<string | null>(null);
  const [editingDescontoTotal, setEditingDescontoTotal] = useState<string | null>(null);
  const [editingParcelasMap, setEditingParcelasMap] = useState<Record<string, string>>({});
  const [editingParcelasInput, setEditingParcelasInput] = useState<string | null>(null);
  const [editingDepositoParcelasInput, setEditingDepositoParcelasInput] = useState<string | null>(null);
  const [editingSaldoParcelasInput, setEditingSaldoParcelasInput] = useState<string | null>(null);

  // 🛡️ Validação em tempo real de unicidade do número do pedido
  const duplicateOrderConflict = useMemo(() => {
    if (!header.numeroPedido || !existingOrders || existingOrders.length === 0) return null;
    const currentNum = header.numeroPedido.trim().toUpperCase();
    if (!currentNum) return null;
    return existingOrders.find(o => 
      o.header.id !== header.id && 
      o.header.numeroPedido && 
      o.header.numeroPedido.trim().toUpperCase() === currentNum
    ) || null;
  }, [header.numeroPedido, header.id, existingOrders]);

  const handleApplyNextOrderNumber = async () => {
    try {
      const nextNum = await fetchNextOrderNumberFromDb().catch(() => getNextOrderNumber(existingOrders));
      if (nextNum) {
        handleFieldChange('numeroPedido', nextNum);
        if (showToast) {
          showToast(`Número atualizado para o próximo sequencial livre: ${nextNum}`, 'info');
        }
      }
    } catch {
      const fallback = getNextOrderNumber(existingOrders);
      handleFieldChange('numeroPedido', fallback);
    }
  };

  // Box de Condições de Pagamento
  const [isPaymentCondModalOpen, setIsPaymentCondModalOpen] = useState(false);
  const [availableConditions, setAvailableConditions] = useState<PaymentCondition[]>([]);

  const refreshPaymentConditions = async () => {
    try {
      const conds = await loadPaymentConditions(true);
      setAvailableConditions(conds);
    } catch (err) {
      console.error('Erro ao carregar condições de pagamento:', err);
    }
  };

  useEffect(() => {
    refreshPaymentConditions();
  }, []);

  const handleApplyPaymentCondition = (cond: PaymentCondition) => {
    const baseDate = header.dataEntregaPrevista || header.dataPedido || new Date().toISOString().split('T')[0];

    const customDates: Record<string, string> = {};
    if (cond.parcelasDias && cond.parcelasDias.length > 0) {
      cond.parcelasDias.forEach((dias, idx) => {
        const numParcela = idx + 1;
        customDates[String(numParcela)] = addDaysToDate(baseDate, dias);
      });
    }

    const isMista = cond.isFormaDupla || 
      cond.especie === 'Boleto + Depósito (Forma Mista)' || 
      cond.especie === 'Boleto / Depósito' ||
      cond.especie?.includes('Múltiplos') ||
      cond.especie?.includes('Multiplos') ||
      (cond.depositoParcelasCount !== undefined && cond.saldoParcelasCount !== undefined);

    if (isMista) {
      const totalQtd = cond.qtdParcelas || (cond.parcelasDias?.length || 4);
      const depCount = cond.depositoParcelasCount || (cond.parcelasDias?.[0] === 0 ? 1 : 1);
      const salCount = cond.saldoParcelasCount || Math.max(1, totalQtd - depCount);
      const finalTotalParc = depCount + salCount;

      const totalPed = orderTotal || 0;
      const freteNum = Number(header.valorFrete ?? header.valorFreteGlobal) || 0;
      // O frete é um valor à parte; as parcelas dos produtos cobrem 100% do total da mercadoria
      const baseMercadoria = Math.max(0, totalPed);

      const pctDeposito = (header.percentualNota !== undefined && header.percentualNota > 0 && header.percentualNota < 100)
        ? header.percentualNota
        : (cond.percentualEntradaPadrao ?? 70);
      const pctBoleto = Math.max(0, 100 - pctDeposito);
      const calculatedEntrada = baseMercadoria > 0 ? Number((baseMercadoria * (pctDeposito / 100)).toFixed(2)) : (header.valorEntradaAVista || 0);

      const depPrazo = cond.depositoPrazoDias || (cond.parcelasDias?.[0] === 0 ? 'vista' : '30');
      let salPrazo = cond.saldoPrazoDias || '30';
      if (!cond.saldoPrazoDias && cond.parcelasDias && cond.parcelasDias.length > depCount) {
        const step = cond.parcelasDias[depCount] - (cond.parcelasDias[depCount - 1] || 0);
        if (step > 0) salPrazo = String(step);
      }

      onChange({
        ...header,
        condicaoPagamento: cond.descricao,
        formaPagamento: 'Boleto / Depósito',
        prazoDias: 'deposito_e_boleto',
        isEntradaProporcional: true,
        percentualEntrada: pctDeposito,
        valorEntradaAVista: calculatedEntrada,
        depositoParcelasCount: depCount,
        depositoPrazoDias: depPrazo,
        depositoFormaPagamento: cond.depositoForma || 'Depósito',
        saldoParcelasCount: salCount,
        saldoPrazoDias: salPrazo,
        saldoFormaPagamento: cond.saldoForma || 'Boleto',
        parcelasCount: finalTotalParc,
        datasVencimentoPersonalizadas: Object.keys(customDates).length > 0 ? customDates : undefined
      });
      return;
    }

    let formaPgto = header.formaPagamento || 'Boleto';
    if (cond.especie) {
      const espLower = cond.especie.toLowerCase();
      if (espLower.includes('depósito') || espLower.includes('deposito') || espLower.includes('pix')) {
        formaPgto = 'Depósito';
      } else if (espLower.includes('cheque')) {
        formaPgto = 'Cheque';
      } else if (espLower.includes('boleto')) {
        formaPgto = 'Boleto';
      }
    }

    let prazoStr = '30';
    if (cond.parcelasDias && cond.parcelasDias.length > 0) {
      if (cond.parcelasDias[0] === 0 && cond.parcelasDias.length === 1) {
        prazoStr = 'vista';
      } else if (cond.parcelasDias.length > 1 && cond.parcelasDias[0] === 0) {
        prazoStr = String(cond.parcelasDias[1]);
      } else {
        prazoStr = String(cond.parcelasDias[0]);
      }
    }

    const detectedParc = cond.qtdParcelas || (cond.parcelasDias?.length) || parsePaymentConditionString(cond.descricao).parcelas || 1;
    onChange({
      ...header,
      condicaoPagamento: cond.descricao,
      parcelasCount: detectedParc,
      prazoDias: prazoStr,
      formaPagamento: formaPgto,
      datasVencimentoPersonalizadas: Object.keys(customDates).length > 0 ? customDates : undefined
    });
  };

  // Identificar o fornecedor ativo no cadastro
  const currentSupplier = suppliers.find(s => 
    (header.supplierId && s.id === header.supplierId) || 
    s.razaoSocial.toLowerCase() === (header.fornecedor || '').toLowerCase() ||
    (s.nomeFantasia && s.nomeFantasia.toLowerCase() === (header.fornecedor || '').toLowerCase())
  );

  // Alíquota de ST e Percentual de OFF (Divisão da Condição) do cadastro do fornecedor
  const aliquotaStCadastrada = currentSupplier?.aliquotaStPadrao !== undefined 
    ? currentSupplier.aliquotaStPadrao 
    : (header.aliquotaSt ?? 0);

  const supplierOff = (currentSupplier?.percentualNotaPadrao !== undefined && currentSupplier.percentualNotaPadrao > 0 && currentSupplier.percentualNotaPadrao < 100)
    ? currentSupplier.percentualNotaPadrao
    : ((currentSupplier?.descontoOffPadrao !== undefined && currentSupplier.descontoOffPadrao > 0 && currentSupplier.descontoOffPadrao < 100)
        ? currentSupplier.descontoOffPadrao
        : (currentSupplier?.percentualNotaPadrao ?? 100));

  const notaCadastrada = supplierOff < 100 ? supplierOff : (header.percentualNota ?? 100);

  // Sincronizar ST, OFF e NOTA do pedido se o fornecedor cadastrado tiver valores definidos e o header ainda não tiver
  useEffect(() => {
    if (!currentSupplier) return;

    let needsUpdate = false;
    const updatedHeader = { ...header };

    if (!header.supplierId || header.supplierId !== currentSupplier.id) {
      updatedHeader.supplierId = currentSupplier.id;
      needsUpdate = true;
    }

    if (header.aliquotaSt === undefined && currentSupplier.aliquotaStPadrao !== undefined) {
      updatedHeader.aliquotaSt = currentSupplier.aliquotaStPadrao;
      needsUpdate = true;
    }

    if ((header.percentualNota === undefined || header.percentualNota === 100) && supplierOff < 100) {
      updatedHeader.percentualNota = supplierOff;
      needsUpdate = true;
    }

    if (needsUpdate) {
      onChange(updatedHeader);
    }
  }, [currentSupplier, header.fornecedor, supplierOff]);

  // Limpar texto padrão legado caso o rascunho salvo ainda contenha texto fixo antigo
  useEffect(() => {
    if (header.observacoesDescarga && LEGACY_DEFAULT_OBSERVACOES.includes(header.observacoesDescarga.trim())) {
      handleFieldChange('observacoesDescarga', '');
    }
  }, [header.observacoesDescarga]);

  // Fechar dropdown ao clicar fora
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleFieldChange = (field: keyof OrderHeader, value: any) => {
    if (field === 'observacoes' || field === 'observacoesDescarga') {
      onChange({
        ...header,
        observacoes: value,
        observacoesDescarga: value
      });
      return;
    }
    if (field === 'tipoFrete') {
      const isCif = String(value || 'CIF').toUpperCase().includes('CIF');
      setEditingValorFrete(null);
      onChange({
        ...header,
        tipoFrete: value,
        ...(isCif ? { valorFrete: 0, valorFreteGlobal: 0 } : {})
      });
      return;
    }
    if (field === 'valorFrete') {
      const numVal = typeof value === 'number' ? value : (parseFloat(String(value).replace(',', '.')) || 0);
      const isCif = String(header.tipoFrete || 'CIF').toUpperCase().includes('CIF');
      const newTipoFrete = (numVal > 0 && isCif) ? 'FOB' : (header.tipoFrete || 'CIF');
      onChange({
        ...header,
        tipoFrete: newTipoFrete,
        valorFrete: numVal,
        valorFreteGlobal: numVal
      });
      return;
    }
    if (field === 'percentualDescontoOff') {
      const pct = Math.max(0, Math.min(100, parseFloat(value) || 0));
      const descVal = valorBaseMercadoria > 0 ? Number(((valorBaseMercadoria * pct) / 100).toFixed(2)) : 0;
      onChange({
        ...header,
        percentualDescontoOff: pct,
        descontoComercialTotal: descVal,
        descontoComercialTipo: '%'
      });
      return;
    }
    if (field === 'descontoComercialTotal') {
      const valR$ = Math.max(0, parseFloat(value) || 0);
      const pct = valorBaseMercadoria > 0 ? Number(((valR$ / valorBaseMercadoria) * 100).toFixed(2)) : 0;
      onChange({
        ...header,
        descontoComercialTotal: valR$,
        percentualDescontoOff: pct,
        descontoComercialTipo: 'R$'
      });
      return;
    }
    if (field === 'percentualNota') {
      const pctVal = parseFloat(value) || 0;
      if (isEntradaMista && pctVal > 0 && pctVal <= 100) {
        // Ponto 1: Quando é informado o OFF, ex: 70%, a 1ª condição (Depósito) é 70%, a 2ª (Boleto) é 30%
        const newPctDeposito = pctVal;
        const newValorEntrada = valorBaseMercadoria > 0 ? Number((valorBaseMercadoria * (newPctDeposito / 100)).toFixed(2)) : 0;
        const newCondString = formatPaymentConditionString(
          depositoParcelas + saldoParcelas,
          'deposito_e_boleto',
          newValorEntrada,
          saldoParcelas,
          saldoPrazo,
          depositoParcelas,
          depositoPrazo,
          header.depositoFormaPagamento || 'Depósito',
          header.saldoFormaPagamento || 'Boleto'
        );
        onChange({
          ...header,
          prazoDias: 'deposito_e_boleto',
          percentualNota: pctVal,
          percentualEntrada: newPctDeposito,
          isEntradaProporcional: true,
          valorEntradaAVista: newValorEntrada,
          condicaoPagamento: newCondString,
          datasVencimentoPersonalizadas: undefined,
          valoresParcelasPersonalizados: undefined
        });
        return;
      }
    }
    if (field === 'depositoFormaPagamento' || field === 'saldoFormaPagamento') {
      const newDepForma = field === 'depositoFormaPagamento' ? value : (header.depositoFormaPagamento || 'Depósito');
      const newSalForma = field === 'saldoFormaPagamento' ? value : (header.saldoFormaPagamento || 'Boleto');
      const newFormaGeral = `${newSalForma} / ${newDepForma}`;
      const newCondString = formatPaymentConditionString(
        depositoParcelas + saldoParcelas,
        'deposito_e_boleto',
        valorEntrada,
        saldoParcelas,
        saldoPrazo,
        depositoParcelas,
        depositoPrazo,
        newDepForma,
        newSalForma
      );
      onChange({
        ...header,
        [field]: value,
        formaPagamento: newFormaGeral,
        prazoDias: 'deposito_e_boleto',
        condicaoPagamento: newCondString
      });
      return;
    }
    if (field === 'dataEntregaPrevista' || field === 'dataPedido') {
      const normalizedDate = toIsoDate(value) || value;
      onChange({
        ...header,
        [field]: normalizedDate
      });
      return;
    }

    if (field === 'formaPagamento' && (value === 'Boleto / Depósito' || value === 'Boleto / Cheque')) {
      const pctDeposito = (header.percentualNota !== undefined && header.percentualNota > 0 && header.percentualNota < 100)
        ? header.percentualNota
        : 70;
      const pctBoleto = Math.max(0, 100 - pctDeposito);
      const initEntrada = valorBaseMercadoria > 0 ? Number((valorBaseMercadoria * (pctDeposito / 100)).toFixed(2)) : 0;
      const initDepParc = header.depositoParcelasCount || 2;
      const initDepPrazo = header.depositoPrazoDias || '30';
      const initSaldoParc = header.saldoParcelasCount || 2;
      const initSaldoPrazo = header.saldoPrazoDias || '30';
      const newCondString = formatPaymentConditionString(
        initDepParc + initSaldoParc, 
        'deposito_e_boleto', 
        initEntrada, 
        initSaldoParc, 
        initSaldoPrazo, 
        initDepParc, 
        initDepPrazo,
        header.depositoFormaPagamento || 'Depósito',
        header.saldoFormaPagamento || 'Boleto'
      );
      onChange({
        ...header,
        formaPagamento: value,
        prazoDias: 'deposito_e_boleto',
        percentualEntrada: pctDeposito,
        isEntradaProporcional: true,
        valorEntradaAVista: initEntrada,
        depositoParcelasCount: initDepParc,
        depositoPrazoDias: initDepPrazo,
        saldoParcelasCount: initSaldoParc,
        saldoPrazoDias: initSaldoPrazo,
        condicaoPagamento: newCondString,
        datasVencimentoPersonalizadas: undefined
      });
      return;
    }

    if (field === 'formaPagamento' && (value === 'Boleto' || value === 'Depósito' || value === 'Cheque')) {
      const fallbackPrazo = (currentPrazo === 'deposito_e_boleto' || currentPrazo === 'entrada_com_parcelamento') ? '30' : currentPrazo;
      const fallbackParc = currentParcelas > 0 ? currentParcelas : 3;
      const newCondString = formatPaymentConditionString(fallbackParc, fallbackPrazo);
      onChange({
        ...header,
        formaPagamento: value,
        prazoDias: fallbackPrazo,
        parcelasCount: fallbackParc,
        condicaoPagamento: newCondString,
        datasVencimentoPersonalizadas: undefined
      });
      return;
    }

    onChange({
      ...header,
      [field]: value
    });
  };

  // Garante que o campo dataPedido esteja sempre preenchido com a data atual caso esteja em branco
  useEffect(() => {
    if (!header.dataPedido || header.dataPedido.trim() === '') {
      const today = new Date().toISOString().split('T')[0];
      onChange({
        ...header,
        dataPedido: today,
        dataEmissao: header.dataEmissao || today
      });
    }
  }, [header.dataPedido]);

  // Condição de Pagamento estruturada (Dropdown Duplo & Entrada Mista)
  const parsedPayment = parsePaymentConditionString(header.condicaoPagamento);

  const isDepositoEBoleto = header.prazoDias === 'deposito_e_boleto' || 
    header.formaPagamento === 'Boleto / Depósito' || 
    header.formaPagamento === 'Boleto / Cheque' ||
    (header.depositoParcelasCount !== undefined && header.saldoParcelasCount !== undefined && (header.depositoParcelasCount > 0 || header.saldoParcelasCount > 0)) ||
    Boolean(header.condicaoPagamento && (header.condicaoPagamento.toLowerCase().includes('depósito') || header.condicaoPagamento.toLowerCase().includes('deposito')) && (header.condicaoPagamento.toLowerCase().includes('boleto') || header.condicaoPagamento.toLowerCase().includes('saldo') || header.condicaoPagamento.toLowerCase().includes('cheque')));

  const isEntradaMista = header.prazoDias === 'entrada_com_parcelamento' || isDepositoEBoleto;

  const currentPrazo = isDepositoEBoleto 
    ? 'deposito_e_boleto' 
    : (header.prazoDias === 'entrada_com_parcelamento' ? 'entrada_com_parcelamento' : String(header.prazoDias ?? parsedPayment.prazo));
  const isVistaIntegral = currentPrazo === 'vista';

  // 🛡️ Sincronização Dinâmica: A quantidade de parcelas herda a condição/prazos selecionados,
  // permitindo recálculo e edição bidirecionais sem travas estáticas
  const currentParcelas = useMemo(() => {
    if (isEntradaMista) {
      const dParc = Math.max(1, header.depositoParcelasCount || (currentPrazo === 'deposito_e_boleto' ? 2 : 1));
      const sParc = Math.max(1, header.saldoParcelasCount || 2);
      return dParc + sParc;
    }
    if (isVistaIntegral) return 1;

    const condStr = (header.condicaoPagamento || '').trim();
    if (condStr) {
      const condLower = condStr.toLowerCase();
      const hasExplicitFormat = condStr.includes('/') || 
        /\b\d+\s*x\b/i.test(condStr) || 
        condLower.includes('vista') ||
        QUICK_PAYMENT_PRESETS.some(p => p.conditionString.toLowerCase() === condLower);

      if (hasExplicitFormat && parsedPayment.parcelas > 0) {
        return parsedPayment.parcelas;
      }
    }

    if (header.parcelasCount !== undefined && header.parcelasCount > 0) {
      return header.parcelasCount;
    }

    return parsedPayment.parcelas > 0 ? parsedPayment.parcelas : 3;
  }, [isEntradaMista, header.depositoParcelasCount, header.saldoParcelasCount, currentPrazo, isVistaIntegral, header.condicaoPagamento, header.parcelasCount, parsedPayment.parcelas]);

  const valorTotalPedido = orderTotal || 0;
  const valorFreteNum = Number(header.valorFrete ?? header.valorFreteGlobal) || 0;
  // O frete é um valor à parte; as parcelas dos produtos cobrem 100% do total da mercadoria
  const valorBaseMercadoria = Math.max(0, valorTotalPedido);

  // Totais sem desconto e com desconto para exibição não-redundante no bloco comercial
  const valorTotalSemDesconto = orderGrossTotal !== undefined && orderGrossTotal > 0
    ? orderGrossTotal
    : (header.percentualDescontoOff && header.percentualDescontoOff > 0 && valorTotalPedido > 0
      ? Number((valorTotalPedido / (1 - header.percentualDescontoOff / 100)).toFixed(2))
      : valorTotalPedido);
  const valorTotalComDesconto = valorTotalPedido;
  const economiaDescontoR$ = Math.max(0, Number((valorTotalSemDesconto - valorTotalComDesconto).toFixed(2)));

  const hasCustomOff = header.percentualNota !== undefined && header.percentualNota > 0 && header.percentualNota < 100;
  // Ponto 1: Quando é informado o OFF, ex: 70%, a 1ª condição (Depósito) é 70%, a 2ª (Boleto) é 30%
  const pctDepositoFromOff = hasCustomOff ? header.percentualNota! : (isDepositoEBoleto ? 70 : 70);
  const pctBoletoFromOff = Math.max(0, 100 - pctDepositoFromOff);

  const isProporcional = header.isEntradaProporcional !== false;
  const targetPctDeposito = header.percentualEntrada !== undefined
    ? header.percentualEntrada
    : pctDepositoFromOff;

  const valorEntrada = valorBaseMercadoria > 0
    ? (isProporcional
        ? Number((valorBaseMercadoria * (targetPctDeposito / 100)).toFixed(2))
        : Math.min(valorBaseMercadoria, Math.max(0, header.valorEntradaAVista || 0)))
    : 0;

  const depositoParcelas = Math.max(1, header.depositoParcelasCount || (currentPrazo === 'deposito_e_boleto' ? 2 : 1));
  const depositoPrazo = String(header.depositoPrazoDias || (currentPrazo === 'entrada_com_parcelamento' ? 'vista' : '30'));
  const valorPorParcelaDeposito = depositoParcelas > 0 ? (valorEntrada / depositoParcelas) : 0;

  const saldoParcelas = Math.max(1, header.saldoParcelasCount || 2);
  const saldoPrazo = String(header.saldoPrazoDias || '30');

  const baseReferenciaTotal = valorBaseMercadoria > 0 ? valorBaseMercadoria : 0;
  const saldoRestante = Math.max(0, baseReferenciaTotal - valorEntrada);
  const valorPorParcelaSaldo = (saldoParcelas > 0 && saldoRestante > 0) ? (saldoRestante / saldoParcelas) : 0;
  const baseReferenciaPercentual = valorBaseMercadoria > 0 ? valorBaseMercadoria : 0;

  // Sanitiza valorEntradaAVista se o pedido estiver com total de mercadorias zerado
  useEffect(() => {
    if (valorBaseMercadoria === 0 && header.valorEntradaAVista !== undefined && header.valorEntradaAVista > 0) {
      onChange({
        ...header,
        valorEntradaAVista: 0
      });
    }
  }, [valorBaseMercadoria, header.valorEntradaAVista]);

  // Se for pagamento combinado (Depósito + Boleto) e a condicaoPagamento estiver inconsistente/corrompida
  useEffect(() => {
    if (isDepositoEBoleto) {
      const isCorrupted = !header.condicaoPagamento || 
        !header.condicaoPagamento.includes('+') || 
        header.prazoDias !== 'deposito_e_boleto';
      if (isCorrupted) {
        const correctCond = formatPaymentConditionString(
          depositoParcelas + saldoParcelas,
          'deposito_e_boleto',
          valorEntrada,
          saldoParcelas,
          saldoPrazo,
          depositoParcelas,
          depositoPrazo,
          header.depositoFormaPagamento || 'Depósito',
          header.saldoFormaPagamento || 'Boleto'
        );
        if (header.condicaoPagamento !== correctCond || header.prazoDias !== 'deposito_e_boleto') {
          onChange({
            ...header,
            prazoDias: 'deposito_e_boleto',
            condicaoPagamento: correctCond
          });
        }
      }
    }
  }, [isDepositoEBoleto, header.condicaoPagamento, header.prazoDias, depositoParcelas, saldoParcelas, depositoPrazo, saldoPrazo, valorEntrada]);

  const handlePaymentParcelasChange = (newParcelas: number) => {
    const rawBase = header.dataEntregaPrevista || header.dataPedido || new Date().toISOString().split('T')[0];
    const baseDate = addDaysToDate(rawBase, 0);

    if (isEntradaMista) {
      const newCondString = formatPaymentConditionString(
        newParcelas, 
        'deposito_e_boleto', 
        valorEntrada, 
        saldoParcelas, 
        saldoPrazo, 
        depositoParcelas, 
        depositoPrazo,
        header.depositoFormaPagamento || 'Depósito',
        header.saldoFormaPagamento || 'Boleto'
      );
      onChange({
        ...header,
        prazoDias: 'deposito_e_boleto',
        parcelasCount: newParcelas,
        condicaoPagamento: newCondString,
        datasVencimentoPersonalizadas: undefined,
        valoresParcelasPersonalizados: undefined
      });
      return;
    }

    if (newParcelas <= 1) {
      if (currentPrazo === 'vista') {
        onChange({
          ...header,
          parcelasCount: 1,
          prazoDias: 'vista',
          condicaoPagamento: '100% À Vista (TED/PIX)',
          datasVencimentoPersonalizadas: { '1': baseDate },
          valoresParcelasPersonalizados: undefined
        });
      } else {
        onChange({
          ...header,
          parcelasCount: 1,
          prazoDias: '30',
          condicaoPagamento: '30 Dias',
          datasVencimentoPersonalizadas: { '1': addDaysToDate(baseDate, 30) },
          valoresParcelasPersonalizados: undefined
        });
      }
      return;
    }

    // Identificar a cadência e o início atual
    let detectedStep = 30;
    let detectedStart = 30;
    const condLower = (header.condicaoPagamento || '').toLowerCase();
    const currentPreset = QUICK_PAYMENT_PRESETS.find(
      (p) => p.conditionString.toLowerCase() === condLower || p.id === currentPrazo
    );

    if (currentPreset && currentPreset.daysOffsets && currentPreset.daysOffsets.length > 0) {
      detectedStart = currentPreset.daysOffsets[0];
      if (currentPreset.daysOffsets.length > 1) {
        detectedStep = currentPreset.daysOffsets[1] - currentPreset.daysOffsets[0];
      } else {
        detectedStep = currentPreset.daysOffsets[0];
      }
    } else if (condLower.startsWith('45') || condLower.includes('/45') || condLower.includes('45 a')) {
      detectedStart = 45;
      detectedStep = (condLower.includes('55') || condLower.includes('10d') || condLower.includes('10/10')) ? 10 : 15;
    } else if (condLower.includes('10/10') || condLower.includes('10d') || currentPrazo === '10') {
      detectedStart = 30;
      detectedStep = 10;
    } else if (condLower.includes('15/15') || condLower.includes('15d') || currentPrazo === '15') {
      detectedStart = 30;
      detectedStep = 15;
    } else if (condLower.includes('7/14') || condLower.includes('semanal') || currentPrazo === '7') {
      detectedStart = 7;
      detectedStep = 7;
    } else if (currentPrazo === '28') {
      detectedStart = 28;
      detectedStep = 7;
    } else if (currentPrazo === '21') {
      detectedStart = 21;
      detectedStep = 7;
    } else {
      detectedStart = 30;
      detectedStep = 30;
    }

    // Calcula os offsets para o número selecionado de parcelas
    let offsets: number[] = [];
    for (let i = 0; i < newParcelas; i++) {
      offsets.push(detectedStart + i * detectedStep);
    }

    // Verifica se os novos offsets batem perfeitamente com um preset pré-existente
    const matchingPreset = findMatchingPresetForParcelas(newParcelas, currentPrazo);
    const newPrazoId = matchingPreset ? matchingPreset.id : String(detectedStep);

    const newCondString = matchingPreset 
      ? matchingPreset.conditionString 
      : `${offsets.join('/')} Dias`;

    const newCustomDates: Record<string, string> = {};
    const finalOffsets = (matchingPreset && matchingPreset.daysOffsets) ? matchingPreset.daysOffsets : offsets;
    finalOffsets.forEach((days, idx) => {
      newCustomDates[String(idx + 1)] = addDaysToDate(baseDate, days);
    });

    onChange({
      ...header,
      parcelasCount: newParcelas,
      prazoDias: newPrazoId,
      condicaoPagamento: newCondString,
      datasVencimentoPersonalizadas: newCustomDates,
      valoresParcelasPersonalizados: undefined
    });
  };

  const handlePaymentPrazoChange = (newPrazo: string) => {
    if (newPrazo === 'deposito_e_boleto') {
      const pctDeposito = (header.percentualNota !== undefined && header.percentualNota > 0 && header.percentualNota < 100)
        ? header.percentualNota
        : 70;
      const pctBoleto = Math.max(0, 100 - pctDeposito);
      const initEntrada = valorBaseMercadoria > 0 ? Number((valorBaseMercadoria * (pctDeposito / 100)).toFixed(2)) : 0;
      const initDepParc = header.depositoParcelasCount || 2;
      const initDepPrazo = header.depositoPrazoDias || '30';
      const initSaldoParc = header.saldoParcelasCount || 2;
      const initSaldoPrazo = header.saldoPrazoDias || '30';
      const newCondString = formatPaymentConditionString(
        currentParcelas, 
        newPrazo, 
        initEntrada, 
        initSaldoParc, 
        initSaldoPrazo, 
        initDepParc, 
        initDepPrazo
      );
      onChange({
        ...header,
        formaPagamento: 'Boleto / Depósito',
        prazoDias: newPrazo,
        percentualEntrada: pctDeposito,
        isEntradaProporcional: true,
        valorEntradaAVista: initEntrada,
        depositoParcelasCount: initDepParc,
        depositoPrazoDias: initDepPrazo,
        saldoParcelasCount: initSaldoParc,
        saldoPrazoDias: initSaldoPrazo,
        condicaoPagamento: newCondString,
        datasVencimentoPersonalizadas: undefined,
        valoresParcelasPersonalizados: undefined
      });
      return;
    } 
    
    if (newPrazo === 'entrada_com_parcelamento') {
      const pctDeposito = (header.percentualNota !== undefined && header.percentualNota > 0 && header.percentualNota < 100)
        ? header.percentualNota
        : 70;
      const pctBoleto = Math.max(0, 100 - pctDeposito);
      const initEntrada = valorBaseMercadoria > 0 ? Number((valorBaseMercadoria * (pctDeposito / 100)).toFixed(2)) : 0;
      const initDepParc = 1;
      const initDepPrazo = 'vista';
      const initSaldoParc = header.saldoParcelasCount || 2;
      const initSaldoPrazo = header.saldoPrazoDias || '30';
      const newCondString = formatPaymentConditionString(
        currentParcelas, 
        newPrazo, 
        initEntrada, 
        initSaldoParc, 
        initSaldoPrazo, 
        initDepParc, 
        initDepPrazo
      );
      onChange({
        ...header,
        prazoDias: newPrazo,
        percentualEntrada: pctDeposito,
        isEntradaProporcional: true,
        valorEntradaAVista: initEntrada,
        depositoParcelasCount: initDepParc,
        depositoPrazoDias: initDepPrazo,
        saldoParcelasCount: initSaldoParc,
        saldoPrazoDias: initSaldoPrazo,
        condicaoPagamento: newCondString,
        datasVencimentoPersonalizadas: undefined,
        valoresParcelasPersonalizados: undefined
      });
      return;
    }

    if (newPrazo === '' || newPrazo === '0' || newPrazo.toLowerCase() === 'vista') {
      const newCondString = formatPaymentConditionString(1, 'vista');
      onChange({
        ...header,
        prazoDias: 'vista',
        parcelasCount: 1,
        condicaoPagamento: newCondString,
        datasVencimentoPersonalizadas: undefined,
        valoresParcelasPersonalizados: undefined
      });
      return;
    }

    if (newPrazo.includes('/')) {
      const parsed = parsePaymentConditionString(newPrazo);
      onChange({
        ...header,
        prazoDias: parsed.prazo,
        parcelasCount: parsed.parcelas,
        condicaoPagamento: newPrazo,
        datasVencimentoPersonalizadas: undefined,
        valoresParcelasPersonalizados: undefined
      });
      return;
    }

    const cleanNum = newPrazo.replace(/\D/g, '');
    const numDias = parseInt(cleanNum, 10);
    if (!isNaN(numDias) && numDias > 0) {
      const newCondString = formatPaymentConditionString(currentParcelas, numDias);
      onChange({
        ...header,
        prazoDias: String(numDias),
        parcelasCount: currentParcelas,
        condicaoPagamento: newCondString,
        datasVencimentoPersonalizadas: undefined,
        valoresParcelasPersonalizados: undefined
      });
    } else {
      onChange({
        ...header,
        prazoDias: cleanNum,
        datasVencimentoPersonalizadas: undefined,
        valoresParcelasPersonalizados: undefined
      });
    }
  };

  const handleEntradaChange = (val: number) => {
    const valFinal = valorBaseMercadoria > 0 ? Math.max(0, Math.min(valorBaseMercadoria, val)) : Math.max(0, val);
    const newCondString = formatPaymentConditionString(
      depositoParcelas + saldoParcelas, 
      'deposito_e_boleto', 
      valFinal, 
      saldoParcelas, 
      saldoPrazo, 
      depositoParcelas, 
      depositoPrazo,
      header.depositoFormaPagamento || 'Depósito',
      header.saldoFormaPagamento || 'Boleto'
    );
    onChange({
      ...header,
      prazoDias: 'deposito_e_boleto',
      valorEntradaAVista: valFinal,
      isEntradaProporcional: false,
      percentualEntrada: undefined,
      condicaoPagamento: newCondString
    });
  };

  const recalculateCombinedDates = (
    depParc: number,
    depPrazo: string,
    salParc: number,
    salPrazo: string
  ) => {
    const rawBase = header.dataEntregaPrevista || header.dataPedido || new Date().toISOString().split('T')[0];
    const baseDate = addDaysToDate(rawBase, 0);
    const rawOrderDate = header.dataPedido || new Date().toISOString().split('T')[0];
    const orderDate = addDaysToDate(rawOrderDate, 0);

    const newDates: Record<string, string> = {};

    // 1. Parcelas de Depósito / Entrada
    const matchedDepPreset = QUICK_PAYMENT_PRESETS.find(p => p.id === depPrazo || p.conditionString.toLowerCase() === depPrazo.toLowerCase());
    for (let d = 1; d <= depParc; d++) {
      if (depPrazo === 'vista') {
        newDates[String(d)] = addDaysToDate(orderDate, 0);
      } else if (matchedDepPreset && matchedDepPreset.daysOffsets && matchedDepPreset.daysOffsets[d - 1] !== undefined) {
        newDates[String(d)] = addDaysToDate(baseDate, matchedDepPreset.daysOffsets[d - 1]);
      } else {
        const interval = Number(depPrazo) || 30;
        newDates[String(d)] = addDaysToDate(baseDate, (depPrazo === '5' ? 5 : 10) + (d - 1) * interval);
      }
    }

    // 2. Parcelas do Saldo em Boleto
    const matchedSalPreset = QUICK_PAYMENT_PRESETS.find(p => p.id === salPrazo || p.conditionString.toLowerCase() === salPrazo.toLowerCase());
    for (let b = 1; b <= salParc; b++) {
      const numParcela = depParc + b;
      if (matchedSalPreset && matchedSalPreset.daysOffsets && matchedSalPreset.daysOffsets[b - 1] !== undefined) {
        newDates[String(numParcela)] = addDaysToDate(baseDate, matchedSalPreset.daysOffsets[b - 1]);
      } else {
        const interval = Number(salPrazo) || 30;
        if (depParc === 1 && depPrazo === 'vista') {
          newDates[String(numParcela)] = addDaysToDate(baseDate, (salPrazo === '5' ? 5 : 10) + (b - 1) * interval);
        } else if (depPrazo !== 'vista') {
          const lastDepDueDays = (matchedDepPreset && matchedDepPreset.daysOffsets && matchedDepPreset.daysOffsets.length > 0)
            ? matchedDepPreset.daysOffsets[matchedDepPreset.daysOffsets.length - 1]
            : ((depPrazo === '5' ? 5 : 10) + (depParc - 1) * (Number(depPrazo) || 30));
          newDates[String(numParcela)] = addDaysToDate(baseDate, lastDepDueDays + b * interval);
        } else {
          newDates[String(numParcela)] = addDaysToDate(baseDate, (salPrazo === '5' ? 5 : 10) + (b - 1) * interval);
        }
      }
    }

    return newDates;
  };

  const handleDepositoParcelasChange = (newDepParc: number) => {
    let newPrazo = depositoPrazo;
    const matchingPreset = findMatchingPresetForParcelas(newDepParc, depositoPrazo);
    if (matchingPreset) {
      newPrazo = matchingPreset.id;
    } else if (depositoPrazo === 'vista' && newDepParc > 1) {
      newPrazo = '30';
    }

    const newDates = recalculateCombinedDates(newDepParc, newPrazo, saldoParcelas, saldoPrazo);
    const newCondString = formatPaymentConditionString(
      newDepParc + saldoParcelas, 
      'deposito_e_boleto', 
      valorEntrada, 
      saldoParcelas, 
      saldoPrazo, 
      newDepParc, 
      newPrazo,
      header.depositoFormaPagamento || 'Depósito',
      header.saldoFormaPagamento || 'Boleto'
    );
    onChange({
      ...header,
      prazoDias: 'deposito_e_boleto',
      depositoParcelasCount: newDepParc,
      depositoPrazoDias: newPrazo,
      parcelasCount: newDepParc + saldoParcelas,
      condicaoPagamento: newCondString,
      datasVencimentoPersonalizadas: newDates
    });
  };

  const handleDepositoPrazoChange = (newDepPrazo: string) => {
    let newParc = depositoParcelas;
    const preset = QUICK_PAYMENT_PRESETS.find(p => p.id === newDepPrazo || p.conditionString.toLowerCase() === newDepPrazo.toLowerCase());
    if (preset) {
      newParc = preset.parcelas;
    } else if (newDepPrazo === 'vista') {
      newParc = 1;
    } else {
      const matching = findMatchingPresetForParcelas(newParc, newDepPrazo);
      if (matching) {
        newDepPrazo = matching.id;
        newParc = matching.parcelas;
      }
    }

    const newDates = recalculateCombinedDates(newParc, newDepPrazo, saldoParcelas, saldoPrazo);
    const newCondString = formatPaymentConditionString(
      newParc + saldoParcelas, 
      'deposito_e_boleto', 
      valorEntrada, 
      saldoParcelas, 
      saldoPrazo, 
      newParc, 
      newDepPrazo,
      header.depositoFormaPagamento || 'Depósito',
      header.saldoFormaPagamento || 'Boleto'
    );
    onChange({
      ...header,
      prazoDias: 'deposito_e_boleto',
      depositoParcelasCount: newParc,
      depositoPrazoDias: newDepPrazo,
      parcelasCount: newParc + saldoParcelas,
      condicaoPagamento: newCondString,
      datasVencimentoPersonalizadas: newDates
    });
  };

  const handleSaldoParcelasChange = (newSaldoParc: number) => {
    let newPrazo = saldoPrazo;
    const matchingPreset = findMatchingPresetForParcelas(newSaldoParc, saldoPrazo);
    if (matchingPreset) {
      newPrazo = matchingPreset.id;
    } else if (saldoPrazo === 'vista' && newSaldoParc > 1) {
      newPrazo = '30';
    }

    const newDates = recalculateCombinedDates(depositoParcelas, depositoPrazo, newSaldoParc, newPrazo);
    const newCondString = formatPaymentConditionString(
      depositoParcelas + newSaldoParc, 
      'deposito_e_boleto', 
      valorEntrada, 
      newSaldoParc, 
      newPrazo, 
      depositoParcelas, 
      depositoPrazo,
      header.depositoFormaPagamento || 'Depósito',
      header.saldoFormaPagamento || 'Boleto'
    );
    onChange({
      ...header,
      prazoDias: 'deposito_e_boleto',
      saldoParcelasCount: newSaldoParc,
      saldoPrazoDias: newPrazo,
      parcelasCount: depositoParcelas + newSaldoParc,
      condicaoPagamento: newCondString,
      datasVencimentoPersonalizadas: newDates
    });
  };

  const handleSaldoPrazoChange = (newSaldoPrazo: string) => {
    let newParc = saldoParcelas;
    const preset = QUICK_PAYMENT_PRESETS.find(p => p.id === newSaldoPrazo || p.conditionString.toLowerCase() === newSaldoPrazo.toLowerCase());
    if (preset) {
      newParc = preset.parcelas;
    } else if (newSaldoPrazo === 'vista') {
      newParc = 1;
    } else {
      const matching = findMatchingPresetForParcelas(newParc, newSaldoPrazo);
      if (matching) {
        newSaldoPrazo = matching.id;
        newParc = matching.parcelas;
      }
    }

    const newDates = recalculateCombinedDates(depositoParcelas, depositoPrazo, newParc, newSaldoPrazo);
    const newCondString = formatPaymentConditionString(
      depositoParcelas + newParc, 
      'deposito_e_boleto', 
      valorEntrada, 
      newParc, 
      newSaldoPrazo, 
      depositoParcelas, 
      depositoPrazo,
      header.depositoFormaPagamento || 'Depósito',
      header.saldoFormaPagamento || 'Boleto'
    );
    onChange({
      ...header,
      prazoDias: 'deposito_e_boleto',
      saldoParcelasCount: newParc,
      saldoPrazoDias: newSaldoPrazo,
      parcelasCount: depositoParcelas + newParc,
      condicaoPagamento: newCondString,
      datasVencimentoPersonalizadas: newDates
    });
  };

  const renderPeriodoOptions = (selectedVal: string, allowSpecialDivided: boolean = true) => (
    <>
      <optgroup label="⚡ Semanal & Ciclos de 7 em 7 Dias">
        <option value="preset:7_28">7/14/21/28 (4x)</option>
        <option value="preset:14_56">14/21/28/35/42/49/56 (7x)</option>
        <option value="preset:28_42">28/35/42 (3x)</option>
        <option value="preset:28_56">28/35/42/49/56 (5x)</option>
      </optgroup>

      <optgroup label="⚡ Modelos de 30 em 30 / Clássicos">
        <option value="preset:30_30">30 Dias (1x)</option>
        <option value="preset:30_60">30/60 (2x)</option>
        <option value="preset:30_90">30/90 (2x)</option>
        <option value="preset:30_60_90">30/60/90 (3x)</option>
        <option value="preset:30_120">30/60/90/120 (4x)</option>
        <option value="preset:30_150">30/60/90/120/150 (5x)</option>
      </optgroup>

      <optgroup label="⚡ Modelos de 15 em 15 Dias (Iniciando em 30)">
        <option value="preset:30_60_15d">30/45/60 (3x)</option>
        <option value="preset:15_90">30/45/60/75/90 (5x)</option>
        <option value="preset:15_120">30/45/60/75/90/105/120 (7x)</option>
        <option value="preset:15_150">30/45/60/75/90/105/120/135/150 (9x)</option>
      </optgroup>

      <optgroup label="⚡ Modelos de 10 em 10 Dias (Iniciando em 30)">
        <option value="preset:10_60">30/40/50/60 (4x)</option>
        <option value="preset:10_90">30/40/50/60/70/80/90 (7x)</option>
        <option value="preset:10_120">30/40/50/60/70/80/90/100/110/120 (10x)</option>
        <option value="preset:10_150">30/40/50/60/70/80/90/100/110/120/130/140/150 (13x)</option>
      </optgroup>

      <optgroup label="⚡ Modelos de 15 em 15 Dias (Iniciando em 45)">
        <option value="preset:45_90">45/60/75/90 (4x)</option>
        <option value="preset:45_120">45/60/75/90/105/120 (6x)</option>
        <option value="preset:45_150">45/60/75/90/105/120/135/150 (8x)</option>
      </optgroup>

      <optgroup label="⚡ Modelos de 10 em 10 Dias (Iniciando em 45)">
        <option value="preset:45_115">45/55/65/75/85/95/105/115 (8x)</option>
        <option value="preset:45_155">45/55/65/75/85/95/105/115/125/135/145/155 (12x)</option>
      </optgroup>

      <optgroup label="📅 Intervalos Regulares Fixos">
        <option value="5">A cada 5 dias (5/10/15...)</option>
        <option value="30">A cada 30 dias (30/60/90...)</option>
        <option value="28">A cada 28 dias (28/56/84...)</option>
        <option value="21">A cada 21 dias (21/42/63...)</option>
        <option value="15">A cada 15 dias (15/30/45...)</option>
        <option value="10">A cada 10 dias (10/20/30...)</option>
        <option value="7">A cada 7 dias (7/14/21...)</option>
      </optgroup>

      <optgroup label="💵 Modalidades">
        <option value="vista">100% À Vista Integral (TED / PIX)</option>
        {allowSpecialDivided && (
          <>
            <option value="deposito_e_boleto">🏦 Depósito Parcelado + 📄 Boleto Parcelado</option>
            <option value="entrada_com_parcelamento">Entrada À Vista + Saldo Parcelado</option>
          </>
        )}
      </optgroup>

      {!['30', '28', '21', '15', '10', '7', '5', 'vista', 'deposito_e_boleto', 'entrada_com_parcelamento'].includes(selectedVal) &&
       !selectedVal.startsWith('preset:') && selectedVal !== '' && (
        <option value={selectedVal}>
          A cada {selectedVal} dias
        </option>
      )}
    </>
  );

  const getDepositoPeriodoDropdownValue = () => {
    if (depositoPrazo === 'vista' || depositoPrazo === '0') return 'vista';
    const cleanPrazo = depositoPrazo.trim().toLowerCase().replace(/\s*dias$/i, '');
    let matched = QUICK_PAYMENT_PRESETS.find(
      (p) => p.id === depositoPrazo || p.conditionString.trim().toLowerCase().replace(/\s*dias$/i, '') === cleanPrazo
    );
    if (!matched) {
      matched = findMatchingPresetForParcelas(depositoParcelas, depositoPrazo);
    }
    if (matched) return `preset:${matched.id}`;
    if (['30', '28', '21', '15', '10', '7', '5'].includes(depositoPrazo)) return depositoPrazo;
    return depositoPrazo || 'vista';
  };

  const handleDepositoPeriodoSelect = (selectedVal: string) => {
    if (!selectedVal) return;
    if (selectedVal.startsWith('preset:')) {
      const presetId = selectedVal.replace('preset:', '');
      handleDepositoPrazoChange(presetId);
      return;
    }
    handleDepositoPrazoChange(selectedVal);
  };

  const getSaldoPeriodoDropdownValue = () => {
    if (saldoPrazo === 'vista' || saldoPrazo === '0') return 'vista';
    const cleanPrazo = saldoPrazo.trim().toLowerCase().replace(/\s*dias$/i, '');
    let matched = QUICK_PAYMENT_PRESETS.find(
      (p) => p.id === saldoPrazo || p.conditionString.trim().toLowerCase().replace(/\s*dias$/i, '') === cleanPrazo
    );
    if (!matched) {
      matched = findMatchingPresetForParcelas(saldoParcelas, saldoPrazo);
    }
    if (matched) return `preset:${matched.id}`;
    if (['30', '28', '21', '15', '10', '7', '5'].includes(saldoPrazo)) return saldoPrazo;
    return saldoPrazo || '30';
  };

  const handleSaldoPeriodoSelect = (selectedVal: string) => {
    if (!selectedVal) return;
    if (selectedVal.startsWith('preset:')) {
      const presetId = selectedVal.replace('preset:', '');
      handleSaldoPrazoChange(presetId);
      return;
    }
    handleSaldoPrazoChange(selectedVal);
  };

  const getPeriodoDropdownValue = () => {
    if (isEntradaMista) return currentPrazo;
    if (isVistaIntegral) return 'vista';

    // 1. Procura se a condição de pagamento atual bate com algum dos modelos pré-definidos
    if (header.condicaoPagamento) {
      const cleanHeaderCond = header.condicaoPagamento.trim().toLowerCase().replace(/\s*dias$/i, '');
      const matchedPreset = QUICK_PAYMENT_PRESETS.find((p) => {
        const cleanPresetCond = p.conditionString.trim().toLowerCase().replace(/\s*dias$/i, '');
        return cleanPresetCond === cleanHeaderCond || p.id === header.condicaoPagamento;
      });
      if (matchedPreset) return `preset:${matchedPreset.id}`;
    }

    // 2. Procura pelo ID do preset salvo no prazo
    const matchedPresetById = QUICK_PAYMENT_PRESETS.find((p) => p.id === currentPrazo);
    if (matchedPresetById) return `preset:${matchedPresetById.id}`;

    // 3. Procura por correspondência da quantidade de parcelas e cadência
    const matchedByParc = findMatchingPresetForParcelas(currentParcelas, currentPrazo);
    if (matchedByParc) return `preset:${matchedByParc.id}`;

    // 4. Intervalos clássicos numéricos
    if (['30', '28', '21', '15', '10', '7', '5'].includes(currentPrazo)) {
      return currentPrazo;
    }

    return currentPrazo || '30';
  };

  const handlePeriodoSelect = (selectedVal: string) => {
    if (!selectedVal) return;

    if (selectedVal.startsWith('preset:')) {
      const presetId = selectedVal.replace('preset:', '');
      const preset = QUICK_PAYMENT_PRESETS.find((p) => p.id === presetId);
      if (preset) {
        const baseDate = header.dataEntregaPrevista || header.dataPedido || new Date().toISOString().split('T')[0];
        const customDates: Record<string, string> = {};
        if (preset.daysOffsets) {
          preset.daysOffsets.forEach((days, idx) => {
            customDates[String(idx + 1)] = addDaysToDate(baseDate, days);
          });
        }

        onChange({
          ...header,
          condicaoPagamento: preset.conditionString,
          parcelasCount: preset.parcelas,
          prazoDias: preset.id,
          formaPagamento: preset.id === 'vista' ? 'Depósito' : (header.formaPagamento === 'Boleto / Depósito' ? 'Boleto' : (header.formaPagamento || 'Boleto')),
          valorEntradaAVista: undefined,
          depositoParcelasCount: undefined,
          depositoPrazoDias: undefined,
          saldoParcelasCount: undefined,
          saldoPrazoDias: undefined,
          datasVencimentoPersonalizadas: Object.keys(customDates).length > 0 ? customDates : undefined
        });
      }
      return;
    }

    if (selectedVal === 'vista') {
      handlePaymentPrazoChange('vista');
      return;
    }

    if (selectedVal === 'deposito_e_boleto' || selectedVal === 'entrada_com_parcelamento') {
      handlePaymentPrazoChange(selectedVal);
      return;
    }

    // Intervalos numéricos padrão (ex: 30, 28, 21, 15, 10, 7)
    const intervalNum = parseInt(selectedVal, 10);
    if (!isNaN(intervalNum) && intervalNum > 0) {
      const rawBase = header.dataEntregaPrevista || header.dataPedido || new Date().toISOString().split('T')[0];
      const baseDate = addDaysToDate(rawBase, 0);
      const count = Math.max(1, currentParcelas);
      const offsets: number[] = [];
      if (intervalNum === 10) {
        for (let i = 0; i < count; i++) offsets.push(30 + i * 10);
      } else if (intervalNum === 15) {
        for (let i = 0; i < count; i++) offsets.push(30 + i * 15);
      } else if (intervalNum === 7) {
        for (let i = 1; i <= count; i++) offsets.push(i * 7);
      } else {
        for (let i = 1; i <= count; i++) offsets.push(i * intervalNum);
      }

      const matchingPreset = QUICK_PAYMENT_PRESETS.find(
        (p) => p.parcelas === count &&
               p.daysOffsets.length === offsets.length &&
               p.daysOffsets.every((d, idx) => d === offsets[idx])
      );

      const newCondString = matchingPreset
        ? matchingPreset.conditionString
        : (count === 1 ? `${offsets[0]} Dias` : `${offsets.join('/')} Dias`);

      const customDates: Record<string, string> = {};
      offsets.forEach((days, idx) => {
        customDates[String(idx + 1)] = addDaysToDate(baseDate, days);
      });

      onChange({
        ...header,
        parcelasCount: count,
        prazoDias: selectedVal,
        condicaoPagamento: newCondString,
        datasVencimentoPersonalizadas: customDates
      });
      return;
    }

    handlePaymentPrazoChange(selectedVal);
  };

  const getSavedConditionDropdownValue = () => {
    if (header.condicaoPagamento) {
      const cleanHeaderCond = header.condicaoPagamento.trim().toLowerCase().replace(/\s*dias$/i, '');
      const matched = availableConditions.find((c) => {
        if (c.id === header.condicaoPagamento) return true;
        const cleanDesc = c.descricao.trim().toLowerCase().replace(/\s*dias$/i, '');
        return cleanDesc === cleanHeaderCond;
      });
      if (matched) return matched.id;
    }
    return '';
  };

  const handleApplySavedConditionById = (condId: string) => {
    if (!condId) return;
    const cond = availableConditions.find((c) => c.id === condId);
    if (cond) {
      handleApplyPaymentCondition(cond);
    }
  };

  const handleToggleSplitPayment = () => {
    if (isEntradaMista) {
      const fallbackPrazo = '30';
      const fallbackParc = 3;
      const newCondString = formatPaymentConditionString(fallbackParc, fallbackPrazo);
      onChange({
        ...header,
        formaPagamento: 'Boleto',
        prazoDias: fallbackPrazo,
        parcelasCount: fallbackParc,
        valorEntradaAVista: undefined,
        percentualEntrada: undefined,
        isEntradaProporcional: undefined,
        depositoFormaPagamento: undefined,
        depositoParcelasCount: undefined,
        depositoPrazoDias: undefined,
        saldoFormaPagamento: undefined,
        saldoParcelasCount: undefined,
        saldoPrazoDias: undefined,
        condicaoPagamento: newCondString,
        datasVencimentoPersonalizadas: undefined
      });
    } else {
      handlePaymentPrazoChange('deposito_e_boleto');
    }
  };

  // Percentual de OFF para cálculo e exibição
  const currentOffPct = (header.percentualNota !== undefined && header.percentualNota > 0 && header.percentualNota < 100)
    ? header.percentualNota
    : (supplierOff < 100
        ? supplierOff
        : (header.percentualNota || 70));

  const handleSyncWithOff = (invertSplit: boolean = false) => {
    const rawOff = Math.max(0, Math.min(100, Number(currentOffPct) || 70));
    if (rawOff <= 0) return;
    // Ponto 1: Padrão: 1ª Condição (Depósito) = rawOff%, 2ª Condição (Boleto) = (100 - rawOff)%
    // Invertido: 1ª Condição (Depósito) = (100 - rawOff)%, 2ª Condição (Boleto) = rawOff%
    const pctDeposito = invertSplit ? (100 - rawOff) : rawOff;
    const pctBoleto = 100 - pctDeposito;

    // Base de cálculo: usa estritamente o valor real das mercadorias do pedido (sem inventar base de 1.000)
    const baseParaCalculo = valorBaseMercadoria > 0 ? valorBaseMercadoria : 0;
    const newEntrada = baseParaCalculo > 0 ? Number((baseParaCalculo * (pctDeposito / 100)).toFixed(2)) : 0;
    const newSaldo = Math.max(0, Number((baseParaCalculo - newEntrada).toFixed(2)));

    // Recalcular cronograma completo de datas de vencimento
    const newCustomDates = recalculateCombinedDates(depositoParcelas, depositoPrazo, saldoParcelas, saldoPrazo);

    const newCondString = formatPaymentConditionString(
      depositoParcelas + saldoParcelas, 
      'deposito_e_boleto', 
      newEntrada, 
      saldoParcelas, 
      saldoPrazo, 
      depositoParcelas, 
      depositoPrazo,
      header.depositoFormaPagamento || 'Depósito',
      header.saldoFormaPagamento || 'Boleto'
    );

    // Ponto 4: O percentual informado no OFF (header.percentualNota) NÃO deve ser alterado por nenhuma circunstância!
    onChange({
      ...header,
      prazoDias: 'deposito_e_boleto',
      percentualEntrada: pctDeposito,
      isEntradaProporcional: true,
      valorEntradaAVista: newEntrada,
      condicaoPagamento: newCondString,
      datasVencimentoPersonalizadas: newCustomDates,
      valoresParcelasPersonalizados: undefined
    });

    const successMsg = baseParaCalculo > 0
      ? `✨ Sincronizado: ${pctDeposito}% Depósito (R$ ${newEntrada.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}) + ${pctBoleto}% Boleto (R$ ${newSaldo.toLocaleString('pt-BR', { minimumFractionDigits: 2 })})`
      : `✨ Proporção ajustada: ${pctDeposito}% Depósito + ${pctBoleto}% Boleto`;
    setSyncFeedback({ message: successMsg, type: 'success' });
    showToast?.(successMsg, 'success');
    setTimeout(() => setSyncFeedback(null), 5000);
  };

  // Previsão dinâmica das datas das parcelas a partir da data de entrega da mercadoria
  const rawBase = header.dataEntregaPrevista || header.dataPedido || new Date().toISOString().split('T')[0];
  const baseDate = addDaysToDate(rawBase, 0);
  const rawOrderDate = header.dataPedido || new Date().toISOString().split('T')[0];
  const orderDate = addDaysToDate(rawOrderDate, 0);
  const customDates = header.datasVencimentoPersonalizadas;
  const customValues = header.valoresParcelasPersonalizados;

  const previewInstallments = isEntradaMista
    ? [
        // 1. Parcelas de Depósito / PIX / 1ª Condição
        ...Array.from({ length: depositoParcelas }, (_, idx) => {
          const d = idx + 1;
          let defaultDate = '';
          const matchedPreset = QUICK_PAYMENT_PRESETS.find((p) => p.id === depositoPrazo || p.conditionString.toLowerCase() === depositoPrazo.toLowerCase());
          if (depositoPrazo === 'vista') {
            defaultDate = addDaysToDate(orderDate, 0);
          } else if (matchedPreset && matchedPreset.daysOffsets && matchedPreset.daysOffsets[idx] !== undefined) {
            defaultDate = addDaysToDate(baseDate, matchedPreset.daysOffsets[idx]);
          } else {
            const interval = Number(depositoPrazo) || 30;
            const dueDays = (depositoPrazo === '5' ? 5 : 10) + (d - 1) * interval;
            defaultDate = addDaysToDate(baseDate, dueDays);
          }
          const rawCustom = customDates?.[String(d)];
          const customDate = rawCustom ? addDaysToDate(rawCustom, 0) : undefined;
          const labelForma = header.depositoFormaPagamento || 'Depósito';
          const customVal = customValues?.[String(d)];
          return {
            numeroParcela: d,
            rotulo: (depositoParcelas === 1 && depositoPrazo === 'vista') 
              ? `Entrada (${labelForma})` 
              : `${d}º ${labelForma}`,
            dataVencimento: customDate || defaultDate,
            valor: customVal !== undefined ? customVal : valorPorParcelaDeposito,
            isEntrada: true,
            metodoPagamento: labelForma,
            isFrete: false
          };
        }),
        // 2. Parcelas do Saldo em Boleto / 2ª Condição
        ...Array.from({ length: saldoParcelas }, (_, idx) => {
          const b = idx + 1;
          const numeroParcela = depositoParcelas + b;
          let defaultDate = '';
          const matchedPreset = QUICK_PAYMENT_PRESETS.find((p) => p.id === saldoPrazo || p.conditionString.toLowerCase() === saldoPrazo.toLowerCase());
          if (matchedPreset && matchedPreset.daysOffsets && matchedPreset.daysOffsets[idx] !== undefined) {
            defaultDate = addDaysToDate(baseDate, matchedPreset.daysOffsets[idx]);
          } else {
            const interval = Number(saldoPrazo) || 30;
            if (depositoParcelas === 1 && depositoPrazo === 'vista') {
              defaultDate = addDaysToDate(baseDate, (saldoPrazo === '5' ? 5 : 10) + (b - 1) * interval);
            } else if (depositoPrazo !== 'vista') {
              const matchedDep = QUICK_PAYMENT_PRESETS.find((p) => p.id === depositoPrazo || p.conditionString.toLowerCase() === depositoPrazo.toLowerCase());
              const lastDepDueDays = (matchedDep && matchedDep.daysOffsets && matchedDep.daysOffsets.length > 0)
                ? matchedDep.daysOffsets[matchedDep.daysOffsets.length - 1]
                : ((depositoPrazo === '5' ? 5 : 10) + (depositoParcelas - 1) * (Number(depositoPrazo) || 30));
              defaultDate = addDaysToDate(baseDate, lastDepDueDays + b * interval);
            } else {
              defaultDate = addDaysToDate(baseDate, (saldoPrazo === '5' ? 5 : 10) + (b - 1) * interval);
            }
          }
          const rawCustom = customDates?.[String(numeroParcela)];
          const customDate = rawCustom ? addDaysToDate(rawCustom, 0) : undefined;
          const labelForma = header.saldoFormaPagamento || 'Boleto';
          const customVal = customValues?.[String(numeroParcela)];
          return {
            numeroParcela,
            rotulo: `${b}º ${labelForma} Saldo`,
            dataVencimento: customDate || defaultDate,
            valor: customVal !== undefined ? customVal : valorPorParcelaSaldo,
            isEntrada: false,
            metodoPagamento: labelForma,
            isFrete: false
          };
        })
      ]
    : Array.from({ length: currentParcelas }, (_, idx) => {
        const num = idx + 1;
        const interval = Number(currentPrazo) || 30;
        const matchedPreset = QUICK_PAYMENT_PRESETS.find(
          (p) => p.conditionString.toLowerCase() === (header.condicaoPagamento || '').toLowerCase() || p.id === currentPrazo
        );
        const defaultOffset = (matchedPreset && matchedPreset.daysOffsets && matchedPreset.daysOffsets[idx] !== undefined)
          ? matchedPreset.daysOffsets[idx]
          : (10 + (num - 1) * interval);
        const defaultDate = addDaysToDate(baseDate, defaultOffset);
        const rawCustom = customDates?.[String(num)];
        const customDate = rawCustom ? addDaysToDate(rawCustom, 0) : undefined;

        const baseVal = currentParcelas > 0 ? Number((valorBaseMercadoria / currentParcelas).toFixed(2)) : valorBaseMercadoria;
        const remVal = currentParcelas > 0 ? Number((valorBaseMercadoria - baseVal * currentParcelas).toFixed(2)) : 0;
        const defaultProportionalVal = num === 1 ? Number((baseVal + remVal).toFixed(2)) : baseVal;
        const customVal = customValues?.[String(num)];

        return {
          numeroParcela: num,
          rotulo: `${num}ª Parcela`,
          dataVencimento: customDate || defaultDate,
          valor: customVal !== undefined ? customVal : defaultProportionalVal,
          isEntrada: false,
          metodoPagamento: header.formaPagamento || 'Boleto',
          isFrete: false
        };
      });

  // Previsão do Boleto de Frete (10 dias após a entrega)
  if (valorFreteNum > 0) {
    const defaultDateFrete = addDaysToDate(baseDate, 10);
    const freteNum = previewInstallments.length + 1;
    const rawFreteCustom = customDates?.['frete'] || customDates?.[String(freteNum)];
    const customDateFrete = rawFreteCustom ? addDaysToDate(rawFreteCustom, 0) : undefined;
    const customFreteVal = customValues?.['frete'] || customValues?.[String(freteNum)];
    previewInstallments.push({
      numeroParcela: freteNum,
      rotulo: 'Boleto Frete (10d)',
      dataVencimento: customDateFrete || defaultDateFrete,
      valor: customFreteVal !== undefined ? customFreteVal : valorFreteNum,
      isEntrada: false,
      metodoPagamento: 'Boleto',
      isFrete: true
    });
  }

  const hasCustomDates = Boolean(customDates && Object.keys(customDates).length > 0);
  const hasCustomValues = Boolean(customValues && Object.keys(customValues).length > 0);

  const sumMercadoriasPreview = useMemo(() => {
    return previewInstallments
      .filter((i) => !i.isFrete)
      .reduce((acc, curr) => acc + (Number(curr.valor) || 0), 0);
  }, [previewInstallments]);

  const divergenciaMercadorias = useMemo(() => {
    if (valorBaseMercadoria <= 0 || sumMercadoriasPreview <= 0) return 0;
    const diff = Number((sumMercadoriasPreview - valorBaseMercadoria).toFixed(2));
    return Math.abs(diff) > 0.5 ? diff : 0;
  }, [sumMercadoriasPreview, valorBaseMercadoria]);

  // Altera a data de uma parcela e ajusta em cascata as parcelas subsequentes da mesma condição
  const handleInstallmentDateChange = (numeroParcela: number, newDate: string, isFrete: boolean) => {
    if (!newDate) return;

    const isoNewDate = toIsoDate(newDate);

    const currentMap: Record<string, string> = {};
    previewInstallments.forEach(item => {
      const key = item.isFrete ? 'frete' : String(item.numeroParcela);
      currentMap[key] = toIsoDate(item.dataVencimento);
    });

    const targetKey = isFrete ? 'frete' : String(numeroParcela);
    const oldDate = currentMap[targetKey];
    if (!oldDate || oldDate === isoNewDate) return;

    const diffDays = getDaysDifference(oldDate, isoNewDate);

    const updatedCustomDates: Record<string, string> = {
      ...(header.datasVencimentoPersonalizadas || {}),
      ...currentMap
    };

    updatedCustomDates[targetKey] = isoNewDate;

    // Se NÃO for frete, ajusta automaticamente todas as parcelas seguintes da mesma condição
    if (!isFrete) {
      const targetInst = previewInstallments.find(i => !i.isFrete && i.numeroParcela === numeroParcela);
      const isTargetEntrada = targetInst ? Boolean(targetInst.isEntrada) : false;

      previewInstallments.forEach(item => {
        if (!item.isFrete && item.numeroParcela > numeroParcela) {
          const isSameGroup = !isEntradaMista || (Boolean(item.isEntrada) === isTargetEntrada);
          if (isSameGroup) {
            const key = String(item.numeroParcela);
            const curD = currentMap[key] || toIsoDate(item.dataVencimento);
            updatedCustomDates[key] = addDaysToDate(curD, diffDays);
          }
        }
      });
    }

    onChange({
      ...header,
      datasVencimentoPersonalizadas: updatedCustomDates
    });
  };

  const handleResetDates = () => {
    onChange({
      ...header,
      datasVencimentoPersonalizadas: undefined
    });
  };

  // ⚡ Ajuste Inteligente de Valores por Condição:
  // Ponto 2: cada condição de pagamento é individual (ajuste na condição 1 não afeta a condição 2, e vice-versa)
  // Ponto 5: o valor das parcelas tem como referência o valor da respectiva condição
  const handleAutoAdjustParcelaValue = (targetKey: string, newValor: number) => {
    const isFreteKey = targetKey === 'frete' || previewInstallments.find(i => (i as any).isFrete && String(i.numeroParcela) === targetKey);
    if (isFreteKey) {
      const safeVal = Math.max(0, newValor);
      onChange({
        ...header,
        valorFrete: safeVal,
        valorFreteGlobal: safeVal,
        valoresParcelasPersonalizados: {
          ...(header.valoresParcelasPersonalizados || {}),
          frete: safeVal
        }
      });
      return;
    }

    if (valorBaseMercadoria <= 0) {
      onChange({
        ...header,
        valoresParcelasPersonalizados: {
          ...(header.valoresParcelasPersonalizados || {}),
          [targetKey]: Math.max(0, newValor)
        }
      });
      return;
    }

    // Identifica se a parcela alvo pertence à 1ª Condição (Depósito / Entrada) ou à 2ª Condição (Saldo Boleto)
    const targetInst = previewInstallments.find(i => !i.isFrete && String(i.numeroParcela) === targetKey);
    const isGrupoEntrada = targetInst ? Boolean(targetInst.isEntrada) : false;

    // Se for condição combinada/mista, isola estritamente as parcelas do grupo da condição alvo
    const groupInstallments = isEntradaMista
      ? previewInstallments.filter(i => !i.isFrete && (isGrupoEntrada ? Boolean(i.isEntrada) : !i.isEntrada))
      : previewInstallments.filter(i => !i.isFrete);

    // Base de valor: EXCLUSIVAMENTE o valor da condição à qual a parcela pertence
    const baseGroupValor = isEntradaMista
      ? (isGrupoEntrada ? valorEntrada : saldoRestante)
      : valorBaseMercadoria;

    if (groupInstallments.length <= 1) {
      onChange({
        ...header,
        valoresParcelasPersonalizados: {
          ...(header.valoresParcelasPersonalizados || {}),
          [targetKey]: Math.max(0, newValor)
        }
      });
      return;
    }

    const groupKeys = groupInstallments.map(i => String(i.numeroParcela));
    const nextCustomValues: Record<string, number> = { ...(header.valoresParcelasPersonalizados || {}) };

    let finalVal = Math.max(0, newValor);
    if (baseGroupValor > 0 && finalVal > baseGroupValor) {
      finalVal = baseGroupValor;
    }
    nextCustomValues[targetKey] = finalVal;

    // Detecta parcelas automáticas que ainda podem absorver o saldo DENTRO DESTE GRUPO ESPECÍFICO
    let unlocked = groupKeys.filter(k => k !== targetKey && header.valoresParcelasPersonalizados?.[k] === undefined);
    if (unlocked.length === 0) {
      unlocked = groupKeys.filter(k => k !== targetKey);
    }

    const totalCentavos = Math.round(baseGroupValor * 100);
    let lockedSumCentavos = 0;
    groupKeys.forEach(k => {
      if (!unlocked.includes(k)) {
        lockedSumCentavos += Math.round((nextCustomValues[k] || 0) * 100);
      }
    });

    const remainingCentavos = Math.max(0, totalCentavos - lockedSumCentavos);
    const baseCentavos = Math.floor(remainingCentavos / unlocked.length);
    const restoCentavos = remainingCentavos - (baseCentavos * unlocked.length);

    unlocked.forEach((uKey, pos) => {
      const centavos = (pos === 0) ? (baseCentavos + restoCentavos) : baseCentavos;
      nextCustomValues[uKey] = centavos / 100;
    });

    // Ponto 2 e 5: Salva sem tocar nas parcelas do outro grupo!
    onChange({
      ...header,
      valoresParcelasPersonalizados: nextCustomValues
    });
  };

  const handleResetParcelasValores = () => {
    setEditingParcelasMap({});
    onChange({
      ...header,
      valoresParcelasPersonalizados: undefined
    });
  };

  // Quando o usuário seleciona um fornecedor no autocomplete
  const handleSelectSupplier = (supplier: Supplier) => {
    const supCond = supplier.condicaoPagamentoPadrao || header.condicaoPagamento;
    const supParsed = parsePaymentConditionString(supCond);

    onChange({
      ...header,
      fornecedor: supplier.razaoSocial,
      supplierId: supplier.id,
      vendedor: supplier.vendedorPadrao || header.vendedor,
      contatoVendedor: supplier.contatoVendedor || header.contatoVendedor,
      condicaoPagamento: supCond,
      parcelasCount: supParsed.parcelas,
      prazoDias: supParsed.prazo,
      aliquotaSt: supplier.aliquotaStPadrao || 0,
      percentualDescontoOff: 0,
      percentualNota: supplier.percentualNotaPadrao !== undefined ? supplier.percentualNotaPadrao : (header.percentualNota ?? 100),
      observacoesDescarga: header.observacoesDescarga || header.observacoes || '',
      observacoes: header.observacoes || header.observacoesDescarga || ''
    });
    setIsDropdownOpen(false);
  };

  // Filtrar fornecedores para a lista suspensa
  const filteredSuppliers = useMemo(() => {
    const query = supplierFilterText.trim().toLowerCase();
    if (!query) {
      // Se não há termo de busca no dropdown, lista todos os fornecedores com o selecionado em primeiro
      return [...suppliers].sort((a, b) => {
        if (a.id === header.supplierId) return -1;
        if (b.id === header.supplierId) return 1;
        return a.razaoSocial.localeCompare(b.razaoSocial);
      });
    }

    const cleanQuery = query.replace(/\D/g, '');
    return suppliers.filter(s =>
      s.razaoSocial.toLowerCase().includes(query) ||
      (s.nomeFantasia && s.nomeFantasia.toLowerCase().includes(query)) ||
      (cleanQuery && s.cnpj && s.cnpj.replace(/\D/g, '').includes(cleanQuery)) ||
      (s.vendedorPadrao && s.vendedorPadrao.toLowerCase().includes(query))
    );
  }, [suppliers, supplierFilterText, header.supplierId]);

  return (
    <div className="bg-white dark:bg-slate-800/90 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-xs mb-6 overflow-hidden transition-all">
      
      {/* Header bar: ÚNICO local onde a informação de ST é exibida */}
      <div 
        onClick={() => setIsExpanded(!isExpanded)}
        className="px-5 py-3.5 bg-slate-50/70 dark:bg-slate-800/50 border-b border-slate-200/70 dark:border-slate-700/70 flex items-center justify-between cursor-pointer select-none hover:bg-slate-100/50 dark:hover:bg-slate-700/30 transition"
      >
        <div className="flex items-center gap-3">
          <div className="p-1.5 rounded-lg bg-emerald-100 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-300">
            <Building2 className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-bold text-slate-800 dark:text-white">
                {header.fornecedor || 'Fornecedor não informado'}
              </span>

              {/* Badge de Pedido Padrão se existir */}
              {hasSupplierTemplate && (
                <span 
                  onClick={(e) => {
                    e.stopPropagation();
                    if (onLoadSupplierTemplate) onLoadSupplierTemplate(currentSupplier?.id);
                  }}
                  className="text-xs px-2.5 py-0.5 rounded-full font-extrabold bg-indigo-100 text-indigo-900 dark:bg-indigo-950 dark:text-indigo-300 border border-indigo-300 dark:border-indigo-800 shadow-xs flex items-center gap-1 cursor-pointer hover:bg-indigo-200 dark:hover:bg-indigo-900 transition"
                  title="Clique para carregar o Pedido Padrão deste fornecedor"
                >
                  <Sparkles className="w-3 h-3 text-indigo-600" />
                  Compra Padrão ({supplierTemplateItemsCount} itens)
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 text-xs font-medium">
          <span>{isExpanded ? 'Recolher' : 'Expandir'}</span>
          {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </div>
      </div>

      {/* Formulário limpo e harmoniosamente distribuído */}
      {isExpanded && (
        <div className="p-5 space-y-4">
          
          {/* SEÇÃO 1: DADOS DO PEDIDO & FORNECEDOR (Grid de 4 colunas alinhadas) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            
            {/* 1. Nº Pedido */}
            {/* 1. Nº Pedido */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                  <Hash className="w-3.5 h-3.5 text-slate-400" />
                  Nº Pedido / Cotação
                </label>
                {duplicateOrderConflict && (
                  <span className="text-[10px] font-bold text-rose-600 dark:text-rose-400 uppercase tracking-wider animate-pulse">
                    ⚠️ Duplicado!
                  </span>
                )}
              </div>
              <input
                type="text"
                disabled={isLocked}
                value={header.numeroPedido}
                onChange={(e) => handleFieldChange('numeroPedido', e.target.value)}
                className={`w-full px-3 py-2 text-xs rounded-lg border font-mono font-bold transition-colors outline-hidden ${
                  isLocked
                    ? 'border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-500 cursor-not-allowed'
                    : duplicateOrderConflict
                      ? 'border-rose-500 dark:border-rose-500 ring-2 ring-rose-500/20 text-rose-700 dark:text-rose-300 bg-rose-50/50 dark:bg-rose-950/20'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:ring-2 focus:ring-emerald-500'
                }`}
                placeholder="Ex: PED-0001"
              />
              {duplicateOrderConflict && (
                <div className="mt-1 space-y-1">
                  <p className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 flex items-start gap-1 leading-tight">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-rose-500" />
                    <span>Já existe no pedido de <b>{duplicateOrderConflict.header.fornecedor || 'outro fornecedor'}</b>. Números devem ser únicos!</span>
                  </p>
                  {!isLocked && (
                    <button
                      type="button"
                      onClick={handleApplyNextOrderNumber}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-100 hover:bg-emerald-200 dark:bg-emerald-950/80 dark:hover:bg-emerald-900 px-2 py-1 rounded-md border border-emerald-300 dark:border-emerald-700 transition cursor-pointer shadow-2xs"
                      title="Preencher com o próximo número sequencial livre disponível no banco"
                    >
                      <Zap className="w-3 h-3 text-emerald-600 dark:text-emerald-400 fill-emerald-500" />
                      Usar Próximo Livre
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* 2. Fornecedor (Ocupa 2 colunas) */}
            <div className="sm:col-span-2 relative" ref={dropdownRef}>
              <div className="flex items-center justify-between mb-1 gap-2 flex-wrap">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5 text-emerald-500" />
                  Fornecedor (Razão Social / Nome)
                </label>

                <div className="flex items-center gap-1.5 flex-wrap">
                  {/* Botão Salvar como Pedido Padrão */}
                  {onSaveAsSupplierTemplate && currentSupplier && !isLocked && (
                    <button
                      type="button"
                      onClick={onSaveAsSupplierTemplate}
                      className="text-[11px] font-bold text-amber-700 dark:text-amber-300 hover:text-amber-900 bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/80 dark:hover:bg-amber-900 px-2 py-0.5 rounded-md border border-amber-200 dark:border-amber-800 transition flex items-center gap-1 cursor-pointer"
                      title="Salvar a lista atual de itens e negociação como a Compra Padrão deste fornecedor"
                    >
                      <Star className="w-3 h-3 text-amber-500 fill-amber-400" />
                      Salvar como Padrão
                    </button>
                  )}
                </div>
              </div>

              <div className="relative">
                <input
                  type="text"
                  disabled={isLocked}
                  value={header.fornecedor}
                  onChange={(e) => {
                    handleFieldChange('fornecedor', e.target.value);
                    setIsDropdownOpen(true);
                  }}
                  onFocus={() => {
                    if (!isLocked) setIsDropdownOpen(true);
                  }}
                  onClick={() => {
                    if (!isLocked) setIsDropdownOpen(true);
                  }}
                  className={`w-full pl-3 pr-16 py-2 text-xs rounded-lg border outline-hidden font-medium ${
                    isLocked
                      ? 'border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-500 cursor-not-allowed'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:ring-2 focus:ring-emerald-500'
                  }`}
                  placeholder="Selecione ou digite o fornecedor..."
                />
                
                <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
                  {header.fornecedor && !isLocked && (
                    <button
                      type="button"
                      onClick={() => {
                        onChange({
                          ...header,
                          fornecedor: '',
                          supplierId: undefined
                        });
                        setSupplierFilterText('');
                        setIsDropdownOpen(true);
                      }}
                      className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded cursor-pointer"
                      title="Limpar seleção do fornecedor"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {!isLocked && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsDropdownOpen(prev => !prev);
                        setSupplierFilterText('');
                      }}
                      className="p-1 text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 rounded cursor-pointer transition"
                      title={isDropdownOpen ? "Fechar lista de fornecedores" : "Abrir lista de fornecedores"}
                    >
                      {isDropdownOpen ? <ChevronUp className="w-4 h-4 text-emerald-500" /> : <ChevronDown className="w-4 h-4" />}
                    </button>
                  )}
                </div>
              </div>

              {/* Dropdown Suggestions List (Abre ao clicar ou focar) */}
              {isDropdownOpen && !isLocked && (
                <div className="absolute left-0 right-0 top-full mt-1.5 bg-white dark:bg-slate-800 rounded-xl shadow-2xl border border-slate-200 dark:border-slate-700 max-h-80 overflow-hidden z-50 animate-in fade-in slide-in-from-top-2 duration-150 flex flex-col">
                  {/* Barra de Pesquisa Dentro do Dropdown */}
                  <div className="p-2.5 bg-slate-50 dark:bg-slate-900/90 border-b border-slate-100 dark:border-slate-700/60 sticky top-0 z-10 backdrop-blur-xs">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={supplierFilterText}
                        onChange={(e) => setSupplierFilterText(e.target.value)}
                        placeholder="Pesquisar fornecedor por nome, fantasia ou CNPJ..."
                        className="w-full pl-8 pr-7 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white outline-hidden focus:ring-2 focus:ring-emerald-500 font-normal"
                        autoFocus
                      />
                      {supplierFilterText && (
                        <button
                          type="button"
                          onClick={() => setSupplierFilterText('')}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                    <div className="flex items-center justify-between text-[10px] font-bold text-slate-400 uppercase tracking-wider mt-1.5 px-0.5">
                      <span>Fornecedores Cadastrados ({filteredSuppliers.length})</span>
                      {header.supplierId && (
                        <span className="text-emerald-600 dark:text-emerald-400 font-semibold lowercase">
                          selecionado no topo
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Lista com Rolagem */}
                  <div className="overflow-y-auto divide-y divide-slate-100 dark:divide-slate-700/50 flex-1 max-h-60">
                    {filteredSuppliers.length > 0 ? (
                      filteredSuppliers.map(sup => {
                        const isSelected = currentSupplier?.id === sup.id || header.supplierId === sup.id;

                        return (
                          <div
                            key={sup.id}
                            onClick={() => {
                              handleSelectSupplier(sup);
                              setSupplierFilterText('');
                            }}
                            className={`px-3.5 py-2.5 hover:bg-emerald-50/80 dark:hover:bg-slate-700/70 cursor-pointer transition flex items-center justify-between gap-3 ${
                              isSelected ? 'bg-emerald-50/70 dark:bg-emerald-950/40 border-l-4 border-emerald-500' : ''
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-xs font-bold text-slate-900 dark:text-white">
                                  {sup.razaoSocial}
                                </span>
                                {sup.nomeFantasia && sup.nomeFantasia !== sup.razaoSocial && (
                                  <span className="text-[10px] text-slate-500 dark:text-slate-400 font-medium">
                                    ({sup.nomeFantasia})
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] text-slate-400 flex items-center gap-2 mt-0.5 font-mono flex-wrap">
                                {sup.cnpj && <span>CNPJ: {sup.cnpj}</span>}
                                {sup.vendedorPadrao && <span>• Vendedor: {sup.vendedorPadrao}</span>}
                                {sup.condicaoPagamentoPadrao && <span>• {sup.condicaoPagamentoPadrao}</span>}
                              </div>
                            </div>
                            {isSelected && (
                              <div className="w-5 h-5 rounded-full bg-emerald-500 text-white flex items-center justify-center shrink-0">
                                <Check className="w-3 h-3" />
                              </div>
                            )}
                          </div>
                        );
                      })
                    ) : (
                      <div className="p-4 text-center text-xs text-slate-400">
                        Nenhum fornecedor encontrado para "{supplierFilterText}".
                      </div>
                    )}
                  </div>

                  {/* Rodapé: Botão Cadastrar Fornecedor */}
                  <div className="p-2.5 bg-slate-50 dark:bg-slate-900/80 flex items-center justify-between border-t border-slate-100 dark:border-slate-700/60 sticky bottom-0">
                    <button
                      type="button"
                      onClick={() => {
                        setIsDropdownOpen(false);
                        onOpenSupplierModal(null);
                      }}
                      className="text-xs font-bold text-emerald-600 dark:text-emerald-400 hover:text-emerald-700 dark:hover:text-emerald-300 flex items-center gap-1.5 cursor-pointer px-2 py-1 bg-emerald-50 dark:bg-emerald-950/60 rounded-lg border border-emerald-200 dark:border-emerald-800/80 transition"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Cadastrar Novo Fornecedor
                    </button>
                    <span className="text-[10px] text-slate-400">Clique para selecionar</span>
                  </div>
                </div>
              )}
            </div>

            {/* 3. OFF % */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                OFF %
              </label>
              <div className="relative">
                <input
                  type="number"
                  disabled={isLocked}
                  step="0.1"
                  min="0"
                  max="100"
                  value={header.percentualNota === 0 ? '' : (header.percentualNota !== undefined ? header.percentualNota : 100)}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => handleFieldChange('percentualNota', parseFloat(e.target.value) || 0)}
                  className={`w-full px-3 py-2 text-xs rounded-lg border outline-hidden font-bold pr-8 font-mono ${
                    isLocked
                      ? 'border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-500 cursor-not-allowed'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:ring-2 focus:ring-emerald-500'
                  }`}
                  placeholder="100"
                />
                <span className="absolute right-3 top-2 text-xs font-bold text-slate-400 pointer-events-none">
                  %
                </span>
              </div>
            </div>

            {/* 4. Vendedor */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1 flex items-center gap-1.5">
                <User className="w-3.5 h-3.5 text-slate-400" />
                Vendedor / Representante
              </label>
              <input
                type="text"
                disabled={isLocked}
                value={header.vendedor}
                onChange={(e) => handleFieldChange('vendedor', e.target.value)}
                className={`w-full px-3 py-2 text-xs rounded-lg border outline-hidden ${
                  isLocked
                    ? 'border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-500 cursor-not-allowed'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:ring-2 focus:ring-emerald-500'
                }`}
                placeholder="Roberto Lima"
              />
            </div>

            {/* 5. Contato Vendedor */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Telefone / WhatsApp / E-mail
              </label>
              <input
                type="text"
                disabled={isLocked}
                value={header.contatoVendedor?.includes('@') ? header.contatoVendedor : maskPhone(header.contatoVendedor || '')}
                onChange={(e) => {
                  const val = e.target.value;
                  handleFieldChange('contatoVendedor', val.includes('@') ? val : maskPhone(val));
                }}
                className={`w-full px-3 py-2 text-xs rounded-lg border outline-hidden font-mono ${
                  isLocked
                    ? 'border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-500 cursor-not-allowed'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:ring-2 focus:ring-emerald-500'
                }`}
              />
            </div>

            {/* 6. Data do Pedido */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-slate-400" />
                Data do pedido
              </label>
              <div className="relative flex items-center">
                <input
                  type="text"
                  disabled={isLocked}
                  value={toBrDate(header.dataPedido || header.dataEmissao || new Date().toISOString().split('T')[0])}
                  onChange={(e) => handleFieldChange('dataPedido', maskDate(e.target.value))}
                  placeholder="DD/MM/AAAA"
                  maxLength={10}
                  className={`w-full px-3 py-2 pr-8 text-xs rounded-lg border outline-hidden font-mono font-medium ${
                    isLocked
                      ? 'border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-500 cursor-not-allowed'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:ring-2 focus:ring-emerald-500'
                  }`}
                />
                {!isLocked && (
                  <input
                    type="date"
                    value={toIsoDate(header.dataPedido || header.dataEmissao || new Date().toISOString().split('T')[0])}
                    onChange={(e) => handleFieldChange('dataPedido', toBrDate(e.target.value))}
                    className="absolute right-1 w-7 h-7 opacity-0 cursor-pointer z-10"
                    tabIndex={-1}
                    title="Selecionar no calendário"
                  />
                )}
                <Calendar className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 pointer-events-none" />
              </div>
            </div>

            {/* 7. Data Entrega Prevista (EDITÁVEL ATÉ O RECEBIMENTO FÍSICO) */}
            <div>
              <div className="flex items-center justify-between mb-1 gap-1 flex-wrap">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                  <Truck className="w-3.5 h-3.5 text-slate-400" />
                  Previsão de Entrega
                </label>
                {isDeliveryDateEditable && isLocked && (
                  <span className="text-[10px] text-emerald-700 dark:text-emerald-300 font-bold bg-emerald-50 dark:bg-emerald-950/70 px-1.5 py-0.2 rounded border border-emerald-300 dark:border-emerald-700">
                    Editável até o recebimento
                  </span>
                )}
                {isReceiptConfirmed && (
                  <span className="text-[10px] text-slate-500 dark:text-slate-400 font-medium">
                    Recebido em {toBrDate(header.dataRecebimentoMatriz)}
                  </span>
                )}
              </div>
              <div className="relative flex items-center">
                <input
                  type="text"
                  disabled={!isDeliveryDateEditable}
                  value={toBrDate(header.dataEntregaPrevista)}
                  onChange={(e) => handleFieldChange('dataEntregaPrevista', maskDate(e.target.value))}
                  placeholder="DD/MM/AAAA"
                  maxLength={10}
                  className={`w-full px-3 py-2 pr-8 text-xs rounded-lg border outline-hidden font-mono font-medium transition-all ${
                    !isDeliveryDateEditable
                      ? 'border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-500 cursor-not-allowed'
                      : isLocked
                        ? 'border-emerald-500 dark:border-emerald-500 bg-emerald-50/20 dark:bg-emerald-950/20 text-slate-900 dark:text-white ring-1 ring-emerald-500/30 focus:ring-2 focus:ring-emerald-500 font-bold shadow-2xs'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:ring-2 focus:ring-emerald-500'
                  }`}
                  title={!isDeliveryDateEditable ? 'Data fixada após confirmação do recebimento físico na Matriz' : 'Alterar previsão de entrega do pedido'}
                />
                {isDeliveryDateEditable && (
                  <input
                    type="date"
                    value={toIsoDate(header.dataEntregaPrevista)}
                    onChange={(e) => handleFieldChange('dataEntregaPrevista', toBrDate(e.target.value))}
                    className="absolute right-1 w-7 h-7 opacity-0 cursor-pointer z-10"
                    tabIndex={-1}
                    title="Selecionar no calendário"
                  />
                )}
                <Calendar className={`w-3.5 h-3.5 absolute right-2.5 pointer-events-none ${isDeliveryDateEditable ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400 dark:text-slate-600'}`} />
              </div>
            </div>

          </div>

          {/* SEÇÃO 2: CONDIÇÕES COMERCIAIS, PAGAMENTO & BOLETOS (Card Destacado com Validação de Limite) */}
          {(() => {
            const isTransferencia = header.supplierId === 'cd_matriz' || 
              header.condicaoPagamento?.toLowerCase().includes('transferência') ||
              header.fornecedor?.toLowerCase().includes('transferência') ||
              String(header.numeroPedido || '').startsWith('CD-') ||
              String(header.id || '').startsWith('order_transf_cd_');

            if (isTransferencia) {
              return (
                <div className="p-4 rounded-2xl border bg-emerald-50/60 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800/60 shadow-2xs">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                      <ArrowRightLeft className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-bold text-slate-900 dark:text-white">
                          Transferência Interna Entre Filiais (CD Matriz ➔ Lojas)
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-100 dark:bg-emerald-900/80 text-emerald-800 dark:text-emerald-300">
                          Sem Emissão de Boletos
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        Este romaneio refere-se a uma movimentação de estoque própria do CD. Não gera contas a pagar, parcelas ou títulos bancários a fornecedores.
                      </p>
                    </div>
                  </div>
                </div>
              );
            }

            const LIMITE_MAXIMO_BOLETO = 9999;
            const valorMaximoBoletoCalculado = isEntradaMista ? valorPorParcelaSaldo : (valorTotalPedido > 0 && currentParcelas > 0 ? (valorTotalPedido / currentParcelas) : 0);

            const renderInstallmentItem = (inst: any) => {
              const isFreteItem = Boolean(inst.isFrete);
              const isEntradaItem = Boolean(inst.isEntrada);
              const metodo = inst.metodoPagamento || (isEntradaItem ? 'Depósito' : isFreteItem ? 'Boleto' : 'Boleto');
              const isDeposito = metodo === 'Depósito' || isEntradaItem;
              const targetKey = isFreteItem ? 'frete' : String(inst.numeroParcela);
              const isManual = header.valoresParcelasPersonalizados?.[targetKey] !== undefined;

              const isEditing = targetKey in editingParcelasMap;
              const displayVal = isEditing
                ? editingParcelasMap[targetKey]
                : (inst.valor > 0 ? formatCurrency(inst.valor, false) : '');

              return (
                <div 
                  key={targetKey}
                  className={`p-2 rounded-xl border text-xs flex flex-col gap-1.5 shadow-2xs transition-all ${
                    isFreteItem
                      ? 'bg-sky-50/70 dark:bg-sky-950/40 border-sky-300/80 dark:border-sky-800'
                      : isDeposito
                      ? 'bg-indigo-50/70 dark:bg-indigo-950/40 border-indigo-300/80 dark:border-indigo-800'
                      : (inst.valor > LIMITE_MAXIMO_BOLETO)
                      ? 'bg-rose-50/70 dark:bg-rose-950/40 border-rose-300/80 dark:border-rose-800'
                      : 'bg-emerald-50/60 dark:bg-emerald-950/40 border-emerald-300/80 dark:border-emerald-800'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="font-bold shrink-0 flex items-center gap-1 text-[11px] truncate">
                      <span>{isFreteItem ? '🚚' : isDeposito ? '🏦' : '📄'}</span>
                      <span className={isFreteItem ? 'text-sky-900 dark:text-sky-200' : isDeposito ? 'text-indigo-950 dark:text-indigo-200' : 'text-emerald-950 dark:text-emerald-200'}>
                        {inst.rotulo}
                      </span>
                    </span>

                    <div className="flex items-center gap-1 shrink-0">
                      {isManual ? (
                        <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                          Manual
                        </span>
                      ) : (
                        <span className="text-[9px] font-medium px-1.5 py-0.2 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                          Auto
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5 items-center">
                    {/* Campo de valor da parcela com auto-ajuste inteligente */}
                    <div className="relative">
                      <span className="absolute left-2 top-1 text-[10px] font-bold opacity-60">R$</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        placeholder="0,00"
                        disabled={isLocked}
                        value={displayVal}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.currentTarget.blur();
                            return;
                          }
                          if (e.key === '.') {
                            e.preventDefault();
                            const target = e.currentTarget;
                            const currentVal = target.value;
                            if (!currentVal.includes(',')) {
                              const selStart = target.selectionStart ?? currentVal.length;
                              const selEnd = target.selectionEnd ?? currentVal.length;
                              const newVal = currentVal.slice(0, selStart) + ',' + currentVal.slice(selEnd);
                              const { formatted } = handleCurrencyInput(newVal, false);
                              setEditingParcelasMap(prev => ({ ...prev, [targetKey]: formatted }));
                            }
                            return;
                          }
                        }}
                        onFocus={(e) => {
                          setEditingParcelasMap(prev => ({
                            ...prev,
                            [targetKey]: inst.valor > 0 ? formatCurrency(inst.valor, false) : ''
                          }));
                          e.target.select();
                        }}
                        onBlur={(e) => {
                          setEditingParcelasMap(prev => {
                            const next = { ...prev };
                            delete next[targetKey];
                            return next;
                          });
                          const parsedVal = parseFloat((e.target.value || '').replace(/\./g, '').replace(',', '.')) || 0;
                          handleAutoAdjustParcelaValue(targetKey, parsedVal);
                        }}
                        onChange={(e) => {
                          const { formatted } = handleCurrencyInput(e.target.value, false);
                          setEditingParcelasMap(prev => ({ ...prev, [targetKey]: formatted }));
                        }}
                        className={`w-full pl-6 pr-1.5 py-1 rounded-lg border font-mono font-bold text-xs transition-colors focus:outline-hidden focus:ring-2 ${
                          isLocked
                            ? 'bg-slate-100 dark:bg-slate-800 text-slate-400 cursor-not-allowed border-slate-200 dark:border-slate-700'
                            : isFreteItem
                            ? 'bg-white dark:bg-slate-900 border-sky-300 dark:border-sky-800 text-sky-950 dark:text-sky-100 focus:ring-sky-500'
                            : isDeposito
                            ? 'bg-white dark:bg-slate-900 border-indigo-300 dark:border-indigo-800 text-indigo-950 dark:text-indigo-100 focus:ring-indigo-500'
                            : inst.valor > LIMITE_MAXIMO_BOLETO
                            ? 'bg-white dark:bg-slate-900 border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 focus:ring-rose-500'
                            : 'bg-white dark:bg-slate-900 border-emerald-300 dark:border-emerald-800 text-emerald-950 dark:text-emerald-100 focus:ring-emerald-500'
                        }`}
                        title="Digite o valor desta parcela (as demais parcelas se ajustam automaticamente)"
                      />
                    </div>

                    {/* Campo de data editável */}
                    <div className="flex items-center gap-1 bg-white dark:bg-slate-900 px-1.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-emerald-500 focus-within:border-emerald-500 focus-within:ring-1 focus-within:ring-emerald-500 transition shadow-2xs">
                      <Calendar className="w-3 h-3 text-slate-400 shrink-0 pointer-events-none" />
                      <input
                        type="date"
                        disabled={!isPaymentDatesEditable}
                        value={toIsoDate(inst.dataVencimento)}
                        onChange={(e) => handleInstallmentDateChange(inst.numeroParcela, e.target.value, Boolean(isFreteItem))}
                        className={`bg-transparent text-slate-800 dark:text-slate-200 font-mono text-[10px] font-bold outline-hidden w-full ${
                          !isPaymentDatesEditable ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
                        }`}
                        title={isPaymentDatesEditable ? "Clique para alterar livremente o vencimento" : "Vencimento da parcela"}
                      />
                    </div>
                  </div>
                </div>
              );
            };

            const renderInstallmentCardsGroup = (items: typeof previewInstallments, labelTitle?: string, customGridClass?: string) => {
              if (!items || items.length === 0) return null;
              return (
                <div className="mt-2.5 pt-2 border-t border-slate-200/80 dark:border-slate-800">
                  {labelTitle && (
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 mb-1.5 flex items-center justify-between flex-wrap gap-2">
                      <div className="flex items-center gap-1.5">
                        <Clock className="w-3 h-3 text-emerald-500" />
                        <span>{labelTitle}</span>
                      </div>
                    </div>
                  )}
                  <div className={customGridClass || "grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2"}>
                    {items.map(renderInstallmentItem)}
                  </div>
                </div>
              );
            };
            
            return (
              <fieldset 
                disabled={isLocked && !isPaymentDatesEditable} 
                className={(isLocked && !isPaymentDatesEditable) ? 'opacity-85 pointer-events-none select-none border-none p-0 m-0' : 'border-none p-0 m-0'}
              >
                <div className={`p-4 rounded-2xl border transition-all ${
                  divergenciaMercadorias !== 0
                    ? 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-400 dark:border-amber-800 shadow-md ring-1 ring-amber-400/40'
                    : (valorMaximoBoletoCalculado > LIMITE_MAXIMO_BOLETO) 
                    ? 'bg-rose-50/60 dark:bg-rose-950/30 border-rose-300 dark:border-rose-800/80 shadow-xs' 
                    : 'bg-slate-50 dark:bg-slate-800/80 border-slate-200/90 dark:border-slate-700'
                }`}>
                  {divergenciaMercadorias !== 0 && (
                    <div className="mb-3.5 p-3 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-900 dark:text-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
                      <div className="flex items-start sm:items-center gap-2.5">
                        <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
                        <div className="text-xs">
                          <span className="font-bold">Aviso de Auditoria Financeira:</span>
                          <span className="ml-1 text-slate-800 dark:text-slate-200">
                            A soma das parcelas de produtos (<strong>R$ {sumMercadoriasPreview.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</strong>)
                            está {divergenciaMercadorias > 0 ? `R$ ${Math.abs(divergenciaMercadorias).toLocaleString('pt-BR', { minimumFractionDigits: 2 })} acima` : `R$ ${Math.abs(divergenciaMercadorias).toLocaleString('pt-BR', { minimumFractionDigits: 2 })} abaixo`} do valor total do pedido (<strong>R$ {valorBaseMercadoria.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</strong>).
                          </span>
                        </div>
                      </div>
                      {isPaymentDatesEditable && (
                        <button
                          type="button"
                          onClick={handleResetParcelasValores}
                          className="px-3 py-1.5 text-xs font-bold rounded-lg bg-amber-600 hover:bg-amber-700 text-white shadow-2xs shrink-0 flex items-center gap-1.5 transition self-start sm:self-auto cursor-pointer"
                          title="Dividir e recalibrar parcelas para bater exatamente com o valor total"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Recalibrar Valores</span>
                        </button>
                      )}
                    </div>
                  )}

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 mb-3.5">
                  <div className="flex items-center gap-2">
                    <div className="w-6 h-6 rounded-md bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                      <CreditCard className="w-3.5 h-3.5" />
                    </div>
                    <span className="text-xs font-bold text-slate-900 dark:text-white">
                      Condições Comerciais & Prazos de Pagamento
                    </span>
                  </div>

                  {/* Indicador de Limite de Boleto, Botões de Reset e Gestão de Condições */}
                  <div className="flex items-center gap-2 flex-wrap">
                    {hasCustomValues && isPaymentDatesEditable && (
                      <button
                        type="button"
                        onClick={handleResetParcelasValores}
                        className="px-2.5 py-1 rounded-xl text-xs font-bold bg-amber-50 dark:bg-amber-950/60 hover:bg-amber-100 text-amber-700 dark:text-amber-300 border border-amber-300/80 dark:border-amber-800 shadow-2xs flex items-center gap-1 transition cursor-pointer"
                        title="Redistribui o valor de referência igualmente entre as parcelas de cada condição"
                      >
                        <Repeat className="w-3.5 h-3.5 text-amber-500" />
                        <span>Dividir valores igualmente</span>
                      </button>
                    )}
                    {hasCustomDates && isPaymentDatesEditable && (
                      <button
                        type="button"
                        onClick={handleResetDates}
                        className="px-2.5 py-1 rounded-xl text-xs font-bold bg-amber-50 dark:bg-amber-950/60 hover:bg-amber-100 text-amber-700 dark:text-amber-300 border border-amber-300/80 dark:border-amber-800 shadow-2xs flex items-center gap-1 transition cursor-pointer"
                        title="Restaurar datas automáticas calculadas pelo intervalo selecionado"
                      >
                        <RotateCcw className="w-3.5 h-3.5 text-amber-500" />
                        <span>Redefinir prazos</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setIsPaymentCondModalOpen(true)}
                      className="px-2.5 py-1 rounded-xl text-xs font-bold bg-white dark:bg-slate-900 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-300/80 dark:border-emerald-800 shadow-2xs flex items-center gap-1.5 transition cursor-pointer"
                      title="Gerenciar Condições de Pagamento"
                    >
                      <CreditCard className="w-3.5 h-3.5 text-emerald-500" />
                      <span>Condições de Pagamento</span>
                      {availableConditions.length > 0 && (
                        <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 font-extrabold">
                          {availableConditions.length}
                        </span>
                      )}
                    </button>

                    {valorTotalPedido > 0 && (
                      <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-100/80 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300 border border-emerald-300/80 dark:border-emerald-800 flex items-center gap-1.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                        <span>Boleto: R$ {valorMaximoBoletoCalculado.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (≤ R$ 9.999)</span>
                      </span>
                    )}
                  </div>
                </div>

                {/* BANNER DE GOVERNANÇA FINANCEIRA: DIVERGÊNCIA DE RECEBIMENTO NA DOCA */}
                {header.possuiDivergenciaFaturamento && (
                  <div className={`mb-4 p-3.5 rounded-2xl border transition-all ${
                    !header.divergenciaResolvida
                      ? 'bg-amber-50/90 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800/80 shadow-xs'
                      : 'bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-800/80 shadow-2xs'
                  }`}>
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-start gap-2.5">
                        <div className={`p-1.5 rounded-xl shrink-0 mt-0.5 ${
                          !header.divergenciaResolvida
                            ? 'bg-amber-100 dark:bg-amber-900/60 text-amber-700 dark:text-amber-300'
                            : 'bg-emerald-100 dark:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300'
                        }`}>
                          {!header.divergenciaResolvida ? (
                            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                          ) : (
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                          )}
                        </div>
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-black text-slate-900 dark:text-white">
                              {!header.divergenciaResolvida
                                ? '⚠️ Divergência de Recebimento Detectada na Doca'
                                : '✓ Divergência de Recebimento Homologada pelo Financeiro'}
                            </span>
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                              !header.divergenciaResolvida
                                ? 'bg-amber-200/80 text-amber-900 dark:bg-amber-900 dark:text-amber-200'
                                : 'bg-emerald-200/80 text-emerald-900 dark:bg-emerald-900 dark:text-emerald-200'
                            }`}>
                              {!header.divergenciaResolvida ? 'Ação Financeira Necessária' : 'Boletos Conciliados'}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                            {!header.divergenciaResolvida
                              ? 'A conferência física da doca apontou entrega com itens em falta/ruptura. A Nota Fiscal faturou a menor. Escolha como conciliar os boletos antes de liberar para o Contas a Pagar:'
                              : `Boletos alinhados com a entrega física (${header.tipoResolucaoDivergencia === 'manual' ? 'Ajuste Manual' : 'Rebalanceamento Automático'}). Pronto para faturamento.`}
                          </p>
                        </div>
                      </div>

                      {/* Botões de Ação do Financeiro */}
                      <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto flex-wrap">
                        {!header.divergenciaResolvida ? (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                handleResetParcelasValores();
                                onChange({
                                  ...header,
                                  divergenciaResolvida: true,
                                  tipoResolucaoDivergencia: 'automatica',
                                  dataResolucaoDivergencia: new Date().toISOString()
                                });
                                if (showToast) {
                                  showToast('Boletos rebalanceados automaticamente com sucesso!', 'success');
                                }
                              }}
                              className="px-3 py-1.5 rounded-xl text-xs font-extrabold text-white bg-amber-600 hover:bg-amber-700 shadow-xs transition flex items-center gap-1.5 cursor-pointer active:scale-98"
                              title="Recalcula e divide o total recebido igualmente entre todas as parcelas"
                            >
                              <Sparkles className="w-3.5 h-3.5" />
                              <span>Rebalancear Automaticamente</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onChange({
                                  ...header,
                                  divergenciaResolvida: true,
                                  tipoResolucaoDivergencia: 'manual',
                                  dataResolucaoDivergencia: new Date().toISOString()
                                });
                                if (showToast) {
                                  showToast('Modo de ajuste manual confirmado. Ajuste os valores desejados abaixo.', 'info');
                                }
                              }}
                              className="px-3 py-1.5 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 hover:bg-slate-50 dark:hover:bg-slate-700 transition flex items-center gap-1.5 cursor-pointer"
                              title="Permite editar os valores e centavos de cada parcela manualmente"
                            >
                              <Edit3 className="w-3.5 h-3.5 text-slate-500" />
                              <span>Ajustar Manualmente</span>
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              onChange({
                                ...header,
                                divergenciaResolvida: false,
                                tipoResolucaoDivergencia: undefined
                              });
                            }}
                            className="px-2.5 py-1 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 transition flex items-center gap-1 cursor-pointer"
                            title="Reabrir divergência para revisar ou alterar valores"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>Reabrir Conferência</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* BARRA: CONDIÇÃO SALVA NO BANCO DE DADOS */}
                <div className="p-2.5 mb-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xs flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                  <div className="flex items-center gap-2 shrink-0">
                    <BookmarkCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                      Condição Salva (BD):
                    </span>
                  </div>

                  <div className="flex-1">
                    <select
                      value={getSavedConditionDropdownValue()}
                      onChange={(e) => handleApplySavedConditionById(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white font-bold focus:ring-2 focus:ring-emerald-500 outline-hidden cursor-pointer shadow-2xs"
                    >
                      <option value="">-- Selecione uma Condição Salva no Banco --</option>
                      {availableConditions.map((cond) => (
                        <option key={cond.id} value={cond.id}>
                          {cond.descricao} {cond.qtdParcelas ? `(${cond.qtdParcelas}x)` : ''} {cond.especie ? `• ${cond.especie}` : ''} {cond.banco ? `• ${cond.banco}` : ''} {cond.padrao ? '⭐ (Padrão)' : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* CONFIGURAÇÃO DE PAGAMENTO: MODO ÚNICO OU DUAS LINHAS COMBINADAS */}
                {!isEntradaMista ? (
                  <>
                    {/* LINHA DE CONDIÇÃO ÚNICA DE PAGAMENTO */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 mb-3.5">
                      {/* 1. Forma de Pagamento */}
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1 flex items-center justify-between">
                          <span>1. Forma de Pagamento</span>
                        </label>
                        <select
                          value={header.formaPagamento || 'Boleto'}
                          onChange={(e) => handleFieldChange('formaPagamento', e.target.value)}
                          className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:ring-2 focus:ring-emerald-500 outline-hidden font-bold cursor-pointer shadow-2xs"
                        >
                          {FORMA_PAGAMENTO_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* 2. Coluna de Períodos (Modelos Pré-definidos & Intervalos) */}
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1 flex items-center justify-between">
                          <span>2. Período / Prazos</span>
                          {header.condicaoPagamento && (
                            <span className="text-[10px] font-mono font-bold text-emerald-600 dark:text-emerald-400 truncate max-w-[160px]">
                              {header.condicaoPagamento}
                            </span>
                          )}
                        </label>
                        <select
                          value={getPeriodoDropdownValue()}
                          onChange={(e) => handlePeriodoSelect(e.target.value)}
                          className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:ring-2 focus:ring-emerald-500 outline-hidden font-bold cursor-pointer shadow-2xs"
                        >
                          {renderPeriodoOptions(getPeriodoDropdownValue(), true)}
                        </select>
                      </div>

                      {/* 3. Quantidade de Parcelas */}
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1 flex items-center justify-between">
                          <span>3. Qtd Parcelas</span>
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={120}
                          step={1}
                          disabled={isVistaIntegral}
                          value={
                            isVistaIntegral
                              ? 1
                              : (editingParcelasInput !== null
                                  ? editingParcelasInput
                                  : (currentParcelas > 0 ? currentParcelas : ''))
                          }
                          onFocus={(e) => {
                            if (!isVistaIntegral) {
                              setEditingParcelasInput(currentParcelas > 0 ? String(currentParcelas) : '');
                              e.target.select();
                            }
                          }}
                          onChange={(e) => {
                            const raw = e.target.value;
                            setEditingParcelasInput(raw);
                            const parsed = parseInt(raw, 10);
                            if (!isNaN(parsed) && parsed >= 1) {
                              handlePaymentParcelasChange(Math.min(120, parsed));
                            }
                          }}
                          onBlur={() => {
                            setEditingParcelasInput(null);
                            if (!currentParcelas || currentParcelas < 1) {
                              handlePaymentParcelasChange(1);
                            }
                          }}
                          className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-mono font-bold focus:ring-2 focus:ring-emerald-500 outline-hidden shadow-2xs disabled:opacity-60 disabled:cursor-not-allowed"
                        />
                      </div>
                    </div>

                    {/* BOTÃO PARA ADICIONAR FORMA DE PAGAMENTO */}
                    <div className="flex items-center gap-2 mb-2">
                      <button
                        type="button"
                        onClick={handleToggleSplitPayment}
                        className="px-3 py-1.5 text-xs rounded-xl font-bold transition-all shadow-2xs flex items-center justify-center gap-1.5 cursor-pointer bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100 dark:hover:bg-emerald-900/50"
                        title="Adicionar forma de pagamento e desdobrar as condições"
                      >
                        <Plus className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span>Adicionar forma de pagamento</span>
                      </button>
                    </div>

                    {/* PREVISÃO DAS PARCELAS DA CONDIÇÃO ÚNICA (DIRETAMENTE ABAIXO DE SUA CONDIÇÃO) */}
                    {renderInstallmentCardsGroup(
                      previewInstallments.filter(inst => !inst.isFrete),
                      `Previsão das Parcelas (${previewInstallments.filter(inst => !inst.isFrete).length}x):`
                    )}
                  </>
                ) : (
                  /* MODO DUAS CONDIÇÕES / LINHAS COMBINADAS */
                  <div className="mb-3.5 p-3 rounded-2xl border border-indigo-200/80 dark:border-indigo-800/60 bg-gradient-to-br from-indigo-50/40 via-white to-emerald-50/30 dark:from-indigo-950/20 dark:via-slate-900/40 dark:to-emerald-950/10 space-y-3 shadow-xs">
                    {/* BARRA SUPERIOR DE SINCRONIZAÇÃO E CONTROLE */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-indigo-100 dark:border-indigo-900/40">
                      <div className="flex items-center gap-2">
                        <span className="p-1 rounded-lg bg-indigo-600 text-white shadow-xs">
                          <Sparkles className="w-3.5 h-3.5" />
                        </span>
                        <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                          Condições Combinadas (1ª e 2ª Forma de Pagamento)
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <button
                          type="button"
                          onClick={() => handleSyncWithOff(false)}
                          className="px-2.5 py-1 text-xs rounded-lg font-bold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 cursor-pointer shadow-2xs flex items-center gap-1 transition-all"
                          title={`Calcular divisão do pedido aplicando ${currentOffPct}% para Depósito (1ª Condição) e ${100 - currentOffPct}% para Boleto (2ª Condição)`}
                        >
                          <Sparkles className="w-3 h-3 text-amber-500" />
                          <span>Sincronizar OFF ({currentOffPct}%)</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSyncWithOff(true)}
                          className="px-2.5 py-1 text-xs rounded-lg font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer shadow-2xs flex items-center gap-1 transition-all"
                          title={`Inverter proporção: ${100 - currentOffPct}% para Depósito e ${currentOffPct}% para Boleto`}
                        >
                          <ArrowRightLeft className="w-3 h-3 text-slate-500 dark:text-slate-400" />
                          <span>Inverter</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleToggleSplitPayment}
                          className="px-2.5 py-1 text-xs rounded-lg font-bold bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 hover:bg-rose-100 dark:hover:bg-rose-900/60 cursor-pointer shadow-2xs flex items-center gap-1 transition-all"
                          title="Remover a 2ª forma de pagamento e voltar para forma única"
                        >
                          <span>Remover 2ª Forma</span>
                        </button>
                      </div>
                    </div>

                    {/* LINHA 1 (1ª FORMA / DEPÓSITO / ENTRADA) */}
                    <div className="p-2.5 rounded-xl bg-white/90 dark:bg-slate-900/90 border border-indigo-200/80 dark:border-indigo-800/60 shadow-2xs">
                      <div className="text-[10px] font-bold text-indigo-700 dark:text-indigo-300 mb-1.5 flex items-center justify-between">
                        <span className="flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full bg-indigo-500 inline-block"></span>
                          1ª Condição: Depósito / Entrada
                        </span>
                        <span className="font-mono text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950 px-1.5 py-0.5 rounded border border-indigo-200 dark:border-indigo-900">
                          {isProporcional ? targetPctDeposito : (baseReferenciaPercentual > 0 ? ((valorEntrada / baseReferenciaPercentual) * 100).toFixed(0) : 0)}% do Pedido
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                        {/* 1. Forma */}
                        <div>
                          <label className="block text-[10px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                            Forma de Pagamento
                          </label>
                          <select
                            value={header.depositoFormaPagamento || 'Depósito'}
                            onChange={(e) => handleFieldChange('depositoFormaPagamento', e.target.value)}
                            className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-bold cursor-pointer"
                          >
                            <option value="Depósito">Depósito / PIX</option>
                            <option value="Boleto">Boleto</option>
                            <option value="Cheque">Cheque</option>
                          </select>
                        </div>

                        {/* 2. Período / Prazos */}
                        <div>
                          <label className="block text-[10px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                            Período / Prazos
                          </label>
                          <select
                            value={getDepositoPeriodoDropdownValue()}
                            onChange={(e) => handleDepositoPeriodoSelect(e.target.value)}
                            className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-bold cursor-pointer"
                          >
                            {renderPeriodoOptions(getDepositoPeriodoDropdownValue(), false)}
                          </select>
                        </div>

                        {/* 3. Qtd Parcelas */}
                        <div>
                          <label className="block text-[10px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                            Qtd Parcelas
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={120}
                            step={1}
                            value={
                              editingDepositoParcelasInput !== null
                                ? editingDepositoParcelasInput
                                : (depositoParcelas > 0 ? depositoParcelas : '')
                            }
                            onFocus={(e) => {
                              setEditingDepositoParcelasInput(depositoParcelas > 0 ? String(depositoParcelas) : '');
                              e.target.select();
                            }}
                            onChange={(e) => {
                              const raw = e.target.value;
                              setEditingDepositoParcelasInput(raw);
                              const parsed = parseInt(raw, 10);
                              if (!isNaN(parsed) && parsed >= 1) {
                                handleDepositoParcelasChange(Math.min(120, parsed));
                              }
                            }}
                            onBlur={() => {
                              setEditingDepositoParcelasInput(null);
                              if (!depositoParcelas || depositoParcelas < 1) {
                                handleDepositoParcelasChange(1);
                              }
                            }}
                            className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-mono font-bold focus:ring-2 focus:ring-emerald-500 outline-hidden"
                          />
                        </div>

                        {/* 4. Valor (R$) */}
                        <div>
                          <label className="block text-[10px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                            Valor 1ª Condição (R$)
                          </label>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={editingValorEntrada !== null ? editingValorEntrada : (valorEntrada > 0 ? formatCurrency(valorEntrada, false) : '')}
                            placeholder="0,00"
                            onKeyDown={(e) => {
                              if (e.key === '.') {
                                e.preventDefault();
                                const target = e.currentTarget;
                                const currentVal = target.value;
                                if (!currentVal.includes(',')) {
                                  const selStart = target.selectionStart ?? currentVal.length;
                                  const selEnd = target.selectionEnd ?? currentVal.length;
                                  const newVal = currentVal.slice(0, selStart) + ',' + currentVal.slice(selEnd);
                                  const { formatted, value } = handleCurrencyInput(newVal, true);
                                  setEditingValorEntrada(formatted);
                                  handleEntradaChange(value);
                                }
                              }
                            }}
                            onFocus={(e) => {
                              setEditingValorEntrada(valorEntrada > 0 ? formatCurrency(valorEntrada, false) : '');
                              e.target.select();
                            }}
                            onBlur={() => setEditingValorEntrada(null)}
                            onChange={(e) => {
                              const { formatted, value } = handleCurrencyInput(e.target.value, true);
                              setEditingValorEntrada(formatted);
                              handleEntradaChange(value);
                            }}
                            className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-mono font-bold"
                          />
                        </div>
                      </div>

                      {/* PREVISÃO DAS PARCELAS DA 1ª CONDIÇÃO */}
                      {renderInstallmentCardsGroup(
                        previewInstallments.filter(inst => !inst.isFrete && Boolean(inst.isEntrada)),
                        `Parcelas da 1ª Condição (${depositoParcelas}x):`
                      )}
                    </div>

                    {/* LINHA 2 (2ª FORMA / SALDO BOLETO) */}
                    <div className="p-2.5 rounded-xl bg-white/90 dark:bg-slate-900/90 border border-emerald-200/80 dark:border-emerald-800/60 shadow-2xs">
                      <div className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300 mb-1.5 flex items-center justify-between">
                        <span className="flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block"></span>
                          2ª Condição: Saldo Boleto
                        </span>
                        <span className="font-mono text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950 px-1.5 py-0.5 rounded border border-emerald-200 dark:border-emerald-900">
                          {isProporcional ? (100 - targetPctDeposito) : (baseReferenciaPercentual > 0 ? ((saldoRestante / baseReferenciaPercentual) * 100).toFixed(0) : 0)}% do Pedido
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                        {/* 1. Forma */}
                        <div>
                          <label className="block text-[10px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                            Forma de Pagamento
                          </label>
                          <select
                            value={header.saldoFormaPagamento || 'Boleto'}
                            onChange={(e) => handleFieldChange('saldoFormaPagamento', e.target.value)}
                            className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-bold cursor-pointer"
                          >
                            <option value="Boleto">Boleto</option>
                            <option value="Depósito">Depósito / PIX</option>
                            <option value="Cheque">Cheque</option>
                          </select>
                        </div>

                        {/* 2. Período / Prazos */}
                        <div>
                          <label className="block text-[10px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                            Período / Prazos
                          </label>
                          <select
                            value={getSaldoPeriodoDropdownValue()}
                            onChange={(e) => handleSaldoPeriodoSelect(e.target.value)}
                            className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-bold cursor-pointer"
                          >
                            {renderPeriodoOptions(getSaldoPeriodoDropdownValue(), false)}
                          </select>
                        </div>

                        {/* 3. Qtd Parcelas */}
                        <div>
                          <label className="block text-[10px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                            Qtd Parcelas
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={120}
                            step={1}
                            value={
                              editingSaldoParcelasInput !== null
                                ? editingSaldoParcelasInput
                                : (saldoParcelas > 0 ? saldoParcelas : '')
                            }
                            onFocus={(e) => {
                              setEditingSaldoParcelasInput(saldoParcelas > 0 ? String(saldoParcelas) : '');
                              e.target.select();
                            }}
                            onChange={(e) => {
                              const raw = e.target.value;
                              setEditingSaldoParcelasInput(raw);
                              const parsed = parseInt(raw, 10);
                              if (!isNaN(parsed) && parsed >= 1) {
                                handleSaldoParcelasChange(Math.min(120, parsed));
                              }
                            }}
                            onBlur={() => {
                              setEditingSaldoParcelasInput(null);
                              if (!saldoParcelas || saldoParcelas < 1) {
                                handleSaldoParcelasChange(1);
                              }
                            }}
                            className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-mono font-bold focus:ring-2 focus:ring-emerald-500 outline-hidden"
                          />
                        </div>

                        {/* 4. Saldo Restante (R$) */}
                        <div>
                          <label className="block text-[10px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                            Saldo Restante (R$)
                          </label>
                          <input
                            type="text"
                            readOnly
                            value={`R$ ${saldoRestante.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                            className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100/90 dark:bg-slate-800/80 text-emerald-700 dark:text-emerald-400 font-mono font-bold cursor-default"
                          />
                        </div>
                      </div>

                      {/* PREVISÃO DAS PARCELAS DA 2ª CONDIÇÃO */}
                      {renderInstallmentCardsGroup(
                        previewInstallments.filter(inst => !inst.isFrete && !inst.isEntrada),
                        `Parcelas da 2ª Condição (${saldoParcelas}x):`
                      )}
                    </div>
                  </div>
                )}

                {/* NOTIFICAÇÃO INLINE DE SINCRONIZAÇÃO */}
                {syncFeedback && (
                  <div className={`mb-3.5 px-3 py-2 rounded-xl text-xs font-bold border transition-all flex items-center gap-2 ${
                    syncFeedback.type === 'success'
                      ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                      : 'bg-sky-50 dark:bg-sky-950/50 border-sky-300 dark:border-sky-800 text-sky-800 dark:text-sky-200'
                  }`}>
                    {syncFeedback.type === 'success' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                    )}
                    <span>{syncFeedback.message}</span>
                  </div>
                )}

                {/* SEÇÃO FRETE & TRANSPORTE E DESCONTO COMERCIAL SEPARADOS */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  {/* SUB-BLOCO: FRETE & TRANSPORTE */}
                  <div className="p-3 rounded-xl bg-slate-50/70 dark:bg-slate-900/40 border border-slate-200/80 dark:border-slate-800">
                    <span className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-2 flex items-center gap-1.5">
                      <span>🚚</span>
                      <span>Frete & Transporte</span>
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {/* Tipo de Frete */}
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                          Modalidade
                        </label>
                        <select
                          value={header.tipoFrete || (valorFreteNum > 0 ? 'FOB' : 'CIF')}
                          onChange={(e) => handleFieldChange('tipoFrete', e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:ring-2 focus:ring-emerald-500 outline-hidden font-bold cursor-pointer shadow-2xs"
                        >
                          {TIPO_FRETE_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* Valor do Frete */}
                      <div>
                        {(() => {
                          const isCifModalidade = String(header.tipoFrete || (valorFreteNum > 0 ? 'FOB' : 'CIF')).toUpperCase().includes('CIF') && valorFreteNum <= 0;
                          return (
                            <>
                              <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-1 flex items-center justify-between">
                                <span>Valor Frete (R$)</span>
                                {isCifModalidade ? (
                                  <span className="text-[9px] font-bold text-emerald-600 dark:text-emerald-400">
                                    Incluso (CIF)
                                  </span>
                                ) : (
                                  valorFreteNum > 0 && valorBaseMercadoria > 0 && (
                                    <span className="text-[9px] font-mono font-bold text-sky-600 dark:text-sky-400">
                                      {((valorFreteNum / valorBaseMercadoria) * 100).toFixed(1)}% merc.
                                    </span>
                                  )
                                )}
                              </label>
                              <input
                                type="text"
                                inputMode="decimal"
                                disabled={isCifModalidade}
                                value={isCifModalidade ? '0,00' : (editingValorFrete !== null ? editingValorFrete : (valorFreteNum > 0 ? formatCurrency(valorFreteNum, false) : (header.valorFrete !== undefined && header.valorFrete !== 0 ? formatCurrency(header.valorFrete, false) : '')))}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.currentTarget.blur();
                                    return;
                                  }
                                  if (e.key === '.') {
                                    e.preventDefault();
                                    const target = e.currentTarget;
                                    const currentVal = target.value;
                                    if (!currentVal.includes(',')) {
                                      const selStart = target.selectionStart ?? currentVal.length;
                                      const selEnd = target.selectionEnd ?? currentVal.length;
                                      const newVal = currentVal.slice(0, selStart) + ',' + currentVal.slice(selEnd);
                                      const { formatted } = handleCurrencyInput(newVal, true);
                                      setEditingValorFrete(formatted);
                                    }
                                  }
                                }}
                                onFocus={(e) => {
                                  const currentVal = valorFreteNum > 0 ? valorFreteNum : (header.valorFrete || 0);
                                  setEditingValorFrete(currentVal > 0 ? formatCurrency(currentVal, false) : '');
                                  e.target.select();
                                }}
                                onBlur={() => {
                                  if (editingValorFrete !== null) {
                                    const parsedVal = parseFloat(editingValorFrete.replace(/\./g, '').replace(',', '.')) || 0;
                                    handleFieldChange('valorFrete', parsedVal);
                                  }
                                  setEditingValorFrete(null);
                                }}
                                onChange={(e) => {
                                  const { formatted } = handleCurrencyInput(e.target.value, true);
                                  setEditingValorFrete(formatted);
                                }}
                                placeholder="0,00"
                                className={`w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 font-mono font-bold shadow-2xs ${
                                  isCifModalidade
                                    ? 'bg-slate-100 dark:bg-slate-800 text-slate-400 cursor-not-allowed'
                                    : 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:ring-2 focus:ring-emerald-500 outline-hidden'
                                }`}
                              />
                            </>
                          );
                        })()}
                      </div>
                    </div>
                    {valorFreteNum > 0 && !String(header.tipoFrete || '').toUpperCase().includes('CIF') && (
                      renderInstallmentCardsGroup(
                        previewInstallments.filter(inst => Boolean(inst.isFrete)),
                        'Parcela do Frete (10d após entrega):',
                        'grid grid-cols-1 sm:grid-cols-2 gap-3'
                      )
                    )}
                  </div>

                  {/* SUB-BLOCO: DESCONTO COMERCIAL NOS PRODUTOS */}
                  <div className="p-3 rounded-xl bg-slate-50/70 dark:bg-slate-900/40 border border-slate-200/80 dark:border-slate-800 flex flex-col justify-between">
                    <div>
                      <span className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-2 flex items-center justify-between">
                        <span className="flex items-center gap-1.5">
                          <span>🏷️</span>
                          <span>Desconto Comercial nos Produtos</span>
                        </span>
                        <span className="text-[9px] font-normal text-slate-400">Abate do preço dos itens</span>
                      </span>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {/* 1. Desconto (%) Editável */}
                        <div>
                          <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-1 flex items-center justify-between">
                            <span>Desconto (%)</span>
                            <span className="text-[9px] font-mono text-emerald-600 dark:text-emerald-400 font-bold">% desc.</span>
                          </label>
                          <div className="relative">
                            <input
                              type="number"
                              step="0.1"
                              min="0"
                              max="100"
                              value={header.percentualDescontoOff === 0 ? '' : (header.percentualDescontoOff ?? '')}
                              onFocus={(e) => e.target.select()}
                              onChange={(e) => handleFieldChange('percentualDescontoOff', e.target.value)}
                              className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:ring-2 focus:ring-emerald-500 outline-hidden font-bold text-emerald-600 dark:text-emerald-400 font-mono shadow-2xs pr-7"
                              placeholder="0"
                            />
                            <span className="absolute right-2.5 top-1.5 text-xs font-bold text-slate-400 pointer-events-none">
                              %
                            </span>
                          </div>
                        </div>

                        {/* 2. Total do Pedido Sem Desconto */}
                        <div>
                          <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-1 flex items-center justify-between">
                            <span>Total sem Desconto</span>
                            <span className="text-[9px] font-mono text-slate-400">Bruto</span>
                          </label>
                          <div className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-mono font-bold shadow-2xs truncate select-none">
                            R$ {valorTotalSemDesconto.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* SEÇÃO INFERIOR: TOTAL COM DESCONTO (Alinhado com a Parcela de Frete ao lado) */}
                    <div className="mt-2.5 pt-2 border-t border-slate-200/80 dark:border-slate-800">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 mb-1.5 flex items-center gap-1.5">
                        <CheckCircle2 className="w-3 h-3 text-emerald-500" />
                        <span>Total do Pedido com Desconto:</span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="p-2 rounded-xl border border-emerald-300/80 dark:border-emerald-800 bg-emerald-50/60 dark:bg-emerald-950/40 text-xs flex items-center justify-between shadow-2xs">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="text-sm shrink-0">💰</span>
                            <div className="min-w-0">
                              <span className="block text-[9px] font-bold uppercase text-emerald-700 dark:text-emerald-400 truncate">Valor Líquido</span>
                              <span className="font-mono font-extrabold text-xs text-emerald-950 dark:text-emerald-100 truncate block">
                                R$ {valorTotalComDesconto.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </span>
                            </div>
                          </div>
                          {economiaDescontoR$ > 0 && (
                            <span className="text-[9px] font-bold font-mono px-1.5 py-0.5 rounded bg-emerald-600/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20 shrink-0 ml-1">
                              -R$ {economiaDescontoR$.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </fieldset>
          );
        })()}

          {/* SEÇÃO 3: DESCRIÇÃO DO FORNECEDOR (ESPELHO) & DESCRIÇÃO DO PEDIDO */}
          <div className="space-y-3">
            {/* Espelho da Descrição do Cadastro do Fornecedor */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1 flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  Descrição do Fornecedor (Cadastro)
                </span>
                <span className="text-[10px] font-medium text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200/60 dark:border-emerald-800/40 px-2 py-0.5 rounded-md">
                  Espelho do Cadastro
                </span>
              </label>
              <input
                type="text"
                readOnly
                value={currentSupplier?.observacoesDescarga || ''}
                className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/50 text-slate-700 dark:text-slate-300 outline-hidden font-medium cursor-default"
                placeholder="Nenhuma descrição cadastrada para este fornecedor"
              />
            </div>

            {/* Descrição / Observação do Pedido */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-slate-400" />
                  Descrição / Observação do Pedido
                </label>
                {Boolean(header.observacoes || header.observacoesDescarga) && (
                  <button
                    type="button"
                    onClick={() => {
                      onChange({
                        ...header,
                        observacoes: '',
                        observacoesDescarga: ''
                      });
                    }}
                    className="text-[10px] text-rose-500 hover:text-rose-700 dark:hover:text-rose-400 font-medium hover:underline"
                  >
                    Limpar
                  </button>
                )}
              </div>
              <input
                type="text"
                value={header.observacoes !== undefined ? header.observacoes : (header.observacoesDescarga || '')}
                onChange={(e) => {
                  const val = e.target.value;
                  onChange({
                    ...header,
                    observacoes: val,
                    observacoesDescarga: val
                  });
                }}
                className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:ring-2 focus:ring-emerald-500 outline-hidden"
                placeholder="Descrição ou observações específicas deste pedido..."
              />
            </div>
          </div>

        </div>
      )}

      {/* Modal de Gestão de Condições de Pagamento */}
      <PaymentConditionsModal
        isOpen={isPaymentCondModalOpen}
        onClose={() => {
          setIsPaymentCondModalOpen(false);
          refreshPaymentConditions();
        }}
        onSelectCondition={(cond) => {
          handleApplyPaymentCondition(cond);
          refreshPaymentConditions();
        }}
      />

    </div>
  );
};
