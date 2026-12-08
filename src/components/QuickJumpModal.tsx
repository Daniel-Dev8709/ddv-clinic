import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Package, Search, Syringe, X } from 'lucide-react';
import type { ClinicBootstrapPayload, UserRole } from '../shared/types';
import type { NavItem } from './AppShell';

interface QuickJumpModalProps {
  open: boolean;
  onClose: () => void;
  navItems: NavItem[];
  data: ClinicBootstrapPayload;
  role: UserRole;
  onSelectTab: (tabId: string) => void;
}

export const QuickJumpModal: React.FC<QuickJumpModalProps> = ({
  open,
  onClose,
  navItems,
  data,
  role,
  onSelectTab,
}) => {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const normalized = query.trim().toLowerCase();

  const matchingTabs = useMemo(() => {
    if (!normalized) return navItems;
    return navItems.filter(
      (item) =>
        item.label.toLowerCase().includes(normalized) ||
        (item.group && item.group.toLowerCase().includes(normalized)),
    );
  }, [navItems, normalized]);

  const matchingKits = useMemo(() => {
    if (!normalized) return data.kits.slice(0, 3);
    return data.kits
      .filter(
        (k) =>
          k.name.toLowerCase().includes(normalized) ||
          k.category.toLowerCase().includes(normalized),
      )
      .slice(0, 4);
  }, [data.kits, normalized]);

  const matchingSupplies = useMemo(() => {
    if (!normalized) return [];
    return data.supplies
      .filter(
        (s) =>
          s.name.toLowerCase().includes(normalized) ||
          s.code.toLowerCase().includes(normalized) ||
          s.category.toLowerCase().includes(normalized),
      )
      .slice(0, 5);
  }, [data.supplies, normalized]);

  if (!open) return null;

  const go = (tabId: string) => {
    onSelectTab(tabId);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[10vh] px-4"
      role="dialog"
      aria-modal="true"
      aria-label="Acesso rápido"
    >
      <div
        className="fixed inset-0 bg-slate-900/40 backdrop-blur-[2px]"
        onClick={onClose}
      />
      <div className="relative z-10 w-full max-w-lg bg-white border border-slate-200 rounded-2xl shadow-xl overflow-hidden">
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-slate-200">
          <Search className="w-4 h-4 text-teal-700 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar etapa, insumo ou kit..."
            className="flex-1 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none bg-transparent"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar busca rápida"
            className="p-1 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[60vh] overflow-y-auto p-2 space-y-3">
          {matchingTabs.length > 0 && (
            <div>
              <p className="px-3 py-1 text-[11px] font-semibold text-slate-400">
                Etapas e telas
              </p>
              <div className="space-y-0.5">
                {matchingTabs.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => go(item.id)}
                      className="w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-left text-xs font-medium text-slate-700 hover:bg-teal-50 hover:text-teal-900 transition-colors cursor-pointer"
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Icon className="w-4 h-4 text-teal-700 shrink-0" />
                        <span className="truncate font-semibold">{item.label}</span>
                      </span>
                      <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {matchingKits.length > 0 && (
            <div>
              <p className="px-3 py-1 text-[11px] font-semibold text-slate-400">
                Kits cadastrados
              </p>
              <div className="space-y-0.5">
                {matchingKits.map((kit) => (
                  <button
                    key={kit.id}
                    type="button"
                    onClick={() => go(role === 'gestor' ? 'stock' : 'kits')}
                    className="w-full flex items-center justify-between gap-3 px-3 py-2 rounded-xl text-left text-xs text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Syringe className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="truncate">{kit.name}</span>
                    </span>
                    <span className="text-[11px] text-slate-400 whitespace-nowrap tabular-nums">
                      {kit.items.length} itens
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {matchingSupplies.length > 0 && (
            <div>
              <p className="px-3 py-1 text-[11px] font-semibold text-slate-400">
                Insumos no catálogo
              </p>
              <div className="space-y-0.5">
                {matchingSupplies.map((sup) => {
                  const totalQty = data.lots
                    .filter(
                      (l) => l.supplyId === sup.id && (!l.status || l.status === 'disponivel'),
                    )
                    .reduce((acc, l) => acc + l.quantity, 0);
                  return (
                    <button
                      key={sup.id}
                      type="button"
                      onClick={() => go('stock')}
                      className="w-full flex items-center justify-between gap-3 px-3 py-2 rounded-xl text-left text-xs text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Package className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="truncate">{sup.name}</span>
                      </span>
                      <span
                        className={`text-[11px] font-mono tabular-nums whitespace-nowrap ${
                          totalQty < sup.minStock ? 'text-red-700 font-semibold' : 'text-slate-500'
                        }`}
                      >
                        {totalQty} {sup.unit}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {matchingTabs.length === 0 &&
            matchingKits.length === 0 &&
            matchingSupplies.length === 0 && (
              <p className="px-4 py-8 text-center text-xs text-slate-500">
                Nenhum resultado encontrado para &ldquo;{query}&rdquo;.
              </p>
            )}
        </div>
      </div>
    </div>
  );
};
