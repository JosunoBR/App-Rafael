import React from 'react';
import { RefreshCw, AlertTriangle } from 'lucide-react';

const PADROES_FALHA_CHUNK = [
  'Failed to fetch dynamically imported module',
  'Importing a module script failed',
  'error loading dynamically imported module',
  'Unable to preload CSS',
  'ChunkLoadError',
];

/** Identifica falha de download de chunk (deploy novo no servidor, rede caindo). */
export function isChunkLoadError(error: unknown): boolean {
  const mensagem = error instanceof Error ? error.message : String(error ?? '');
  return PADROES_FALHA_CHUNK.some(padrao => mensagem.includes(padrao));
}

interface Props {
  children: React.ReactNode;
}

interface State {
  erro: unknown;
  temErro: boolean;
}

/**
 * Captura falhas ao carregar um chunk dinamico e oferece recarregar a pagina.
 *
 * Cenario real: o usuario deixou a aba aberta, um deploy substituiu os arquivos
 * hasheados e o clique em uma tela pede um arquivo que ja nao existe mais.
 */
export class ChunkErrorBoundary extends React.Component<Props, State> {
  state: State = { erro: null, temErro: false };

  static getDerivedStateFromError(erro: unknown): State {
    return { erro, temErro: true };
  }

  componentDidCatch(erro: unknown) {
    console.error('[ChunkErrorBoundary] Falha ao carregar modulo:', erro);
  }

  private recarregar = () => {
    window.location.reload();
  };

  render() {
    if (!this.state.temErro) return this.props.children;

    const falhaDeChunk = isChunkLoadError(this.state.erro);
    const titulo = falhaDeChunk
      ? 'Nova versão disponível'
      : 'Não foi possível abrir esta tela';
    const descricao = falhaDeChunk
      ? 'O sistema foi atualizado enquanto você estava conectado. Recarregue para continuar sem perder o que já estava salvo.'
      : 'Ocorreu um erro inesperado ao carregar este módulo. Recarregue a página; se persistir, avise o suporte.';

    return (
      <div className="w-full rounded-2xl border border-amber-500/30 bg-amber-500/5 dark:bg-amber-500/10 p-6 flex flex-col items-start gap-4">
        <div className="flex items-center gap-2.5">
          <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400" />
          <h2 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">{titulo}</h2>
        </div>
        <p className="text-xs text-slate-600 dark:text-slate-300 max-w-xl">{descricao}</p>
        <button
          type="button"
          onClick={this.recarregar}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-colors cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Recarregar agora
        </button>
      </div>
    );
  }
}

export default ChunkErrorBoundary;
