import React, { useEffect, useMemo, useState } from 'react';
import type { User as FirebaseUser } from 'firebase/auth';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  AtSign,
  Building2,
  Check,
  Cloud,
  Eye,
  EyeOff,
  Lock,
  Package,
  RefreshCw,
  ShieldCheck,
  ShoppingCart,
  Syringe,
  User,
} from 'lucide-react';
import { api } from '../api/client';
import {
  listOwnedCloudClinics,
  loadClinicWorkspaceFromCloud,
  type CloudClinicSummary,
} from '../services/firestoreSync';
import type { PublicUser, UserRole } from '../shared/types';

interface LoginScreenProps {
  onAuthenticated: (
    token: string,
    user: PublicUser,
    defaultTab?: string,
    accessKeyHandle?: string,
  ) => void;
  firebaseUser?: FirebaseUser | null;
  onConnectGoogle?: () => Promise<void>;
  onDisconnectGoogle?: () => Promise<void>;
}

type ShowcaseStepId = 'catalog' | 'dispense' | 'forecast';

interface ShowcaseStep {
  id: ShowcaseStepId;
  number: string;
  label: string;
  kicker: string;
  title: string;
  summary: string;
  icon: React.ComponentType<{ className?: string }>;
}

const SHOWCASE_STEPS: ShowcaseStep[] = [
  {
    id: 'catalog',
    number: '01',
    label: 'Kits e insumos',
    kicker: 'Organização em cada procedimento',
    title: 'Padronize insumos e kits clínicos',
    summary:
      'Estruture kits por procedimento com quantidades ideais, estoque mínimo e controle por sala.',
    icon: Package,
  },
  {
    id: 'dispense',
    number: '02',
    label: 'Baixa rápida',
    kicker: 'Segurança e agilidade na rotina',
    title: 'Controle automático de validade',
    summary:
      'Na baixa de cada atendimento, o sistema prioriza o lote válido mais próximo do vencimento e evita perdas.',
    icon: Syringe,
  },
  {
    id: 'forecast',
    number: '03',
    label: 'Compras e alertas',
    kicker: 'Previsibilidade financeira e compras',
    title: 'Antecipe reposições com precisão',
    summary:
      'Compare fornecedores lado a lado e receba alertas antes que qualquer insumo falte na clínica.',
    icon: ShoppingCart,
  },
];

const PROFILE_OPTIONS: Array<{ role: UserRole; label: string; hint: string }> = [
  { role: 'manutencao', label: 'Admin', hint: 'Acesso completo e catálogo' },
  { role: 'operacao', label: 'Enfermeira', hint: 'Baixa por kit e estoque' },
  { role: 'gestor', label: 'Gestor', hint: 'Painel, compras e auditoria' },
];

function formatHandleInput(raw: string): string {
  return raw
    .replace(/^@+/, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, '-')
    .replace(/[^a-zA-Z0-9._-]/g, '')
    .toUpperCase()
    .slice(0, 32);
}

function buildSuggestedHandle(clinicName: string): string {
  const cleaned = clinicName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\b(clinica|instituto|centro|medico|odonto|saude|de|da|do|dos|das)\b/gi, ' ')
    .replace(/[^a-zA-Z0-9\s]/g, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .join('');

  const base = (cleaned || 'CLINICA').toUpperCase().slice(0, 14);
  const year = new Date().getFullYear();
  const suffix = Math.floor(10 + Math.random() * 89);
  return `${base}-${year}${suffix}`.slice(0, 24);
}

function getPasswordStrength(pass: string): { level: number; label: string; barColor: string } {
  if (!pass) return { level: 0, label: 'Mínimo de 4 caracteres', barColor: 'bg-slate-200' };
  if (pass.length < 4) return { level: 1, label: 'Muito curta', barColor: 'bg-red-500' };
  if (pass.length < 7) return { level: 2, label: 'Adequada', barColor: 'bg-amber-500' };
  return { level: 3, label: 'Forte', barColor: 'bg-emerald-600' };
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  onAuthenticated,
  firebaseUser = null,
  onConnectGoogle,
  onDisconnectGoogle,
}) => {
  const [mode, setMode] = useState<'login' | 'register_clinic'>('login');
  const [activeShowcase, setActiveShowcase] = useState<ShowcaseStepId>('catalog');

  // Cloud clinics owned strictly by the verified Google user (never other people's clinics)
  const [cloudClinics, setCloudClinics] = useState<CloudClinicSummary[]>([]);
  const [selectedCloudClinic, setSelectedCloudClinic] = useState<CloudClinicSummary | null>(null);
  const [restorePassword, setRestorePassword] = useState('');
  const [loadingCloud, setLoadingCloud] = useState(false);

  // Interactive demo micro-state inside showcase preview
  const [previewDispensed, setPreviewDispensed] = useState(false);

  // Simple handle-style login (unique clinic access key + password)
  const [clinicAccessKey, setClinicAccessKey] = useState('');
  const [password, setPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [profileRole, setProfileRole] = useState<UserRole>('manutencao');
  const [useCustomIdentifier, setUseCustomIdentifier] = useState(false);
  const [identifier, setIdentifier] = useState('');

  // Linear 3-step onboarding wizard state
  const [regStep, setRegStep] = useState<1 | 2 | 3>(1);
  const [newClinicName, setNewClinicName] = useState('');
  const [newClinicCity, setNewClinicCity] = useState('');
  const [newClinicCnpj, setNewClinicCnpj] = useState('');
  const [newAccessKey, setNewAccessKey] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('');
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [starterTemplate, setStarterTemplate] = useState<'em_branco' | 'modelo_clinico'>(
    'modelo_clinico',
  );
  const [createDemoRoles, setCreateDemoRoles] = useState(true);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!firebaseUser || !firebaseUser.emailVerified) {
      setCloudClinics([]);
      setSelectedCloudClinic(null);
      return;
    }
    if (firebaseUser.displayName) {
      setOwnerName((prev) => prev || firebaseUser.displayName || '');
    }
    if (firebaseUser.email) {
      setOwnerEmail((prev) => prev || firebaseUser.email || '');
    }
    let cancelled = false;
    setLoadingCloud(true);
    listOwnedCloudClinics(firebaseUser.uid)
      .then((rows) => {
        if (!cancelled) setCloudClinics(rows);
      })
      .catch(() => {
        if (!cancelled) setCloudClinics([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingCloud(false);
      });
    return () => {
      cancelled = true;
    };
  }, [firebaseUser]);

  const handleRestoreCloudClinic = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !selectedCloudClinic) return;
    if (restorePassword.trim().length < 4) {
      setError('Digite sua senha (mínimo 4 caracteres) para abrir a clínica.');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const backup = await loadClinicWorkspaceFromCloud(
        firebaseUser.uid,
        selectedCloudClinic.clinicId,
      );
      if (!backup) {
        setError('Backup da clínica não encontrado na nuvem.');
        return;
      }
      const res = await api.restoreClinic({
        clinicId: backup.clinicId,
        clinicName: backup.clinicName,
        clinicCity: backup.clinicCity,
        clinicCnpj: backup.clinicCnpj,
        accessKey: backup.accessKeyHandle,
        ownerName: firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Admin',
        ownerEmail: firebaseUser.email || 'admin@clinica.local',
        password: restorePassword.trim(),
        config: backup.config,
        supplies: backup.supplies,
        lots: backup.lots,
        kits: backup.kits,
        locations: backup.locations,
        suppliers: backup.suppliers,
        movements: backup.movements,
        receipts: backup.receipts,
        quarantine: backup.quarantine,
        quotations: backup.quotations,
        inventories: backup.inventories,
        auditLogs: backup.auditLogs,
      });
      onAuthenticated(res.token, res.user, 'admin-catalog', backup.accessKeyHandle);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao abrir clínica salva na nuvem.');
    } finally {
      setSubmitting(false);
    }
  };

  const currentShowcase = useMemo(
    () => SHOWCASE_STEPS.find((s) => s.id === activeShowcase) || SHOWCASE_STEPS[0],
    [activeShowcase],
  );

  const strength = useMemo(() => getPasswordStrength(ownerPassword), [ownerPassword]);

  const switchMode = (next: 'login' | 'register_clinic') => {
    setMode(next);
    setError(null);
    if (next === 'register_clinic') {
      setRegStep(1);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const formattedKey = formatHandleInput(clinicAccessKey);
    if (formattedKey.length < 4) {
      setError('Informe a chave de acesso da clínica (mínimo 4 caracteres).');
      return;
    }
    if (!password) {
      setError('Digite sua senha de acesso.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.login({
        accessKey: formattedKey,
        password,
        profileRole: useCustomIdentifier && identifier.trim() ? undefined : profileRole,
        identifier: useCustomIdentifier && identifier.trim() ? identifier.trim() : undefined,
      });
      onAuthenticated(res.token, res.user, undefined, formattedKey);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Chave de acesso, perfil ou senha inválidos.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleNextRegStep = () => {
    setError(null);
    if (regStep === 1) {
      if (newClinicName.trim().length < 3) {
        setError('Informe o nome da clínica (mínimo 3 caracteres).');
        return;
      }
      if (newClinicCity.trim().length < 2) {
        setError('Informe a cidade ou unidade da clínica.');
        return;
      }
      const cleanKey = formatHandleInput(newAccessKey);
      if (cleanKey.length < 4) {
        setError('Crie uma chave de acesso única com pelo menos 4 caracteres.');
        return;
      }
      setNewAccessKey(cleanKey);
      setRegStep(2);
      return;
    }

    if (regStep === 2) {
      if (ownerName.trim().length < 2) {
        setError('Informe o nome do responsável pela clínica.');
        return;
      }
      if (!ownerEmail.trim() || !ownerEmail.includes('@')) {
        setError('Informe um e-mail válido para acesso.');
        return;
      }
      if (ownerPassword.trim().length < 4) {
        setError('Crie uma senha com pelo menos 4 caracteres.');
        return;
      }
      setRegStep(3);
    }
  };

  const handleRegisterClinicSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (regStep < 3) {
      handleNextRegStep();
      return;
    }

    setError(null);
    const cleanKey = formatHandleInput(newAccessKey);
    setSubmitting(true);
    try {
      const res = await api.registerClinic({
        clinicName: newClinicName.trim(),
        clinicCity: newClinicCity.trim(),
        clinicCnpj: newClinicCnpj.trim() || undefined,
        accessKey: cleanKey,
        ownerName: ownerName.trim(),
        ownerEmail: ownerEmail.trim(),
        password: ownerPassword.trim(),
        starterTemplate,
        createDemoRoles,
      });
      onAuthenticated(res.token, res.user, 'admin-catalog', cleanKey);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao cadastrar nova clínica.';
      setError(msg);
      if (msg.toLowerCase().includes('chave de acesso')) {
        setRegStep(1);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen w-full overflow-x-clip grid grid-cols-1 lg:grid-cols-12 bg-[#f5f7f9] text-slate-900">
      {/* Left Interactive Brand & Linear Flow Panel */}
      <aside className="hidden lg:flex lg:col-span-6 xl:col-span-7 min-w-0 relative overflow-clip bg-gradient-to-br from-[#042f2e] via-[#0b4f4a] to-[#0e7490] text-white flex-col justify-between p-10 xl:p-14">
        {/* Subtle architectural grid & soft ambient illumination */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[0.07]"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(255,255,255,0.5) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.5) 1px, transparent 1px)',
            backgroundSize: '48px 48px',
          }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -right-24 w-[420px] h-[420px] rounded-full bg-cyan-400/20 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-28 -left-20 w-[380px] h-[380px] rounded-full bg-emerald-400/20 blur-3xl"
        />

        {/* Brand Header */}
        <div className="relative z-10 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-white text-teal-900 font-bold text-sm tracking-tight flex items-center justify-center shadow-sm">
            D+V
          </div>
          <span className="text-xl font-bold tracking-tight text-white whitespace-nowrap">
            DDV CLINIC
          </span>
        </div>

        {/* Hero Copy + Interactive Value Showcase */}
        <div className="relative z-10 max-w-xl my-auto py-8">
          <h1 className="text-4xl xl:text-[44px] font-bold tracking-tight leading-[1.12] text-white [text-wrap:balance]">
            Controle completo de insumos, validades e custos da sua clínica.
          </h1>
          <p className="mt-4 text-[15px] text-teal-100/90 leading-relaxed max-w-lg">
            Centralize estoque, kits de procedimentos e compras em uma única plataforma pensada para
            reduzir desperdícios e dar previsibilidade à gestão clínica.
          </p>

          {/* Interactive Step Selector */}
          <div className="mt-9">
            <div
              className="grid grid-cols-3 gap-2 p-1.5 rounded-2xl bg-white/10 backdrop-blur-sm border border-white/15"
              role="tablist"
              aria-label="Recursos principais da plataforma"
            >
              {SHOWCASE_STEPS.map((step) => {
                const Icon = step.icon;
                const active = step.id === activeShowcase;
                return (
                  <button
                    key={step.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setActiveShowcase(step.id)}
                    className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-white text-teal-950 shadow-sm'
                        : 'text-teal-50/90 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{step.number}. {step.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Interactive Live Preview Surface */}
            <div className="mt-4 rounded-2xl bg-slate-950/35 backdrop-blur-md border border-white/15 p-6 min-h-[218px] flex flex-col justify-between">
              <AnimatePresence mode="wait">
                <motion.div
                  key={currentShowcase.id}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                  className="space-y-4"
                >
                  <div>
                    <p className="text-xs font-medium text-cyan-200/95">
                      {currentShowcase.kicker}
                    </p>
                    <h2 className="mt-1 text-lg font-semibold text-white">
                      {currentShowcase.title}
                    </h2>
                    <p className="mt-1 text-xs text-teal-100/80 leading-relaxed">
                      {currentShowcase.summary}
                    </p>
                  </div>

                  {currentShowcase.id === 'catalog' && (
                    <div className="divide-y divide-white/10 border-t border-white/10 pt-2 text-xs">
                      <div className="py-2 flex items-center justify-between gap-4">
                        <span className="font-medium text-white">Kit Procedimento Estéril</span>
                        <span className="font-mono tabular-nums text-teal-100/90">
                          4 itens · Mín. 20 un
                        </span>
                      </div>
                      <div className="py-2 flex items-center justify-between gap-4">
                        <span className="font-medium text-white">Kit Sutura Ambulatorial</span>
                        <span className="font-mono tabular-nums text-teal-100/90">
                          5 itens · Mín. 15 un
                        </span>
                      </div>
                    </div>
                  )}

                  {currentShowcase.id === 'dispense' && (
                    <div className="border-t border-white/10 pt-3 flex items-center justify-between gap-4">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white">
                          Lote L-204 · Val. 08/2026
                        </p>
                        <p className="text-[11px] text-teal-100/80 font-mono tabular-nums mt-0.5">
                          Saldo atual: {previewDispensed ? '48' : '50'} un (seleção FEFO automática)
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setPreviewDispensed((prev) => !prev)}
                        className={`px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                          previewDispensed
                            ? 'bg-emerald-400 text-teal-950'
                            : 'bg-white text-teal-950 hover:bg-teal-50'
                        }`}
                      >
                        {previewDispensed ? 'Baixa simulada ✓' : 'Testar baixa (-2)'}
                      </button>
                    </div>
                  )}

                  {currentShowcase.id === 'forecast' && (
                    <div className="divide-y divide-white/10 border-t border-white/10 pt-2 text-xs">
                      <div className="py-2 flex items-center justify-between gap-4">
                        <span className="text-white font-medium">Luva Nitrílica M</span>
                        <span className="text-amber-300 font-medium tabular-nums">
                          Repor em 6 dias
                        </span>
                      </div>
                      <div className="py-2 flex items-center justify-between gap-4">
                        <span className="text-white font-medium">Menor cotação validada</span>
                        <span className="font-mono tabular-nums text-emerald-300 font-semibold">
                          R$ 1.240,00
                        </span>
                      </div>
                    </div>
                  )}
                </motion.div>
              </AnimatePresence>
            </div>
          </div>
        </div>

        {/* Clean Unboxed Metadata Footer */}
        <div className="relative z-10 flex items-center flex-wrap gap-x-3 gap-y-1 text-xs text-teal-100/75">
          <span>Controle por lote e validade</span>
          <span aria-hidden="true">·</span>
          <span>Redução de perdas</span>
          <span aria-hidden="true">·</span>
          <span>Rastreabilidade completa</span>
        </div>
      </aside>

      {/* Right Clean Auth & Linear Onboarding Workspace */}
      <main className="lg:col-span-6 xl:col-span-5 min-w-0 flex flex-col justify-between px-5 sm:px-10 py-6 sm:py-10">
        {/* Mobile Colored Brand Strip */}
        <div className="lg:hidden mb-6 rounded-2xl bg-gradient-to-r from-[#042f2e] via-[#0f766e] to-[#0e7490] px-5 py-4 text-white">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-white text-teal-900 font-bold text-xs flex items-center justify-center shrink-0">
              D+V
            </div>
            <span className="text-base font-bold tracking-tight whitespace-nowrap">DDV CLINIC</span>
          </div>
          <p className="mt-2 text-xs text-teal-50/90 leading-relaxed">
            Controle completo de insumos, kits e validades para a rotina da sua clínica.
          </p>
        </div>

        <div className="w-full max-w-[440px] mx-auto my-auto">
          <div className="mb-6">
            <h2 className="text-2xl font-bold tracking-tight text-slate-900">
              {mode === 'login' ? 'Acesse sua clínica' : 'Cadastrar nova clínica'}
            </h2>
            <p className="mt-1.5 text-sm text-slate-500">
              {mode === 'login'
                ? 'Informe suas credenciais para continuar.'
                : 'Configure sua unidade em poucos passos.'}
            </p>
          </div>

          {/* Mode Switcher */}
          <div
            className="grid grid-cols-2 gap-1 p-1 bg-slate-200/70 rounded-xl mb-6"
            role="tablist"
            aria-label="Modo de acesso"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              onClick={() => switchMode('login')}
              className={`py-2.5 px-3 text-xs font-semibold rounded-lg transition-all whitespace-nowrap cursor-pointer ${
                mode === 'login'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Entrar na Clínica
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'register_clinic'}
              onClick={() => switchMode('register_clinic')}
              className={`py-2.5 px-3 text-xs font-semibold rounded-lg transition-all whitespace-nowrap flex items-center justify-center gap-1.5 cursor-pointer ${
                mode === 'register_clinic'
                  ? 'bg-white text-teal-800 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Building2 className="w-3.5 h-3.5" />
              <span>Nova Clínica</span>
            </button>
          </div>

          {/* Form Surface */}
          <div className="bg-white border border-slate-200/90 rounded-2xl p-6 sm:p-7 shadow-[0_4px_20px_rgba(15,23,42,0.04)]">
            {mode === 'login' ? (
              <form onSubmit={handleLoginSubmit} className="space-y-4">
                {/* Unique Clinic Access Key (like a player handle) */}
                <div>
                  <label
                    htmlFor="login-access-key"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Chave de Acesso da Clínica
                  </label>
                  <div className="relative">
                    <AtSign className="w-4 h-4 text-teal-700 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="login-access-key"
                      type="text"
                      autoComplete="username"
                      autoCapitalize="characters"
                      required
                      value={clinicAccessKey}
                      onChange={(e) => setClinicAccessKey(formatHandleInput(e.target.value))}
                      placeholder="Ex: VIDA-2026"
                      className="w-full pl-10 pr-3.5 py-3 text-sm font-mono tracking-wide bg-slate-50/70 border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 placeholder:font-sans placeholder:tracking-normal focus:bg-white focus:outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
                    />
                  </div>
                </div>

                {/* Password with visibility toggle */}
                <div>
                  <label
                    htmlFor="login-password"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Senha
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="login-password"
                      type={showLoginPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Digite sua senha"
                      className="w-full pl-10 pr-11 py-3 text-sm bg-slate-50/70 border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
                    />
                    <button
                      type="button"
                      onClick={() => setShowLoginPassword((prev) => !prev)}
                      aria-label={showLoginPassword ? 'Ocultar senha' : 'Mostrar senha'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
                    >
                      {showLoginPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Compact Profile Role Selector (1-click, no dropdown) */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-xs font-semibold text-slate-700">Perfil de acesso</span>
                    <button
                      type="button"
                      onClick={() => {
                        setUseCustomIdentifier((prev) => !prev);
                        setIdentifier('');
                      }}
                      className="text-[11px] font-medium text-teal-700 hover:text-teal-800 hover:underline cursor-pointer"
                    >
                      {useCustomIdentifier ? 'Escolher perfil rápido' : 'Usar e-mail específico'}
                    </button>
                  </div>

                  {!useCustomIdentifier ? (
                    <div
                      className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 rounded-xl"
                      role="radiogroup"
                      aria-label="Perfil de acesso"
                    >
                      {PROFILE_OPTIONS.map((opt) => {
                        const selected = profileRole === opt.role;
                        return (
                          <button
                            key={opt.role}
                            type="button"
                            role="radio"
                            aria-checked={selected}
                            onClick={() => setProfileRole(opt.role)}
                            className={`py-2 px-2 rounded-lg text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                              selected
                                ? 'bg-teal-700 text-white shadow-sm'
                                : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="relative">
                      <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        id="login-identifier"
                        type="text"
                        value={identifier}
                        onChange={(e) => setIdentifier(e.target.value)}
                        placeholder="Seu nome ou e-mail cadastrado"
                        className="w-full pl-10 pr-3.5 py-2.5 text-sm bg-slate-50/70 border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
                      />
                    </div>
                  )}
                </div>

                {error && (
                  <div
                    role="alert"
                    className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-medium text-red-800"
                  >
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-teal-700 to-cyan-700 hover:from-teal-800 hover:to-cyan-800 disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-all min-h-[48px] shadow-[0_2px_10px_rgba(15,118,110,0.22)] cursor-pointer"
                >
                  <span>{submitting ? 'Entrando...' : 'Entrar no Sistema'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>

                <div className="pt-3 border-t border-slate-100 space-y-3">
                  {firebaseUser?.emailVerified ? (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-[11px] text-slate-600">
                        <span className="flex items-center gap-1.5 font-medium text-emerald-800 truncate">
                          <Cloud className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">{firebaseUser.email}</span>
                        </span>
                        {onDisconnectGoogle && (
                          <button
                            type="button"
                            onClick={() => void onDisconnectGoogle()}
                            className="text-slate-500 hover:text-slate-800 underline shrink-0 cursor-pointer"
                          >
                            Desconectar
                          </button>
                        )}
                      </div>
                      {loadingCloud ? (
                        <p className="text-[11px] text-slate-400">Buscando suas clínicas salvas...</p>
                      ) : cloudClinics.length > 0 ? (
                        <div className="space-y-1.5">
                          <p className="text-[11px] font-semibold text-slate-600">
                            Suas clínicas na nuvem:
                          </p>
                          {cloudClinics.map((cc) => (
                            <button
                              key={cc.clinicId}
                              type="button"
                              onClick={() => {
                                setSelectedCloudClinic(cc);
                                setClinicAccessKey(cc.accessKeyHandle);
                                setError(null);
                              }}
                              className={`w-full flex items-center justify-between px-3 py-2 rounded-xl border text-left text-xs transition-colors cursor-pointer ${
                                selectedCloudClinic?.clinicId === cc.clinicId
                                  ? 'bg-teal-50 border-teal-700 text-teal-950'
                                  : 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-slate-100'
                              }`}
                            >
                              <span className="font-semibold truncate">{cc.clinicName}</span>
                              <span className="font-mono text-[11px] text-teal-700 shrink-0">
                                @{cc.accessKeyHandle}
                              </span>
                            </button>
                          ))}
                          {selectedCloudClinic && (
                            <div className="flex items-center gap-2 pt-1">
                              <input
                                type="password"
                                value={restorePassword}
                                onChange={(e) => setRestorePassword(e.target.value)}
                                placeholder="Senha da clínica"
                                className="flex-1 px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-teal-700"
                              />
                              <button
                                type="button"
                                disabled={submitting}
                                onClick={(e) => void handleRestoreCloudClinic(e)}
                                className="px-3 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-xl whitespace-nowrap cursor-pointer"
                              >
                                Abrir
                              </button>
                            </div>
                          )}
                        </div>
                      ) : (
                        <p className="text-[11px] text-slate-500">
                          Conta conectada. Crie ou entre em uma clínica para salvar automaticamente.
                        </p>
                      )}
                    </div>
                  ) : (
                    onConnectGoogle && (
                      <button
                        type="button"
                        onClick={() => void onConnectGoogle()}
                        className="w-full py-2.5 px-3 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-700 flex items-center justify-center gap-2 transition-colors cursor-pointer"
                      >
                        <Cloud className="w-3.5 h-3.5 text-teal-700" />
                        <span>Conectar Google (Salvar na nuvem)</span>
                      </button>
                    )
                  )}

                  <div className="flex items-center justify-center gap-1.5 text-xs text-slate-500">
                    <span>Não tem uma chave ainda?</span>
                    <button
                      type="button"
                      onClick={() => switchMode('register_clinic')}
                      className="font-semibold text-teal-700 hover:text-teal-800 underline-offset-2 hover:underline cursor-pointer"
                    >
                      Criar nova clínica
                    </button>
                  </div>
                </div>
              </form>
            ) : (
              <form onSubmit={handleRegisterClinicSubmit} className="space-y-4">
                {/* Linear 3-Step Indicator */}
                <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
                  {[
                    { num: 1 as const, label: 'Clínica' },
                    { num: 2 as const, label: 'Acesso' },
                    { num: 3 as const, label: 'Catálogo' },
                  ].map((s, i) => {
                    const done = regStep > s.num;
                    const active = regStep === s.num;
                    return (
                      <React.Fragment key={s.num}>
                        <button
                          type="button"
                          disabled={s.num > regStep}
                          onClick={() => {
                            if (s.num < regStep) {
                              setError(null);
                              setRegStep(s.num);
                            }
                          }}
                          className={`flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap ${
                            active
                              ? 'text-teal-800'
                              : done
                                ? 'text-emerald-700 cursor-pointer hover:underline'
                                : 'text-slate-400 cursor-default'
                          }`}
                        >
                          <span
                            className={`w-5 h-5 rounded-full text-[11px] font-bold flex items-center justify-center shrink-0 tabular-nums ${
                              done
                                ? 'bg-emerald-600 text-white'
                                : active
                                  ? 'bg-teal-700 text-white'
                                  : 'bg-slate-100 text-slate-500'
                            }`}
                          >
                            {done ? <Check className="w-3 h-3" /> : s.num}
                          </span>
                          <span>{s.label}</span>
                        </button>
                        {i < 2 && (
                          <div
                            aria-hidden="true"
                            className={`flex-1 h-px ${
                              regStep > s.num ? 'bg-emerald-500' : 'bg-slate-200'
                            }`}
                          />
                        )}
                      </React.Fragment>
                    );
                  })}
                </div>

                {regStep === 1 && (
                  <div className="space-y-3.5">
                    <div>
                      <label
                        htmlFor="reg-clinic-name"
                        className="block text-xs font-semibold text-slate-700 mb-1"
                      >
                        Nome da Clínica
                      </label>
                      <input
                        id="reg-clinic-name"
                        type="text"
                        required
                        minLength={3}
                        value={newClinicName}
                        onChange={(e) => setNewClinicName(e.target.value)}
                        placeholder="Ex: Clínica Vida Plena"
                        className="w-full px-3.5 py-2.5 text-sm bg-slate-50/70 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="reg-clinic-city"
                        className="block text-xs font-semibold text-slate-700 mb-1"
                      >
                        Cidade / Unidade
                      </label>
                      <input
                        id="reg-clinic-city"
                        type="text"
                        required
                        minLength={2}
                        value={newClinicCity}
                        onChange={(e) => setNewClinicCity(e.target.value)}
                        placeholder="Ex: Salvador - BA"
                        className="w-full px-3.5 py-2.5 text-sm bg-slate-50/70 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label
                          htmlFor="reg-access-key"
                          className="text-xs font-semibold text-slate-700"
                        >
                          Chave de Acesso Única
                        </label>
                        <button
                          type="button"
                          onClick={() => setNewAccessKey(buildSuggestedHandle(newClinicName))}
                          className="text-[11px] font-semibold text-teal-700 hover:text-teal-800 flex items-center gap-1 cursor-pointer"
                        >
                          <RefreshCw className="w-3 h-3" />
                          <span>Sugerir chave</span>
                        </button>
                      </div>
                      <div className="relative">
                        <AtSign className="w-4 h-4 text-teal-700 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          id="reg-access-key"
                          type="text"
                          required
                          minLength={4}
                          maxLength={32}
                          value={newAccessKey}
                          onChange={(e) => setNewAccessKey(formatHandleInput(e.target.value))}
                          placeholder="Ex: VIDA-2026"
                          className="w-full pl-10 pr-3.5 py-2.5 text-sm font-mono tracking-wide bg-slate-50/70 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
                        />
                      </div>
                      <p className="mt-1 text-[11px] text-slate-500">
                        Exclusiva da sua clínica. Sua equipe usará{' '}
                        <span className="font-mono font-semibold text-slate-700">
                          @{newAccessKey || 'SUA-CHAVE'}
                        </span>{' '}
                        para entrar.
                      </p>
                    </div>

                    <div>
                      <label
                        htmlFor="reg-clinic-cnpj"
                        className="block text-xs font-semibold text-slate-700 mb-1"
                      >
                        CNPJ (Opcional)
                      </label>
                      <input
                        id="reg-clinic-cnpj"
                        type="text"
                        value={newClinicCnpj}
                        onChange={(e) => setNewClinicCnpj(e.target.value)}
                        placeholder="00.000.000/0001-00"
                        className="w-full px-3.5 py-2.5 text-sm font-mono bg-slate-50/70 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
                      />
                    </div>
                  </div>
                )}

                {regStep === 2 && (
                  <div className="space-y-3.5">
                    <div>
                      <label
                        htmlFor="reg-owner-name"
                        className="block text-xs font-semibold text-slate-700 mb-1"
                      >
                        Nome do Responsável
                      </label>
                      <input
                        id="reg-owner-name"
                        type="text"
                        required
                        value={ownerName}
                        onChange={(e) => setOwnerName(e.target.value)}
                        placeholder="Seu nome completo"
                        className="w-full px-3.5 py-2.5 text-sm bg-slate-50/70 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="reg-owner-email"
                        className="block text-xs font-semibold text-slate-700 mb-1"
                      >
                        E-mail de Acesso
                      </label>
                      <input
                        id="reg-owner-email"
                        type="email"
                        required
                        value={ownerEmail}
                        onChange={(e) => setOwnerEmail(e.target.value)}
                        placeholder="nome@suaclinica.com.br"
                        className="w-full px-3.5 py-2.5 text-sm bg-slate-50/70 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="reg-owner-pass"
                        className="block text-xs font-semibold text-slate-700 mb-1"
                      >
                        Senha de Acesso
                      </label>
                      <div className="relative">
                        <input
                          id="reg-owner-pass"
                          type={showRegPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          required
                          minLength={4}
                          value={ownerPassword}
                          onChange={(e) => setOwnerPassword(e.target.value)}
                          placeholder="Crie sua senha (mín. 4 caracteres)"
                          className="w-full pl-3.5 pr-11 py-2.5 text-sm bg-slate-50/70 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
                        />
                        <button
                          type="button"
                          onClick={() => setShowRegPassword((prev) => !prev)}
                          aria-label={showRegPassword ? 'Ocultar senha' : 'Mostrar senha'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
                        >
                          {showRegPassword ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                      <div className="mt-2 flex items-center gap-2">
                        <div className="flex-1 grid grid-cols-3 gap-1">
                          {[1, 2, 3].map((bar) => (
                            <span
                              key={bar}
                              className={`h-1 rounded-full transition-colors ${
                                strength.level >= bar ? strength.barColor : 'bg-slate-200'
                              }`}
                            />
                          ))}
                        </div>
                        <span className="text-[11px] text-slate-500 whitespace-nowrap">
                          {strength.label}
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                {regStep === 3 && (
                  <div className="space-y-3.5">
                    <div className="space-y-2">
                      <span className="block text-xs font-semibold text-slate-700">
                        Como deseja começar?
                      </span>
                      <button
                        type="button"
                        onClick={() => setStarterTemplate('modelo_clinico')}
                        className={`w-full text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
                          starterTemplate === 'modelo_clinico'
                            ? 'bg-teal-50/70 border-teal-700 text-slate-900'
                            : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold">Modelo pronto</span>
                          <span className="text-[11px] font-medium text-teal-800">
                            Recomendado
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          Carrega insumos e kits de exemplo para testar rapidamente.
                        </p>
                      </button>

                      <button
                        type="button"
                        onClick={() => setStarterTemplate('em_branco')}
                        className={`w-full text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
                          starterTemplate === 'em_branco'
                            ? 'bg-teal-50/70 border-teal-700 text-slate-900'
                            : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                        }`}
                      >
                        <span className="text-xs font-semibold block">Ambiente limpo</span>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          Comece do zero cadastrando apenas seus insumos e kits.
                        </p>
                      </button>
                    </div>

                    <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer py-1">
                      <input
                        type="checkbox"
                        checked={createDemoRoles}
                        onChange={(e) => setCreateDemoRoles(e.target.checked)}
                        className="mt-0.5 accent-teal-700"
                      />
                      <span>
                        Criar perfis <strong>Enfermeira</strong> e <strong>Gestor</strong> com a
                        mesma senha inicial para testar a equipe
                      </span>
                    </label>

                    <div className="pt-3 border-t border-slate-100 space-y-1 text-xs text-slate-600">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-500">Clínica</span>
                        <span className="font-semibold text-slate-900 truncate">
                          {newClinicName}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-500">Chave única</span>
                        <span className="font-mono font-semibold text-teal-800">
                          @{newAccessKey}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-500">Responsável</span>
                        <span className="font-medium text-slate-800 truncate">{ownerName}</span>
                      </div>
                    </div>
                  </div>
                )}

                {error && (
                  <div
                    role="alert"
                    className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-medium text-red-800"
                  >
                    {error}
                  </div>
                )}

                <div className="flex items-center gap-2 pt-1">
                  {regStep > 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setRegStep((prev) => (prev === 3 ? 2 : 1));
                      }}
                      className="px-4 py-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold flex items-center gap-1.5 min-h-[46px] cursor-pointer whitespace-nowrap"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Voltar</span>
                    </button>
                  )}

                  {regStep < 3 ? (
                    <button
                      key="wizard-next-step"
                      type="button"
                      onClick={handleNextRegStep}
                      className="flex-1 py-3 px-4 rounded-xl bg-gradient-to-r from-teal-700 to-cyan-700 hover:from-teal-800 hover:to-cyan-800 text-white text-sm font-semibold flex items-center justify-center gap-2 min-h-[46px] cursor-pointer whitespace-nowrap"
                    >
                      <span>Continuar</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  ) : (
                    <button
                      key="wizard-submit-clinic"
                      type="submit"
                      disabled={submitting}
                      className="flex-1 py-3 px-4 rounded-xl bg-gradient-to-r from-teal-700 to-cyan-700 hover:from-teal-800 hover:to-cyan-800 disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 min-h-[46px] cursor-pointer whitespace-nowrap"
                    >
                      <span>{submitting ? 'Criando...' : 'Criar Clínica e Acessar'}</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </form>
            )}
          </div>
        </div>

        {/* Quiet Security Footer */}
        <p className="mt-6 text-[11px] text-slate-500 flex items-center justify-center gap-1.5 text-center">
          <ShieldCheck className="w-3.5 h-3.5 text-teal-700 shrink-0" />
          <span>Ambiente privado e protegido por clínica.</span>
        </p>
      </main>
    </div>
  );
};
