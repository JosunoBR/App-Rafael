import React from 'react';
import { Loader2 } from 'lucide-react';

/**
 * Fallback exibido enquanto o chunk de uma tela e baixado.
 * Mantem a identidade visual (slate/emerald, rounded-2xl) e evita tela branca.
 */
export const RouteFallback: React.FC = () => (
  <div className="w-full space-y-4" aria-busy="true" aria-live="polite">
    <div className="flex items-center gap-2.5">
      <Loader2 className="w-4 h-4 animate-spin text-emerald-600 dark:text-emerald-400" />
      <span className="text-xs font-bold text-slate-500 dark:text-slate-400">Carregando módulo...</span>
    </div>

    <div className="h-9 w-56 rounded-2xl bg-slate-200/70 dark:bg-slate-800/70 animate-pulse" />

    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
      {[0, 1, 2, 3].map(indice => (
        <div
          key={indice}
          className="h-24 rounded-2xl bg-slate-200/60 dark:bg-slate-800/60 animate-pulse"
          style={{ animationDelay: `${indice * 60}ms` }}
        />
      ))}
    </div>

    <div className="h-64 rounded-2xl bg-slate-200/50 dark:bg-slate-800/50 animate-pulse" />
  </div>
);

export default RouteFallback;
