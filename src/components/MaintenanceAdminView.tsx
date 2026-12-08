import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  MapPin,
  Package,
  Plus,
  Settings2,
  Syringe,
  Trash2,
  Truck,
  UserPlus,
  Users,
} from 'lucide-react';
import { api } from '../api/client';
import {
  SUPPLY_CATEGORY_OPTIONS,
  SUPPLY_UNIT_OPTIONS,
} from '../shared/catalogOptions';
import { classifyExpiryRisk, formatBRL, parseAndValidateCsvImport } from '../shared/clinicRules';
import type { ClinicBootstrapPayload, UserRole } from '../shared/types';
import { SearchableCatalogPicker } from './SearchableCatalogPicker';

interface MaintenanceAdminViewProps {
  token: string;
  data: ClinicBootstrapPayload;
  activeSubTab: 'users' | 'catalog' | 'csv' | 'params';
  onSubTabChange: (sub: 'users' | 'catalog' | 'csv' | 'params') => void;
  onRefresh: () => Promise<void>;
}

const SAMPLE_CSV = [
  'codigo;nome;categoria;unidade;estoqueMinimo;lote;validade;quantidade;custoUnitario;fornecedor;local',
  'INS-015;Seringa Luer Lock 3ml;Perfurocortantes;un;50;LOT-SR30;2027-09-20;120;1.45;BahiaMed Insumos Hospitalares;Almoxarifado Central',
  'INS-016;Álcool 70% 1000ml;Antissépticos;frasco;10;LOT-AL70;2027-06-15;18;16.90;Distribuidora MedNorte;Sala de Procedimentos 01',
].join('\n');

export const MaintenanceAdminView: React.FC<MaintenanceAdminViewProps> = ({
  token,
  data,
  activeSubTab,
  onSubTabChange,
  onRefresh,
}) => {
  // User form
  const [userName, setUserName] = useState('');
  const [userEmail, setUserEmail] = useState('');
  const [userRole, setUserRole] = useState<UserRole>('operacao');
  const [userTitle, setUserTitle] = useState('');
  const [userPassword, setUserPassword] = useState('');

  // Reset password inline
  const [resetUserId, setResetUserId] = useState<string | null>(null);
  const [resetPasswordVal, setResetPasswordVal] = useState('');

  // Supply form
  const [supCode, setSupCode] = useState('');
  const [supName, setSupName] = useState('');
  const [supCategory, setSupCategory] = useState('Descartáveis');
  const [supUnit, setSupUnit] = useState('un');
  const [supMin, setSupMin] = useState(10);
  const [includeInitialStock, setIncludeInitialStock] = useState(false);
  const [initQty, setInitQty] = useState(100);
  const [initLot, setInitLot] = useState('LOT-INICIAL');
  const [initExpiry, setInitExpiry] = useState(() =>
    new Date(Date.now() + 180 * 86400000).toISOString().slice(0, 10),
  );
  const [initCost, setInitCost] = useState(10);
  const [initLocationId, setInitLocationId] = useState(data.locations[0]?.id || '');
  const [initSupplierId, setInitSupplierId] = useState(data.suppliers[0]?.id || '');

  // Kit form
  const [kitName, setKitName] = useState('');
  const [kitCategory, setKitCategory] = useState('Procedimento');
  const [kitDesc, setKitDesc] = useState('');
  const [kitItems, setKitItems] = useState<Array<{ supplyId: string; quantity: number }>>(() =>
    data.supplies[0] ? [{ supplyId: data.supplies[0].id, quantity: 1 }] : [],
  );

  // Supplier form
  const [supplierName, setSupplierName] = useState('');
  const [supplierCnpj, setSupplierCnpj] = useState('');
  const [supplierEmail, setSupplierEmail] = useState('');
  const [supplierLeadHours, setSupplierLeadHours] = useState(24);

  // Location form
  const [locName, setLocName] = useState('');
  const [locType, setLocType] = useState<'almoxarifado' | 'consultorio' | 'procedimentos'>(
    'consultorio',
  );

  // CSV Import
  const [csvText, setCsvText] = useState(SAMPLE_CSV);

  // Config
  const [threshold, setThreshold] = useState(data.config.approvalThreshold);
  const [warningDays, setWarningDays] = useState(data.config.warningDays);
  const [criticalDays, setCriticalDays] = useState(data.config.criticalDays);
  const [slaHours, setSlaHours] = useState(data.config.quotationSlaHours);

  const [busy, setBusy] = useState(false);
  const [confirmDeleteSupplyId, setConfirmDeleteSupplyId] = useState<string | null>(null);
  const [confirmDeleteKitId, setConfirmDeleteKitId] = useState<string | null>(null);
  const [supplyFeedback, setSupplyFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [kitFeedback, setKitFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null,
  );

  useEffect(() => {
    const validIds = new Set(data.supplies.map((s) => s.id));
    setKitItems((prev) => {
      const remaining = prev.filter((item) => validIds.has(item.supplyId));
      if (remaining.length > 0) return remaining;
      return data.supplies[0] ? [{ supplyId: data.supplies[0].id, quantity: 1 }] : [];
    });
  }, [data.supplies]);

  const existingSupplyUnits = useMemo(
    () => Array.from(new Set(data.supplies.map((s) => s.unit).filter(Boolean))),
    [data.supplies],
  );

  const existingSupplyCategories = useMemo(
    () => Array.from(new Set(data.supplies.map((s) => s.category).filter(Boolean))),
    [data.supplies],
  );

  const supplyStockMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const lot of data.lots) {
      if (lot.quantity > 0) {
        map.set(lot.supplyId, (map.get(lot.supplyId) || 0) + lot.quantity);
      }
    }
    return map;
  }, [data.lots]);

  const csvPreview = useMemo(() => parseAndValidateCsvImport(csvText), [csvText]);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      await api.createUser(token, {
        name: userName,
        email: userEmail,
        role: userRole,
        title: userTitle || userRole,
        password: userPassword,
      });
      setUserName('');
      setUserEmail('');
      setUserTitle('');
      setUserPassword('');
      await onRefresh();
      setFeedback({ type: 'success', message: 'Novo usuário RBAC criado com sucesso.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao criar usuário.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleUser = async (id: string, currentActive: boolean) => {
    setBusy(true);
    setFeedback(null);
    try {
      await api.updateUser(token, id, { active: !currentActive });
      await onRefresh();
      setFeedback({
        type: 'success',
        message: `Usuário ${!currentActive ? 'reativado' : 'desativado'} na matriz RBAC.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao atualizar usuário.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetUserId) return;
    setBusy(true);
    setFeedback(null);
    try {
      await api.updateUser(token, resetUserId, { newPassword: resetPasswordVal });
      setResetUserId(null);
      setResetPasswordVal('');
      await onRefresh();
      setFeedback({ type: 'success', message: 'Senha redefinida e criptografada no servidor.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao redefinir senha.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateSupply = async (e: React.FormEvent) => {
    e.preventDefault();
    setSupplyFeedback(null);
    setFeedback(null);

    if (includeInitialStock) {
      if (!Number.isFinite(initQty) || initQty <= 0) {
        setSupplyFeedback({
          type: 'error',
          message: 'Informe uma quantidade inicial em estoque maior que zero.',
        });
        return;
      }
      if (!initLot.trim() || initLot.trim().length < 2) {
        setSupplyFeedback({
          type: 'error',
          message: 'Informe o número do lote inicial (mínimo 2 caracteres).',
        });
        return;
      }
      if (!Number.isFinite(initCost) || initCost <= 0) {
        setSupplyFeedback({
          type: 'error',
          message: 'Informe um custo unitário válido para o lote inicial.',
        });
        return;
      }
      if (!initExpiry || !/^\d{4}-\d{2}-\d{2}$/.test(initExpiry)) {
        setSupplyFeedback({
          type: 'error',
          message: 'Informe uma data de validade válida para o lote inicial.',
        });
        return;
      }
      if (classifyExpiryRisk(initExpiry, new Date().toISOString(), data.config).level === 'vencido') {
        setSupplyFeedback({
          type: 'error',
          message: 'A validade do lote inicial não pode estar vencida.',
        });
        return;
      }
    }

    setBusy(true);
    try {
      const res = await api.createSupply(token, {
        code: supCode,
        name: supName,
        category: supCategory,
        unit: supUnit,
        minStock: supMin,
        dailyAvgProvisional: 1,
      });

      if (includeInitialStock) {
        await api.addStockEntry(token, {
          supplyId: res.supply.id,
          lotNumber: initLot.trim().toUpperCase(),
          expiryDate: initExpiry,
          unitCost: initCost,
          requestedQuantity: initQty,
          receivedQuantity: initQty,
          damagedQuantity: 0,
          condition: 'integra',
          supplierId: initSupplierId || data.suppliers[0]?.id || 'sup-padrao',
          locationId: initLocationId || data.locations[0]?.id || 'loc-central',
          notes: 'Saldo inicial cadastrado junto ao catálogo.',
        });
      }

      setSupCode('');
      setSupName('');
      if (kitItems.length === 0) {
        setKitItems([{ supplyId: res.supply.id, quantity: 1 }]);
      }
      await onRefresh();
      setSupplyFeedback({
        type: 'success',
        message: includeInitialStock
          ? `Insumo cadastrado com saldo inicial de ${initQty.toLocaleString('pt-BR')} ${supUnit} no lote ${initLot.trim().toUpperCase()}.`
          : 'Insumo cadastrado no catálogo (saldo inicial 0; dê entrada na aba Estoque & Recebimentos quando quiser adicionar lotes).',
      });
      setIncludeInitialStock(false);
    } catch (err) {
      setSupplyFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao cadastrar insumo.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateKit = async (e: React.FormEvent) => {
    e.preventDefault();
    setKitFeedback(null);
    setFeedback(null);
    const validItems = kitItems.filter((it) => it.supplyId && it.quantity > 0);
    if (validItems.length === 0) {
      setKitFeedback({
        type: 'error',
        message: 'Adicione pelo menos um insumo cadastrado na composição do kit.',
      });
      return;
    }
    setBusy(true);
    try {
      await api.createKit(token, {
        name: kitName,
        category: kitCategory,
        description: kitDesc,
        items: validItems,
      });
      setKitName('');
      setKitDesc('');
      await onRefresh();
      setKitFeedback({ type: 'success', message: 'Kit de procedimentos cadastrado e ativado.' });
    } catch (err) {
      setKitFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao criar kit.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleKit = async (kitId: string, active: boolean) => {
    setBusy(true);
    setKitFeedback(null);
    try {
      await api.toggleKitActive(token, kitId, !active);
      await onRefresh();
    } catch (err) {
      setKitFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao atualizar kit.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteSupply = async (supplyId: string, supplyName: string) => {
    setBusy(true);
    setSupplyFeedback(null);
    try {
      await api.deleteSupply(token, supplyId);
      setConfirmDeleteSupplyId(null);
      await onRefresh();
      setSupplyFeedback({
        type: 'success',
        message: `Insumo "${supplyName}" removido do catálogo.`,
      });
    } catch (err) {
      setConfirmDeleteSupplyId(null);
      setSupplyFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao remover insumo do catálogo.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteKit = async (kitId: string, kitName: string) => {
    setBusy(true);
    setKitFeedback(null);
    try {
      await api.deleteKit(token, kitId);
      setConfirmDeleteKitId(null);
      await onRefresh();
      setKitFeedback({
        type: 'success',
        message: `Kit "${kitName}" removido com sucesso.`,
      });
    } catch (err) {
      setConfirmDeleteKitId(null);
      setKitFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao remover kit.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      await api.createSupplier(token, {
        name: supplierName,
        cnpj: supplierCnpj,
        contactEmail: supplierEmail,
        avgLeadTimeHours: supplierLeadHours,
      });
      setSupplierName('');
      setSupplierCnpj('');
      setSupplierEmail('');
      await onRefresh();
      setFeedback({ type: 'success', message: 'Fornecedor homologado cadastrado com sucesso.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao cadastrar fornecedor.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      await api.createLocation(token, { name: locName, type: locType });
      setLocName('');
      await onRefresh();
      setFeedback({ type: 'success', message: 'Local de estoque cadastrado (RF12).' });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao cadastrar local.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleImportCsv = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await api.importCsv(token, csvText);
      await onRefresh();
      setFeedback({
        type: 'success',
        message: `Importação CSV concluída: ${res.importedCount} lote(s) importado(s).`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro na importação CSV.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleExportCsv = () => {
    const header = 'codigo;nome;categoria;unidade;lote;validade;quantidade;custoUnitario;local';
    const rows = data.lots.map((l) => {
      const s = data.supplies.find((sup) => sup.id === l.supplyId);
      const loc = data.locations.find((lc) => lc.id === l.locationId);
      return [
        s?.code || '',
        s?.name || '',
        s?.category || '',
        s?.unit || '',
        l.lotNumber,
        l.expiryDate,
        l.quantity,
        l.unitCost.toFixed(2),
        loc?.name || '',
      ].join(';');
    });
    const blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ddv-clinic-inventario-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (criticalDays >= warningDays) {
      setFeedback({
        type: 'error',
        message: 'A faixa Crítico (dias) deve ser estritamente menor que a faixa Atenção.',
      });
      return;
    }
    setBusy(true);
    try {
      await api.updateConfig(token, {
        approvalThreshold: threshold,
        warningDays,
        criticalDays,
        quotationSlaHours: slaHours,
      });
      await onRefresh();
      setFeedback({ type: 'success', message: 'Parâmetros de governança salvos com sucesso.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao atualizar parâmetros.',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="space-y-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Governança &amp; Estrutura da Clínica
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Administração de catálogo de insumos, kits de procedimentos, fornecedores, locais,
            usuários RBAC, CSV e parâmetros
          </p>
        </div>

        <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl">
          <button
            type="button"
            onClick={() => onSubTabChange('catalog')}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap flex items-center gap-1.5 transition-colors ${
              activeSubTab === 'catalog'
                ? 'bg-white text-slate-900'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Package className="w-3.5 h-3.5" />
            <span>Catálogo, Kits &amp; Locais</span>
          </button>
          <button
            type="button"
            onClick={() => onSubTabChange('users')}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap flex items-center gap-1.5 transition-colors ${
              activeSubTab === 'users'
                ? 'bg-white text-slate-900'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Usuários RBAC</span>
          </button>
          <button
            type="button"
            onClick={() => onSubTabChange('csv')}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap flex items-center gap-1.5 transition-colors ${
              activeSubTab === 'csv'
                ? 'bg-white text-slate-900'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Importação CSV</span>
          </button>
          <button
            type="button"
            onClick={() => onSubTabChange('params')}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap flex items-center gap-1.5 transition-colors ${
              activeSubTab === 'params'
                ? 'bg-white text-slate-900'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Settings2 className="w-3.5 h-3.5" />
            <span>Parâmetros</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`p-4 rounded-xl border text-sm font-medium flex items-center gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {/* USERS RBAC */}
      {activeSubTab === 'users' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <section className="lg:col-span-7 bg-white border border-slate-200/90 rounded-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100">
              <h2 className="text-base font-semibold text-slate-900">
                Matriz de Usuários &amp; Permissões (RBAC)
              </h2>
            </div>
            <div className="divide-y divide-slate-100">
              {(data.users || []).map((u) => (
                <div
                  key={u.id}
                  className="p-4 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-bold text-slate-900 text-sm">{u.name}</span>
                      <span aria-hidden="true" className="text-slate-300">
                        ·
                      </span>
                      <span
                        className={`font-semibold ${u.active ? 'text-emerald-700' : 'text-red-700'}`}
                      >
                        {u.active ? 'Ativo' : 'Inativo'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 font-mono mt-0.5">{u.email}</p>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Perfil: <span className="font-semibold">{u.role}</span> · {u.title}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setResetUserId(u.id)}
                      className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg whitespace-nowrap min-h-[34px]"
                    >
                      Redefinir Senha
                    </button>
                    {u.id !== data.user.id && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleToggleUser(u.id, u.active)}
                        className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap min-h-[34px]"
                      >
                        {u.active ? 'Desativar' : 'Ativar'}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="lg:col-span-5 bg-white border border-slate-200/90 rounded-2xl p-6 space-y-5">
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2 pb-3 border-b border-slate-100">
              <UserPlus className="w-4 h-4 text-teal-700" />
              <span>Cadastrar Novo Usuário</span>
            </h2>
            <form onSubmit={handleCreateUser} className="space-y-3.5">
              <div>
                <label htmlFor="u-name" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Nome Completo
                </label>
                <input
                  id="u-name"
                  type="text"
                  required
                  value={userName}
                  onChange={(e) => setUserName(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-teal-600"
                />
              </div>
              <div>
                <label htmlFor="u-email" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  E-mail Corporativo
                </label>
                <input
                  id="u-email"
                  type="email"
                  required
                  value={userEmail}
                  onChange={(e) => setUserEmail(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-teal-600"
                />
              </div>
              <div>
                <label htmlFor="u-role" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Perfil RBAC
                </label>
                <select
                  id="u-role"
                  value={userRole}
                  onChange={(e) => setUserRole(e.target.value as UserRole)}
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-teal-600"
                >
                  <option value="operacao">Operação / Enfermagem</option>
                  <option value="gestor">Gestor / Decisor</option>
                  <option value="manutencao">Manutenção / Admin TI</option>
                </select>
              </div>
              <div>
                <label htmlFor="u-title" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Cargo / Descrição
                </label>
                <input
                  id="u-title"
                  type="text"
                  value={userTitle}
                  onChange={(e) => setUserTitle(e.target.value)}
                  placeholder="Ex: Técnica de Enfermagem · Turno Tarde"
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-teal-600"
                />
              </div>
              <div>
                <label htmlFor="u-pass" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Senha Inicial (mín. 4 caracteres)
                </label>
                <input
                  id="u-pass"
                  type="password"
                  required
                  minLength={4}
                  value={userPassword}
                  onChange={(e) => setUserPassword(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-teal-600"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full py-2.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-xl min-h-[40px] transition-colors"
              >
                Criar Conta RBAC
              </button>
            </form>
          </section>
        </div>
      )}

      {/* CATALOG, KITS, SUPPLIERS & LOCATIONS */}
      {activeSubTab === 'catalog' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
            {/* Supply registration */}
            <section className="bg-white border border-slate-200/90 rounded-2xl p-6 space-y-5">
              <h2 className="text-base font-semibold text-slate-900 pb-3 border-b border-slate-100">
                1. Cadastrar Insumo no Catálogo (RF01)
              </h2>
              <form onSubmit={handleCreateSupply} className="space-y-3.5">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="sup-code" className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Código
                    </label>
                    <input
                      id="sup-code"
                      type="text"
                      required
                      value={supCode}
                      onChange={(e) => setSupCode(e.target.value)}
                      placeholder="INS-020"
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl font-mono focus:outline-none focus:border-teal-600"
                    />
                  </div>
                  <SearchableCatalogPicker
                    id="sup-unit"
                    label="Unidade de Medida"
                    value={supUnit}
                    onChange={setSupUnit}
                    options={SUPPLY_UNIT_OPTIONS}
                    extraValues={existingSupplyUnits}
                    placeholder="Selecionar unidade..."
                    searchPlaceholder="Buscar unidade (cx, ml, frasco...)"
                    showValueBadge
                    align="right"
                    required
                  />
                </div>
                <div>
                  <label htmlFor="sup-name" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Nome do Insumo
                  </label>
                  <input
                    id="sup-name"
                    type="text"
                    required
                    value={supName}
                    onChange={(e) => setSupName(e.target.value)}
                    placeholder="Ex: Luva Estéril Cirúrgica 7.5"
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-teal-600"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <SearchableCatalogPicker
                    id="sup-cat"
                    label="Categoria"
                    value={supCategory}
                    onChange={setSupCategory}
                    options={SUPPLY_CATEGORY_OPTIONS}
                    extraValues={existingSupplyCategories}
                    placeholder="Selecionar categoria..."
                    searchPlaceholder="Buscar categoria (odonto, estética...)"
                    align="left"
                    required
                  />
                  <div>
                    <label htmlFor="sup-min" className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Estoque Mínimo (Alerta)
                    </label>
                    <input
                      id="sup-min"
                      type="number"
                      min={0}
                      value={supMin}
                      onChange={(e) => setSupMin(Number(e.target.value))}
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl font-mono focus:outline-none focus:border-teal-600"
                    />
                  </div>
                </div>

                <p className="text-[11px] text-slate-500 leading-relaxed">
                  <strong>Unidade de Medida</strong> indica apenas como o item é contado (ex.:{' '}
                  <code>un</code>, <code>caixa</code>). <strong>Estoque Mínimo</strong> define o
                  limite de alerta (≤ 100% Atenção · ≤ 60% Crítico) e não soma saldo automaticamente.
                </p>

                <div className="p-3.5 rounded-xl bg-slate-50/80 border border-slate-200/80 space-y-3">
                  <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                    <input
                      id="sup-include-init"
                      type="checkbox"
                      checked={includeInitialStock}
                      onChange={(e) => setIncludeInitialStock(e.target.checked)}
                    />
                    <span>Já informar quantidade inicial em estoque (1º lote)</span>
                  </label>

                  {includeInitialStock && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                      <div>
                        <label
                          htmlFor="sup-init-qty"
                          className="block text-[11px] font-semibold text-slate-700 mb-1"
                        >
                          Quantidade Inicial ({supUnit || 'un'})
                        </label>
                        <input
                          id="sup-init-qty"
                          type="number"
                          min={1}
                          required={includeInitialStock}
                          value={initQty}
                          onChange={(e) => setInitQty(Number(e.target.value))}
                          className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg font-mono focus:outline-none focus:border-teal-600"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="sup-init-cost"
                          className="block text-[11px] font-semibold text-slate-700 mb-1"
                        >
                          Custo Unitário (R$)
                        </label>
                        <input
                          id="sup-init-cost"
                          type="number"
                          min={0.01}
                          step="0.01"
                          required={includeInitialStock}
                          value={initCost}
                          onChange={(e) => setInitCost(Number(e.target.value))}
                          className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg font-mono focus:outline-none focus:border-teal-600"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="sup-init-lot"
                          className="block text-[11px] font-semibold text-slate-700 mb-1"
                        >
                          Nº do Lote
                        </label>
                        <input
                          id="sup-init-lot"
                          type="text"
                          required={includeInitialStock}
                          value={initLot}
                          onChange={(e) => setInitLot(e.target.value)}
                          className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg font-mono focus:outline-none focus:border-teal-600"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="sup-init-exp"
                          className="block text-[11px] font-semibold text-slate-700 mb-1"
                        >
                          Validade
                        </label>
                        <input
                          id="sup-init-exp"
                          type="date"
                          required={includeInitialStock}
                          value={initExpiry}
                          onChange={(e) => setInitExpiry(e.target.value)}
                          className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg font-mono focus:outline-none focus:border-teal-600"
                        />
                      </div>
                      {data.locations.length > 0 && (
                        <div>
                          <label
                            htmlFor="sup-init-loc"
                            className="block text-[11px] font-semibold text-slate-700 mb-1"
                          >
                            Local de Armazenamento
                          </label>
                          <select
                            id="sup-init-loc"
                            value={initLocationId || data.locations[0]?.id || ''}
                            onChange={(e) => setInitLocationId(e.target.value)}
                            className="w-full px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                          >
                            {data.locations.map((loc) => (
                              <option key={loc.id} value={loc.id}>
                                {loc.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                      {data.suppliers.length > 0 && (
                        <div>
                          <label
                            htmlFor="sup-init-sup"
                            className="block text-[11px] font-semibold text-slate-700 mb-1"
                          >
                            Fornecedor
                          </label>
                          <select
                            id="sup-init-sup"
                            value={initSupplierId || data.suppliers[0]?.id || ''}
                            onChange={(e) => setInitSupplierId(e.target.value)}
                            className="w-full px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                          >
                            {data.suppliers.map((sup) => (
                              <option key={sup.id} value={sup.id}>
                                {sup.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-xl min-h-[40px] transition-colors"
                >
                  {includeInitialStock
                    ? `Cadastrar Insumo e Lançar Estoque (${data.supplies.length} ativos)`
                    : `Adicionar Insumo (${data.supplies.length} ativos)`}
                </button>
              </form>

              {supplyFeedback && (
                <div
                  role={supplyFeedback.type === 'error' ? 'alert' : 'status'}
                  className={`p-3 rounded-xl border text-xs font-medium flex items-start gap-2 ${
                    supplyFeedback.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-red-50 border-red-200 text-red-900'
                  }`}
                >
                  {supplyFeedback.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  )}
                  <span>{supplyFeedback.message}</span>
                </div>
              )}

              {data.supplies.length > 0 && (
                <div className="pt-3 border-t border-slate-100 space-y-2">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
                    <span>Materiais no catálogo ({data.supplies.length})</span>
                    <span>Ações</span>
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 text-xs">
                    {data.supplies.map((s) => {
                      const currentQty = supplyStockMap.get(s.id) || 0;
                      const isConfirming = confirmDeleteSupplyId === s.id;
                      const stockStatusLabel =
                        currentQty === 0
                          ? 'Sem saldo'
                          : currentQty <= s.minStock * 0.6
                            ? 'Crítico'
                            : currentQty <= s.minStock
                              ? 'Atenção'
                              : 'Normal';
                      const stockStatusColor =
                        currentQty === 0 || currentQty <= s.minStock * 0.6
                          ? 'text-red-700 font-semibold'
                          : currentQty <= s.minStock
                            ? 'text-amber-700 font-semibold'
                            : 'text-emerald-700';

                      return (
                        <div
                          key={s.id}
                          className="py-2.5 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="truncate">
                              <span className="font-mono text-slate-500 mr-2">{s.code}</span>
                              <span className="font-semibold text-slate-800">{s.name}</span>
                            </div>
                            <p className="text-[11px] text-slate-500 mt-0.5">
                              Mín: {s.minStock.toLocaleString('pt-BR')} {s.unit} · Estoque:{' '}
                              {currentQty.toLocaleString('pt-BR')} {s.unit} ·{' '}
                              <span className={stockStatusColor}>{stockStatusLabel}</span>
                            </p>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {isConfirming ? (
                              <>
                                <button
                                  type="button"
                                  disabled={busy}
                                  aria-label={`Confirmar remoção de ${s.name}`}
                                  onClick={() => handleDeleteSupply(s.id, s.name)}
                                  className="px-2.5 py-1 text-[11px] font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors whitespace-nowrap"
                                >
                                  Confirmar
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => setConfirmDeleteSupplyId(null)}
                                  className="px-2 py-1 text-[11px] font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
                                >
                                  Cancelar
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                disabled={busy}
                                aria-label={`Remover insumo ${s.name}`}
                                onClick={() => setConfirmDeleteSupplyId(s.id)}
                                className="px-2.5 py-1 text-[11px] font-medium text-slate-500 hover:text-red-700 hover:bg-red-50 border border-slate-200 hover:border-red-200 rounded-lg flex items-center gap-1 transition-colors whitespace-nowrap"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Remover</span>
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>

            {/* Procedure Kit registration */}
            <section className="bg-white border border-slate-200/90 rounded-2xl p-6 space-y-5">
              <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2 pb-3 border-b border-slate-100">
                <Syringe className="w-4 h-4 text-teal-700" />
                <span>2. Cadastrar Kits de Procedimentos (Baixa Rápida)</span>
              </h2>
              <form onSubmit={handleCreateKit} className="space-y-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="kit-name" className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Nome do Kit
                    </label>
                    <input
                      id="kit-name"
                      type="text"
                      required
                      value={kitName}
                      onChange={(e) => setKitName(e.target.value)}
                      placeholder="Ex: Kit Sutura Simples"
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-teal-600"
                    />
                  </div>
                  <div>
                    <label htmlFor="kit-cat" className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Especialidade / Categoria
                    </label>
                    <input
                      id="kit-cat"
                      type="text"
                      value={kitCategory}
                      onChange={(e) => setKitCategory(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-teal-600"
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="kit-desc" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Descrição Clínica
                  </label>
                  <input
                    id="kit-desc"
                    type="text"
                    value={kitDesc}
                    onChange={(e) => setKitDesc(e.target.value)}
                    placeholder="Composição padrão para atendimento ambulatorial..."
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-teal-600"
                  />
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-700">Itens Previstos no Kit</span>
                    <button
                      type="button"
                      disabled={data.supplies.length === 0}
                      onClick={() =>
                        setKitItems((prev) => [
                          ...prev,
                          { supplyId: data.supplies[0]?.id || '', quantity: 1 },
                        ])
                      }
                      className="text-xs font-semibold text-teal-700 hover:text-teal-800 flex items-center gap-1 disabled:opacity-40"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Adicionar Item</span>
                    </button>
                  </div>

                  {data.supplies.length === 0 ? (
                    <p className="text-xs text-amber-700">
                      Cadastre pelo menos 1 insumo ao lado antes de montar seu primeiro kit.
                    </p>
                  ) : (
                    kitItems.map((item, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <select
                          aria-label={`Insumo do kit ${idx + 1}`}
                          value={item.supplyId}
                          onChange={(e) =>
                            setKitItems((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, supplyId: e.target.value } : row,
                              ),
                            )
                          }
                          className="flex-1 px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-lg"
                        >
                          {data.supplies.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name} ({s.unit})
                            </option>
                          ))}
                        </select>
                        <input
                          type="number"
                          min={1}
                          aria-label={`Quantidade item ${idx + 1}`}
                          value={item.quantity}
                          onChange={(e) =>
                            setKitItems((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, quantity: Math.max(1, Number(e.target.value)) } : row,
                              ),
                            )
                          }
                          className="w-20 px-2.5 py-2 text-xs font-mono text-right bg-white border border-slate-200 rounded-lg"
                        />
                        {kitItems.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setKitItems((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="p-1.5 text-slate-400 hover:text-red-700"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>

                <button
                  type="submit"
                  disabled={busy || data.supplies.length === 0}
                  className="px-4 py-2.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-xl min-h-[40px] transition-colors"
                >
                  Salvar Kit de Procedimentos ({data.kits.length})
                </button>
              </form>

              {kitFeedback && (
                <div
                  role={kitFeedback.type === 'error' ? 'alert' : 'status'}
                  className={`p-3 rounded-xl border text-xs font-medium flex items-start gap-2 ${
                    kitFeedback.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-red-50 border-red-200 text-red-900'
                  }`}
                >
                  {kitFeedback.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  )}
                  <span>{kitFeedback.message}</span>
                </div>
              )}

              {data.kits.length > 0 && (
                <div className="pt-3 border-t border-slate-100 divide-y divide-slate-100 text-xs max-h-56 overflow-y-auto">
                  {data.kits.map((k) => {
                    const isConfirming = confirmDeleteKitId === k.id;
                    return (
                      <div key={k.id} className="py-2.5 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-900 truncate">
                            {k.name}{' '}
                            <span className="font-normal text-slate-500">
                              ({k.items.length} item(ns))
                            </span>
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {isConfirming ? (
                            <>
                              <button
                                type="button"
                                disabled={busy}
                                aria-label={`Confirmar remoção do kit ${k.name}`}
                                onClick={() => handleDeleteKit(k.id, k.name)}
                                className="px-2.5 py-1 text-[11px] font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors whitespace-nowrap"
                              >
                                Confirmar
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => setConfirmDeleteKitId(null)}
                                className="px-2 py-1 text-[11px] font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
                              >
                                Cancelar
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleToggleKit(k.id, k.active)}
                                className={`px-2.5 py-1 text-[11px] font-semibold rounded-lg border ${
                                  k.active
                                    ? 'text-emerald-700 border-emerald-200 bg-emerald-50/50'
                                    : 'text-slate-500 border-slate-200 bg-slate-50'
                                }`}
                              >
                                {k.active ? 'Ativo' : 'Inativo'}
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                aria-label={`Remover kit ${k.name}`}
                                onClick={() => setConfirmDeleteKitId(k.id)}
                                className="px-2 py-1 text-[11px] font-medium text-slate-500 hover:text-red-700 hover:bg-red-50 border border-slate-200 hover:border-red-200 rounded-lg flex items-center gap-1 transition-colors whitespace-nowrap"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Remover</span>
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
            {/* Suppliers */}
            <section className="bg-white border border-slate-200/90 rounded-2xl p-6 space-y-5">
              <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2 pb-3 border-b border-slate-100">
                <Truck className="w-4 h-4 text-teal-700" />
                <span>3. Fornecedores Homologados</span>
              </h2>
              <ul className="divide-y divide-slate-100 text-xs max-h-44 overflow-y-auto">
                {data.suppliers.map((s) => (
                  <li key={s.id} className="py-2.5 flex items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold text-slate-900">{s.name}</p>
                      <p className="text-[11px] text-slate-500 font-mono">
                        {s.cnpj} · Lead time médio {s.avgLeadTimeHours}h
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
              <form onSubmit={handleCreateSupplier} className="pt-3 border-t border-slate-100 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    required
                    aria-label="Nome do fornecedor"
                    value={supplierName}
                    onChange={(e) => setSupplierName(e.target.value)}
                    placeholder="Razão Social do Fornecedor"
                    className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-teal-600"
                  />
                  <input
                    type="text"
                    aria-label="CNPJ do fornecedor"
                    value={supplierCnpj}
                    onChange={(e) => setSupplierCnpj(e.target.value)}
                    placeholder="CNPJ (opcional)"
                    className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl font-mono focus:outline-none focus:border-teal-600"
                  />
                  <input
                    type="email"
                    aria-label="E-mail do fornecedor"
                    value={supplierEmail}
                    onChange={(e) => setSupplierEmail(e.target.value)}
                    placeholder="comercial@fornecedor.com.br"
                    className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-teal-600"
                  />
                  <input
                    type="number"
                    min={1}
                    aria-label="Prazo médio de entrega em horas"
                    value={supplierLeadHours}
                    onChange={(e) => setSupplierLeadHours(Number(e.target.value))}
                    placeholder="Prazo (horas)"
                    className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl font-mono focus:outline-none focus:border-teal-600"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-xl min-h-[40px] transition-colors"
                >
                  Cadastrar Fornecedor
                </button>
              </form>
            </section>

            {/* Locations */}
            <section className="bg-white border border-slate-200/90 rounded-2xl p-6 space-y-5">
              <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2 pb-3 border-b border-slate-100">
                <MapPin className="w-4 h-4 text-teal-700" />
                <span>4. Locais de Estoque (RF12)</span>
              </h2>
              <ul className="divide-y divide-slate-100 text-xs max-h-44 overflow-y-auto">
                {data.locations.map((l) => (
                  <li key={l.id} className="py-2.5 flex items-center justify-between">
                    <span className="font-semibold text-slate-900">{l.name}</span>
                    <span className="font-mono text-slate-500">{l.type}</span>
                  </li>
                ))}
              </ul>
              <form onSubmit={handleCreateLocation} className="pt-3 border-t border-slate-100 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    required
                    aria-label="Nome do novo local"
                    value={locName}
                    onChange={(e) => setLocName(e.target.value)}
                    placeholder="Ex: Consultório 03 (Dermatologia)"
                    className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-teal-600"
                  />
                  <select
                    aria-label="Tipo do local"
                    value={locType}
                    onChange={(e) =>
                      setLocType(e.target.value as 'almoxarifado' | 'consultorio' | 'procedimentos')
                    }
                    className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-teal-600"
                  >
                    <option value="consultorio">Consultório</option>
                    <option value="procedimentos">Sala de Procedimentos</option>
                    <option value="almoxarifado">Almoxarifado</option>
                  </select>
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-xl min-h-[40px] transition-colors"
                >
                  Cadastrar Local
                </button>
              </form>
            </section>
          </div>
        </div>
      )}

      {/* CSV IMPORT / EXPORT */}
      {activeSubTab === 'csv' && (
        <section className="bg-white border border-slate-200/90 rounded-2xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Importação &amp; Exportação Massiva CSV (RF11)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Validação prévia de colunas obrigatórias antes de persistir os lotes no estoque
              </p>
            </div>
            <button
              type="button"
              onClick={handleExportCsv}
              className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl flex items-center gap-1.5 whitespace-nowrap self-start sm:self-auto min-h-[38px]"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Exportar Inventário CSV</span>
            </button>
          </div>

          <div>
            <label htmlFor="csv-textarea" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Conteúdo CSV (separado por ponto-e-vírgula ou vírgula)
            </label>
            <textarea
              id="csv-textarea"
              rows={5}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              className="w-full p-3.5 text-xs font-mono bg-slate-50/70 border border-slate-200 rounded-xl text-slate-800 focus:outline-none focus:border-teal-600"
            />
          </div>

          <div className="p-4 rounded-xl bg-slate-50/80 text-xs space-y-2">
            <p className="font-semibold text-slate-900">
              Pré-validação: {csvPreview.validRows.length} linha(s) válida(s) ·{' '}
              {csvPreview.errors.length} erro(s)
            </p>
            {csvPreview.validRows.map((r) => (
              <p key={r.lineNumber} className="text-emerald-700 font-mono">
                Linha {r.lineNumber}: {r.code} · {r.name} · Lote {r.lotNumber} · {r.quantity}{' '}
                {r.unit} · {formatBRL(r.unitCost)}
              </p>
            ))}
            {csvPreview.errors.map((err) => (
              <p key={err.lineNumber} className="text-red-700 font-mono">
                Erro linha {err.lineNumber}: {err.message}
              </p>
            ))}
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={busy || csvPreview.validRows.length === 0}
              onClick={handleImportCsv}
              className="px-5 py-2.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-xl min-h-[40px] transition-colors"
            >
              Confirmar Importação em Lote ({csvPreview.validRows.length})
            </button>
          </div>
        </section>
      )}

      {/* PARAMETERS */}
      {activeSubTab === 'params' && (
        <section className="bg-white border border-slate-200/90 rounded-2xl p-6 max-w-2xl space-y-5">
          <h2 className="text-base font-semibold text-slate-900 pb-3 border-b border-slate-100">
            Parâmetros de Alçada &amp; Alertas FEFO
          </h2>
          <form onSubmit={handleSaveConfig} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="cfg-alcada" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Alçada Obrigatória do Gestor (R$)
                </label>
                <input
                  id="cfg-alcada"
                  type="number"
                  min={0}
                  value={threshold}
                  onChange={(e) => setThreshold(Number(e.target.value))}
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl font-mono focus:outline-none focus:border-teal-600"
                />
              </div>
              <div>
                <label htmlFor="cfg-sla" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Prazo Padrão de Cotação (horas)
                </label>
                <input
                  id="cfg-sla"
                  type="number"
                  min={1}
                  value={slaHours}
                  onChange={(e) => setSlaHours(Number(e.target.value))}
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl font-mono focus:outline-none focus:border-teal-600"
                />
              </div>
              <div>
                <label htmlFor="cfg-warn" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Faixa Atenção FEFO (máx. dias)
                </label>
                <input
                  id="cfg-warn"
                  type="number"
                  min={2}
                  value={warningDays}
                  onChange={(e) => setWarningDays(Number(e.target.value))}
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl font-mono focus:outline-none focus:border-teal-600"
                />
              </div>
              <div>
                <label htmlFor="cfg-crit" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Faixa Crítico FEFO (máx. dias, &lt; Atenção)
                </label>
                <input
                  id="cfg-crit"
                  type="number"
                  min={1}
                  value={criticalDays}
                  onChange={(e) => setCriticalDays(Number(e.target.value))}
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl font-mono focus:outline-none focus:border-teal-600"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-xl min-h-[40px] transition-colors"
            >
              Salvar Parâmetros
            </button>
          </form>
        </section>
      )}

      {/* Reset Password Modal */}
      {resetUserId && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-pw-title"
          className="fixed inset-0 z-50 bg-slate-900/30 backdrop-blur-[1px] flex items-center justify-center p-4"
        >
          <div className="w-full max-w-sm bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
            <h3 id="reset-pw-title" className="text-base font-bold text-slate-900">
              Redefinir Senha de Acesso
            </h3>
            <form onSubmit={handleResetPassword} className="space-y-4">
              <div>
                <label htmlFor="reset-pw-input" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Nova Senha (mín. 4 caracteres)
                </label>
                <input
                  id="reset-pw-input"
                  type="password"
                  required
                  minLength={4}
                  value={resetPasswordVal}
                  onChange={(e) => setResetPasswordVal(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-teal-600"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setResetUserId(null)}
                  className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-xl"
                >
                  Salvar Nova Senha
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
