import React, { useState } from 'react';

interface StoreValidityRegisterModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (expirationDate: string, batchNumber?: string) => void;
}

export const StoreValidityRegisterModal: React.FC<StoreValidityRegisterModalProps> = ({
  isOpen,
  onClose,
  onSave,
}) => {
  const [expirationDate, setExpirationDate] = useState<string>('');
  const [batchNumber, setBatchNumber] = useState<string>('');

  const handleSave = () => {
    if (!expirationDate) {
      alert('Informe a data de validade.');
      return;
    }
    const [day, month, year] = expirationDate.split('/');
    const isoDate = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
    onSave(isoDate, batchNumber || undefined);
    setExpirationDate('');
    setBatchNumber('');
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xl overflow-y-auto">
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 w-full max-w-md mx-4 shadow-xl animate-fade-in">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-xl font-bold text-slate-900 dark:text-white">Registrar Data de Validade</h3>
          <button onClick={onClose} className="p-1 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 transition" aria-label="Fechar">
            <span className="w-4 h-4" /> {/* Usarei X separado ou icon */}
          </button>
        </div>

        <div className="mb-4">
          <label className="block text-sm font-medium text-slate-600 dark:text-slate-300 mb-1">
            Data de Validade (DD/MM/AAAA)
          </label>
          <input
            type="text"
            value={expirationDate}
            onChange={(e) => setExpirationDate(e.target.value)}
            placeholder="__/__/____"
            className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 dark:focus:ring-emerald-400"
            required
          />
        </div>

        <div className="mb-4">
          <label className="block text-sm font-medium text-slate-600 dark:text-slate-300 mb-1">
            Lote (opcional)
          </label>
          <input
            type="text"
            value={batchNumber}
            onChange={(e) => setBatchNumber(e.target.value)}
            placeholder="Número do lote"
            className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 dark:focus:ring-emerald-400"
          />
        </div>

        <div className="flex gap-3 pt-4">
          <button onClick={onClose} className="flex-1 px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition">
            Cancelar
          </button>
          <button onClick={handleSave} className="flex-1 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-medium transition">
            Salvar Validade
          </button>
        </div>
      </div>
    </div>
  );
};
