export type ExpenseCategory = 
  | 'limpeza' 
  | 'correios' 
  | 'transporte' 
  | 'alimentacao' 
  | 'manutencao' 
  | 'escritorio' 
  | 'outros';

export interface StoreExpenseRecord {
  id: string;
  descricao: string;
  tipo?: 'despesa' | 'deposito' | 'vale_funcionario' | 'pagamento';
  valor: number;
  hora?: string;
  categoria: ExpenseCategory;
  comprovanteNome?: string;
  comprovanteUrl?: string;
  autorizadoPor?: string;
}

export interface StoreDailyCashMovement {
  data: string; // YYYY-MM-DD
  dataFormatada: string; // DD/MM/YYYY
  diaSemana: string;
  entradaDinheiro: number;
  despesas: StoreExpenseRecord[];
  totalDespesas: number;
  sangriaDia?: number;
  saldoLiquidoDia: number; // entradaDinheiro - totalDespesas - sangriaDia
  responsavel: string;
  memorando?: string;
}

export interface StoreCashBalance {
  lojaId: string;
  lojaCodigo: string;
  lojaNome: string;
  cidade: string;
  responsavel: string;
  saldoReferencia: number; // Último saldo de referência da loja, quando houver
  dataReferencia: string | null;
  totalEntradasDinheiro: number; // Aprovado após a referência, até hoje
  totalDespesas: number; // Soma de todos os gastos pagos pelo caixa
  totalSangrias: number; // Retiradas para depósito em conta
  totalDivergencias: number; // Ajustes ativos em dinheiro após a referência
  saldoAtualEmCaixa: number; // saldoReferencia + totalEntradas - totalDespesas - totalSangrias
  ultimaAtualizacao: string;
  alertaSangria?: boolean; // Alerta se saldo em dinheiro ultrapassar limite seguro (ex: > R$ 3.000)
  movimentacoes: StoreDailyCashMovement[];
}
