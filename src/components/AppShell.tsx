import React, { useEffect, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Check,
  ClipboardCheck,
  Cloud,
  CloudOff,
  Copy,
  FileSpreadsheet,
  Lock,
  LogOut,
  Menu,
  Package,
  RefreshCw,
  Search,
  ShoppingCart,
  Syringe,
  Users,
  Wifi,
  X,
} from 'lucide-react';
import type { ClinicBootstrapPayload, PublicUser, UserRole } from '../shared/types';
import { QuickJumpModal } from './QuickJumpModal';

export interface NavItem {
  id: string;
  label: string;
  shortLabel?: string;
  icon: React.ComponentType<{ className?: string }>;
  group?: string;
  stepNumber?: number;
}

interface LinearStep {
  id: string;
  number: number;
  label: string;
  completed?: boolean;
}

interface AppShellProps {
  clinicName: string;
  accessKeyHandle?: string | null;
  user: PublicUser;
  data: ClinicBootstrapPayload;
  activeTab: string;
  onTabChange: (tabId: string) => void;
  onLogout: () => void;
  isOffline: boolean;
  offlinePendingCount: number;
  offlineConflictCount: number;
  onToggleOfflineSimulation: () => void;
  onOpenSyncModal: () => void;
  cloudConnected?: boolean;
  cloudEmail?: string | null;
  cloudStatus?: 'disconnected' | 'syncing' | 'synced' | 'error';
  cloudError?: string | null;
  onConnectGoogle?: () => void;
  onSyncCloudNow?: () => void;
  children: React.ReactNode;
}

const ROLE_DISPLAY: Record<UserRole, string> = {
  operacao: 'Enfermeira · Operação',
  gestor: 'Gestor · Decisor',
  manutencao: 'Admin · Gestão Total',
};

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[parts.length - 1][0] || ''}`.toUpperCase();
}

export function getNavItemsForRole(role: UserRole): NavItem[] {
  if (role === 'operacao') {
    return [
      { id: 'kits', label: 'Baixa por Kit', icon: Syringe, group: 'Fluxo Linear', stepNumber: 1 },
      {
        id: 'stock',
        label: 'Estoque & Recebimentos',
        shortLabel: 'Estoque',
        icon: Package,
        group: 'Fluxo Linear',
        stepNumber: 2,
      },
      {
        id: 'inventory',
        label: 'Inventário Físico',
        shortLabel: 'Inventário',
        icon: ClipboardCheck,
        group: 'Fluxo Linear',
        stepNumber: 3,
      },
    ];
  }
  if (role === 'gestor') {
    return [
      {
        id: 'dashboard',
        label: 'Painel & Previsão',
        shortLabel: 'Painel',
        icon: Activity,
        group: 'Fluxo Linear',
        stepNumber: 1,
      },
      {
        id: 'quotations',
        label: 'Cotações & Alçada',
        shortLabel: 'Cotações',
        icon: ShoppingCart,
        group: 'Fluxo Linear',
        stepNumber: 2,
      },
      {
        id: 'inventory',
        label: 'Inventário & Ajustes',
        shortLabel: 'Inventário',
        icon: ClipboardCheck,
        group: 'Fluxo Linear',
        stepNumber: 3,
      },
      {
        id: 'stock',
        label: 'Estoque & Lotes',
        shortLabel: 'Estoque',
        icon: Package,
        group: 'Fluxo Linear',
        stepNumber: 4,
      },
      {
        id: 'audit',
        label: 'Auditoria & Regras',
        shortLabel: 'Auditoria',
        icon: Lock,
        group: 'Fluxo Linear',
        stepNumber: 5,
      },
    ];
  }
  return [
    {
      id: 'admin-catalog',
      label: 'Catálogo & Kits',
      icon: Package,
      group: 'Fluxo Linear',
      stepNumber: 1,
    },
    {
      id: 'stock',
      label: 'Estoque & Entradas',
      shortLabel: 'Estoque',
      icon: Package,
      group: 'Fluxo Linear',
      stepNumber: 2,
    },
    {
      id: 'kits',
      label: 'Baixa por Kit',
      icon: Syringe,
      group: 'Fluxo Linear',
      stepNumber: 3,
    },
    {
      id: 'dashboard',
      label: 'Painel & Previsão',
      shortLabel: 'Painel',
      icon: Activity,
      group: 'Fluxo Linear',
      stepNumber: 4,
    },
    {
      id: 'quotations',
      label: 'Cotações & Compras',
      shortLabel: 'Cotações',
      icon: ShoppingCart,
      group: 'Fluxo Linear',
      stepNumber: 5,
    },
    {
      id: 'inventory',
      label: 'Inventário Físico',
      icon: ClipboardCheck,
      group: 'Controle & Equipe',
    },
    {
      id: 'admin-users',
      label: 'Usuários & Perfis',
      icon: Users,
      group: 'Controle & Equipe',
    },
    {
      id: 'admin-csv',
      label: 'Importação CSV',
      icon: FileSpreadsheet,
      group: 'Controle & Equipe',
    },
    {
      id: 'admin-params',
      label: 'Parâmetros & Regras',
      icon: Activity,
      group: 'Controle & Equipe',
    },
    {
      id: 'audit',
      label: 'Auditoria & Histórico',
      icon: Lock,
      group: 'Controle & Equipe',
    },
  ];
}

function getLinearStepsForRole(role: UserRole, data: ClinicBootstrapPayload): LinearStep[] {
  const hasCatalog = data.supplies.length > 0 && data.kits.length > 0;
  const hasStock = data.lots.some((l) => l.quantity > 0);
  const hasDispense = data.movements.some((m) => m.type === 'baixa_kit');

  if (role === 'operacao') {
    return [
      { id: 'kits', number: 1, label: 'Baixa por Kit' },
      { id: 'stock', number: 2, label: 'Conferir Estoque' },
      { id: 'inventory', number: 3, label: 'Contagem Física' },
    ];
  }
  if (role === 'gestor') {
    return [
      { id: 'dashboard', number: 1, label: 'Painel Executivo' },
      { id: 'quotations', number: 2, label: 'Aprovar Cotações' },
      { id: 'inventory', number: 3, label: 'Validar Inventário' },
      { id: 'stock', number: 4, label: 'Estoque & Lotes' },
      { id: 'audit', number: 5, label: 'Auditoria' },
    ];
  }
  return [
    { id: 'admin-catalog', number: 1, label: 'Catálogo & Kits', completed: hasCatalog },
    { id: 'stock', number: 2, label: 'Entrada de Estoque', completed: hasStock },
    { id: 'kits', number: 3, label: 'Baixa por Kit', completed: hasDispense },
    { id: 'dashboard', number: 4, label: 'Painel & Previsão' },
    { id: 'quotations', number: 5, label: 'Cotações' },
  ];
}

export const AppShell: React.FC<AppShellProps> = ({
  clinicName,
  accessKeyHandle,
  user,
  data,
  activeTab,
  onTabChange,
  onLogout,
  isOffline,
  offlinePendingCount,
  offlineConflictCount,
  onToggleOfflineSimulation,
  onOpenSyncModal,
  cloudConnected = false,
  cloudEmail = null,
  cloudStatus = 'disconnected',
  cloudError = null,
  onConnectGoogle,
  onSyncCloudNow,
  children,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [quickJumpOpen, setQuickJumpOpen] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);

  const navItems = getNavItemsForRole(user.role);
  const linearSteps = getLinearStepsForRole(user.role, data);
  const currentItem = navItems.find((i) => i.id === activeTab) || navItems[0];
  const currentStepIdx = linearSteps.findIndex((s) => s.id === activeTab);
  const nextLinearStep =
    currentStepIdx >= 0 && currentStepIdx < linearSteps.length - 1
      ? linearSteps[currentStepIdx + 1]
      : null;

  const shortBrand = clinicName.split('—')[0].trim() || 'DDV CLINIC';

  // Live contextual counters (rendered as clean unboxed tabular numerals)
  const pendingQuotations = data.quotations.filter(
    (q) => q.status === 'aguardando_aprovacao',
  ).length;
  const pendingInventories = data.inventories.filter(
    (inv) => inv.status === 'aguardando_aprovacao',
  ).length;
  const lowStockCount = data.supplies.filter((sup) => {
    const qty = data.lots
      .filter((l) => l.supplyId === sup.id && (!l.status || l.status === 'disponivel'))
      .reduce((acc, l) => acc + l.quantity, 0);
    return qty < sup.minStock;
  }).length;

  const getCounter = (tabId: string): { count: number; tone: string } | null => {
    if (tabId === 'quotations' && pendingQuotations > 0) {
      return { count: pendingQuotations, tone: 'text-amber-700' };
    }
    if (tabId === 'inventory' && pendingInventories > 0) {
      return { count: pendingInventories, tone: 'text-amber-700' };
    }
    if (tabId === 'stock' && lowStockCount > 0) {
      return { count: lowStockCount, tone: 'text-red-700' };
    }
    return null;
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setQuickJumpOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleSelect = (id: string) => {
    onTabChange(id);
    setMobileMenuOpen(false);
  };

  const handleCopyKey = () => {
    if (!accessKeyHandle || typeof navigator === 'undefined' || !navigator.clipboard) return;
    navigator.clipboard.writeText(accessKeyHandle).then(() => {
      setCopiedKey(true);
      setTimeout(() => setCopiedKey(false), 1800);
    });
  };

  const renderNavContent = () => (
    <div className="flex flex-col h-full">
      {/* Crisp Deep-Teal Brand Header */}
      <div className="px-4 py-4 bg-gradient-to-r from-[#042f2e] to-[#0f766e] text-white shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-white text-teal-900 font-bold text-[11px] tracking-tight flex items-center justify-center shrink-0">
            D+V
          </div>
          <div className="min-w-0">
            <span className="block text-sm font-bold tracking-tight text-white truncate">
              {shortBrand}
            </span>
            {accessKeyHandle && (
              <button
                type="button"
                onClick={handleCopyKey}
                title="Copiar chave de acesso da clínica"
                className="mt-0.5 flex items-center gap-1 text-[11px] font-mono text-teal-100/90 hover:text-white cursor-pointer"
              >
                <span className="truncate">@{accessKeyHandle}</span>
                {copiedKey ? (
                  <Check className="w-3 h-3 text-emerald-300 shrink-0" />
                ) : (
                  <Copy className="w-2.5 h-2.5 opacity-80 shrink-0" />
                )}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Linear Ordered Navigation */}
      <nav aria-label="Navegação principal" className="flex-1 overflow-y-auto px-3 py-3 space-y-0.5">
        {navItems.map((item, idx) => {
          const Icon = item.icon;
          const isActive = item.id === activeTab;
          const prevGroup = idx > 0 ? navItems[idx - 1].group : undefined;
          const showGroupHeader = item.group && item.group !== prevGroup;
          const counter = getCounter(item.id);

          return (
            <React.Fragment key={item.id}>
              {showGroupHeader && (
                <p
                  className={`px-3 pb-1.5 text-[11px] font-semibold text-slate-400 ${
                    idx === 0 ? 'pt-1' : 'pt-4'
                  }`}
                >
                  {item.group}
                </p>
              )}
              <button
                type="button"
                onClick={() => handleSelect(item.id)}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs font-medium transition-colors whitespace-nowrap min-h-[38px] cursor-pointer ${
                  isActive
                    ? 'bg-teal-50 text-teal-900 font-semibold'
                    : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  {item.stepNumber ? (
                    <span
                      className={`w-5 h-5 rounded-md text-[10px] font-bold flex items-center justify-center shrink-0 tabular-nums ${
                        isActive
                          ? 'bg-teal-700 text-white'
                          : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {item.stepNumber}
                    </span>
                  ) : (
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        isActive ? 'text-teal-700' : 'text-slate-400'
                      }`}
                    />
                  )}
                  <span className="truncate">{item.label}</span>
                </span>
                {counter && (
                  <span
                    className={`text-[11px] font-mono font-semibold tabular-nums shrink-0 ${counter.tone}`}
                  >
                    {counter.count}
                  </span>
                )}
              </button>
            </React.Fragment>
          );
        })}
      </nav>

      {/* Account & Cloud Persistence Footer */}
      <div className="p-3.5 border-t border-slate-200/80 space-y-2.5 bg-slate-50/60">
        <div className="flex items-center gap-2.5 px-1">
          <div className="w-8 h-8 rounded-full bg-teal-700/10 border border-teal-700/20 text-teal-900 text-[11px] font-bold flex items-center justify-center shrink-0">
            {getInitials(user.name)}
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-900 truncate">{user.name}</p>
            <p className="text-[11px] text-slate-500 truncate">{ROLE_DISPLAY[user.role]}</p>
          </div>
        </div>

        {cloudConnected ? (
          <button
            type="button"
            onClick={onSyncCloudNow}
            disabled={cloudStatus === 'syncing'}
            title={cloudEmail ? `Salvo na nuvem (${cloudEmail})` : 'Sincronizar banco agora'}
            className={`w-full px-3 py-1.5 text-[11px] font-medium rounded-xl border flex items-center justify-between gap-2 transition-colors cursor-pointer ${
              cloudStatus === 'error'
                ? 'bg-red-50 border-red-200 text-red-800'
                : 'bg-emerald-50/70 border-emerald-200/80 text-emerald-900 hover:bg-emerald-50'
            }`}
          >
            <span className="flex items-center gap-1.5 min-w-0">
              <Cloud className="w-3.5 h-3.5 shrink-0 text-emerald-700" />
              <span className="truncate">
                {cloudStatus === 'syncing'
                  ? 'Salvando na nuvem...'
                  : cloudStatus === 'error'
                    ? cloudError || 'Erro na nuvem'
                    : 'Banco em nuvem ativo'}
              </span>
            </span>
            <RefreshCw
              className={`w-3 h-3 shrink-0 ${cloudStatus === 'syncing' ? 'animate-spin' : ''}`}
            />
          </button>
        ) : (
          onConnectGoogle && (
            <button
              type="button"
              onClick={onConnectGoogle}
              className="w-full px-3 py-1.5 text-[11px] font-semibold text-teal-800 bg-teal-50/80 border border-teal-200 hover:bg-teal-100/70 rounded-xl flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Cloud className="w-3.5 h-3.5 shrink-0" />
              <span>Ativar nuvem (Google)</span>
            </button>
          )
        )}

        <button
          type="button"
          onClick={onLogout}
          className="w-full px-3 py-2 text-xs font-medium text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 hover:text-slate-900 rounded-xl flex items-center justify-center gap-2 transition-colors whitespace-nowrap min-h-[36px] cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Trocar Perfil / Sair</span>
        </button>
      </div>
    </div>
  );

  const totalQueueAlert = offlinePendingCount + offlineConflictCount;

  return (
    <div className="min-h-screen bg-[#f5f7f9] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 bg-white border-r border-slate-200/90 sticky top-0 h-screen">
        {renderNavContent()}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/35 backdrop-blur-[1px]"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-72 max-w-[85vw] bg-white h-full border-r border-slate-200 z-10">
            <button
              type="button"
              aria-label="Fechar menu"
              onClick={() => setMobileMenuOpen(false)}
              className="absolute right-3 top-3.5 p-2 text-white/80 hover:text-white cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
            {renderNavContent()}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-14 bg-white/95 backdrop-blur-sm border-b border-slate-200/90 px-4 sm:px-8 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Abrir menu de navegação"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-xs text-slate-500 truncate">
              <span className="font-semibold text-slate-900 truncate max-w-[140px] sm:max-w-xs">
                {shortBrand}
              </span>
              <span aria-hidden="true" className="text-slate-300">
                /
              </span>
              <span className="truncate font-medium text-teal-800">{currentItem?.label}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Quick Search / Jump button */}
            <button
              type="button"
              onClick={() => setQuickJumpOpen(true)}
              className="px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-slate-50 border border-slate-200 hover:bg-slate-100 hover:text-slate-900 rounded-lg flex items-center gap-2 whitespace-nowrap transition-colors cursor-pointer"
            >
              <Search className="w-3.5 h-3.5 text-slate-400" />
              <span className="hidden md:inline">Ir para...</span>
              <kbd className="hidden lg:inline text-[10px] font-mono text-slate-400">Ctrl+K</kbd>
            </button>

            <button
              type="button"
              onClick={onToggleOfflineSimulation}
              title="Alternar simulação de modo offline (RF13)"
              className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                isOffline
                  ? 'bg-amber-50 border-amber-300 text-amber-900'
                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              {isOffline ? (
                <CloudOff className="w-3.5 h-3.5 text-amber-700" />
              ) : (
                <Wifi className="w-3.5 h-3.5 text-emerald-700" />
              )}
              <span className="hidden sm:inline">{isOffline ? 'Offline' : 'Online'}</span>
            </button>

            <button
              type="button"
              onClick={onOpenSyncModal}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                offlineConflictCount > 0
                  ? 'bg-red-50 border-red-200 text-red-800'
                  : totalQueueAlert > 0
                    ? 'bg-amber-50 border-amber-200 text-amber-900'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span className="tabular-nums">
                Sync{totalQueueAlert > 0 ? ` (${totalQueueAlert})` : ''}
              </span>
            </button>

            <button
              type="button"
              onClick={onLogout}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg whitespace-nowrap cursor-pointer"
            >
              Sair
            </button>
          </div>
        </header>

        {isOffline && (
          <div
            role="status"
            className="bg-amber-50 border-b border-amber-200 px-4 sm:px-8 py-2 text-xs text-amber-900 flex items-center justify-between gap-3"
          >
            <span className="font-medium">
              Modo Offline ativo: baixas de kit, devoluções e inventários serão enfileirados com ID
              único e sincronizados ao reconectar.
            </span>
            <button
              type="button"
              onClick={onOpenSyncModal}
              className="font-semibold underline whitespace-nowrap cursor-pointer"
            >
              Ver fila ({totalQueueAlert})
            </button>
          </div>
        )}

        <main className="flex-1 p-4 sm:p-7 lg:p-9 max-w-[1260px] w-full mx-auto">
          {/* Linear Workflow Journey Bar */}
          <nav
            aria-label="Fluxo linear de etapas"
            className="mb-6 bg-white border border-slate-200/90 rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-3 overflow-x-auto"
          >
            <ol className="flex items-center gap-1.5 sm:gap-2 min-w-0 shrink-0">
              {linearSteps.map((step, index) => {
                const isActive = step.id === activeTab;
                const isDone = Boolean(step.completed) && !isActive;
                return (
                  <React.Fragment key={step.id}>
                    <li>
                      <button
                        type="button"
                        onClick={() => onTabChange(step.id)}
                        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                          isActive
                            ? 'bg-teal-700 text-white font-semibold'
                            : isDone
                              ? 'text-emerald-800 hover:bg-emerald-50'
                              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                        }`}
                      >
                        <span
                          className={`w-4 h-4 rounded-full text-[10px] font-bold flex items-center justify-center shrink-0 tabular-nums ${
                            isActive
                              ? 'bg-white/20 text-white'
                              : isDone
                                ? 'bg-emerald-600 text-white'
                                : 'bg-slate-200/80 text-slate-600'
                          }`}
                        >
                          {isDone ? <Check className="w-2.5 h-2.5" /> : step.number}
                        </span>
                        <span>{step.label}</span>
                      </button>
                    </li>
                    {index < linearSteps.length - 1 && (
                      <li aria-hidden="true" className="w-4 h-px bg-slate-200 shrink-0" />
                    )}
                  </React.Fragment>
                );
              })}
            </ol>

            {nextLinearStep && (
              <button
                type="button"
                onClick={() => onTabChange(nextLinearStep.id)}
                className="hidden xl:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-teal-800 hover:bg-teal-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Próxima: {nextLinearStep.label}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </nav>

          {children}
        </main>
      </div>

      <QuickJumpModal
        open={quickJumpOpen}
        onClose={() => setQuickJumpOpen(false)}
        navItems={navItems}
        data={data}
        role={user.role}
        onSelectTab={handleSelect}
      />
    </div>
  );
};
