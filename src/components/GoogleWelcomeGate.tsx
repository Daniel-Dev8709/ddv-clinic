import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  Building2,
  Check,
  Cloud,
  Database,
  Layers,
  Lock,
  ShieldCheck,
} from 'lucide-react';

interface GoogleWelcomeGateProps {
  onContinueWithGoogle: () => Promise<void>;
  onSkipToLogin: () => void;
  connecting: boolean;
  error: string | null;
}

const STEPS = [
  {
    number: '01',
    title: 'Conecte sua conta Google',
    description:
      'Sua conta protege o acesso e garante que todo o banco de dados da clínica fique salvo na nuvem.',
    highlight: 'Proteção imediata e zero configuração técnica',
    icon: ShieldCheck,
  },
  {
    number: '02',
    title: 'Configure ou acesse sua clínica',
    description:
      'Na próxima tela, cadastre sua unidade em 3 passos ou entre diretamente com a sua chave e senha.',
    highlight: 'Kits, insumos, fornecedores e equipe organizados',
    icon: Building2,
  },
  {
    number: '03',
    title: 'Sincronização automática',
    description:
      'Cada baixa de kit, entrada de lote e cotação aprovada é gravada automaticamente em tempo real.',
    highlight: 'Dados sempre disponíveis em qualquer dispositivo',
    icon: Database,
  },
];

const GoogleMark: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path
      fill="#4285F4"
      d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.08 3.56-5.15 3.56-8.65Z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3a7.17 7.17 0 0 1-10.67-3.77H1.4v3.09A12 12 0 0 0 12 24Z"
    />
    <path
      fill="#FBBC05"
      d="M5.39 14.32a7.21 7.21 0 0 1 0-4.64V6.59H1.4a12 12 0 0 0 0 10.82l3.99-3.09Z"
    />
    <path
      fill="#EA4335"
      d="M12 4.75c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.4 6.59l3.99 3.09A7.17 7.17 0 0 1 12 4.75Z"
    />
  </svg>
);

export const GoogleWelcomeGate: React.FC<GoogleWelcomeGateProps> = ({
  onContinueWithGoogle,
  onSkipToLogin,
  connecting,
  error,
}) => {
  const [activeStep, setActiveStep] = useState(0);
  const [autoCycle, setAutoCycle] = useState(true);

  useEffect(() => {
    if (!autoCycle) return;
    const id = window.setInterval(() => {
      setActiveStep((prev) => (prev + 1) % STEPS.length);
    }, 4200);
    return () => window.clearInterval(id);
  }, [autoCycle]);

  return (
    <div className="min-h-screen w-full overflow-x-clip relative bg-gradient-to-br from-[#032625] via-[#0a4b47] to-[#0e7490] text-white flex flex-col">
      {/* Subtle architectural grid & soft animated radial glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.07]"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(255,255,255,0.5) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.5) 1px, transparent 1px)',
          backgroundSize: '52px 52px',
        }}
      />
      <motion.div
        aria-hidden="true"
        animate={{ scale: [1, 1.08, 1], opacity: [0.22, 0.32, 0.22] }}
        transition={{ duration: 9, repeat: Infinity, ease: 'easeInOut' }}
        className="pointer-events-none absolute -top-32 right-[12%] w-[480px] h-[480px] rounded-full bg-cyan-300/25 blur-3xl"
      />
      <motion.div
        aria-hidden="true"
        animate={{ scale: [1, 1.1, 1], opacity: [0.18, 0.28, 0.18] }}
        transition={{ duration: 11, repeat: Infinity, ease: 'easeInOut', delay: 1 }}
        className="pointer-events-none absolute -bottom-36 -left-24 w-[460px] h-[460px] rounded-full bg-emerald-400/25 blur-3xl"
      />

      {/* Clean Minimal Top Bar */}
      <header className="relative z-10 w-full max-w-[1220px] mx-auto px-6 sm:px-10 h-20 flex items-center justify-between gap-6">
        <div className="flex items-center gap-3 shrink-0">
          <div className="w-10 h-10 rounded-xl bg-white text-teal-950 font-bold text-sm tracking-tight flex items-center justify-center shadow-sm">
            D+V
          </div>
          <span className="text-lg font-bold tracking-tight text-white whitespace-nowrap">
            DDV CLINIC
          </span>
        </div>

        <button
          type="button"
          onClick={onSkipToLogin}
          className="text-xs sm:text-sm font-medium text-teal-50/90 hover:text-white underline-offset-4 hover:underline transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          Já tenho acesso
        </button>
      </header>

      {/* Main Dynamic Split Content */}
      <main className="relative z-10 flex-1 w-full max-w-[1220px] mx-auto px-6 sm:px-10 py-6 sm:py-10 flex items-center">
        <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
          {/* Left Column: Value Headline & Interactive Linear Steps */}
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
            className="lg:col-span-7 space-y-8 min-w-0"
          >
            <div className="space-y-4 max-w-xl">
              <p className="text-xs font-semibold text-cyan-200 tracking-wide">
                Plataforma de gestão de insumos clínicos
              </p>
              <h1 className="text-3xl sm:text-4xl xl:text-[48px] font-bold tracking-tight leading-[1.1] text-white [text-wrap:balance]">
                Seu estoque clínico seguro e salvo na nuvem desde o primeiro clique.
              </h1>
              <p className="text-sm sm:text-base text-teal-100/90 leading-relaxed">
                Inicie conectando uma conta Google para ativar o banco de dados privado da sua
                clínica e avance direto para a tela de acesso ou cadastro.
              </p>
            </div>

            {/* Interactive Step List */}
            <div className="space-y-2.5 max-w-xl" role="tablist" aria-label="Etapas iniciais">
              {STEPS.map((step, idx) => {
                const Icon = step.icon;
                const isActive = idx === activeStep;
                return (
                  <button
                    key={step.number}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => {
                      setAutoCycle(false);
                      setActiveStep(idx);
                    }}
                    className={`w-full text-left rounded-2xl p-4 sm:p-5 border transition-all cursor-pointer ${
                      isActive
                        ? 'bg-white/14 border-white/30 shadow-[0_8px_28px_rgba(3,38,37,0.28)]'
                        : 'bg-white/[0.04] border-white/10 hover:bg-white/[0.08] hover:border-white/20'
                    }`}
                  >
                    <div className="flex items-start gap-4">
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                          isActive
                            ? 'bg-white text-teal-950'
                            : 'bg-white/10 text-teal-100'
                        }`}
                      >
                        <Icon className="w-5 h-5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <h2 className="text-sm sm:text-[15px] font-semibold text-white">
                            {step.number}. {step.title}
                          </h2>
                          {isActive && (
                            <span className="text-[11px] font-medium text-cyan-200 hidden sm:inline whitespace-nowrap">
                              {step.highlight}
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-xs sm:text-[13px] text-teal-100/80 leading-relaxed">
                          {step.description}
                        </p>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </motion.div>

          {/* Right Column: High-Impact Google Cloud Action Card */}
          <motion.div
            initial={{ opacity: 0, y: 18, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.45, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
            className="lg:col-span-5 min-w-0"
          >
            <div className="w-full max-w-[440px] mx-auto bg-white text-slate-900 rounded-3xl p-7 sm:p-9 shadow-[0_24px_64px_rgba(2,28,27,0.38)] border border-white/60">
              {/* Visual 3-Node Connection Flow */}
              <div className="flex items-center justify-between gap-2 pb-6 mb-6 border-b border-slate-100">
                <div className="flex flex-col items-center gap-1.5">
                  <div className="w-11 h-11 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-center shadow-xs">
                    <GoogleMark className="w-5 h-5" />
                  </div>
                  <span className="text-[11px] font-semibold text-slate-700">Google</span>
                </div>

                <div className="flex-1 h-0.5 bg-slate-100 rounded-full overflow-hidden relative -mt-4">
                  <motion.div
                    animate={{ x: ['-100%', '100%'] }}
                    transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
                    className="w-1/2 h-full bg-gradient-to-r from-teal-500 to-cyan-500 rounded-full"
                  />
                </div>

                <div className="flex flex-col items-center gap-1.5">
                  <div className="w-11 h-11 rounded-2xl bg-teal-50 border border-teal-200/80 text-teal-800 flex items-center justify-center">
                    <Cloud className="w-5 h-5" />
                  </div>
                  <span className="text-[11px] font-semibold text-teal-900">Nuvem</span>
                </div>

                <div className="flex-1 h-0.5 bg-slate-100 rounded-full overflow-hidden relative -mt-4">
                  <motion.div
                    animate={{ x: ['-100%', '100%'] }}
                    transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut', delay: 0.4 }}
                    className="w-1/2 h-full bg-gradient-to-r from-cyan-500 to-emerald-500 rounded-full"
                  />
                </div>

                <div className="flex flex-col items-center gap-1.5">
                  <div className="w-11 h-11 rounded-2xl bg-teal-700 text-white font-bold text-xs flex items-center justify-center shadow-xs">
                    D+V
                  </div>
                  <span className="text-[11px] font-semibold text-slate-700">Clínica</span>
                </div>
              </div>

              <div className="text-center space-y-2 mb-7">
                <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
                  Ative seu banco de dados
                </h2>
                <p className="text-xs sm:text-sm text-slate-500 leading-relaxed">
                  Use sua conta Google para criar e proteger o ambiente da clínica. Em seguida, você
                  segue para a tela normal de login e cadastro.
                </p>
              </div>

              {error && (
                <div
                  role="alert"
                  className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-medium text-red-800"
                >
                  {error}
                </div>
              )}

              {/* Primary Interactive Google CTA */}
              <motion.button
                type="button"
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.99 }}
                disabled={connecting}
                onClick={() => void onContinueWithGoogle()}
                className="w-full py-3.5 px-5 rounded-2xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-3 shadow-[0_10px_24px_rgba(15,23,42,0.18)] transition-colors min-h-[54px] cursor-pointer"
              >
                <span className="w-7 h-7 rounded-lg bg-white flex items-center justify-center shrink-0">
                  <GoogleMark className="w-4 h-4" />
                </span>
                <span>{connecting ? 'Conectando com Google...' : 'Continuar com Google'}</span>
                <ArrowRight className="w-4 h-4 ml-auto opacity-80" />
              </motion.button>

              {/* Clean Benefit List */}
              <ul className="mt-6 space-y-2.5 text-xs text-slate-600">
                <li className="flex items-center gap-2.5">
                  <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Backup automático de insumos, kits e validades</span>
                </li>
                <li className="flex items-center gap-2.5">
                  <Lock className="w-4 h-4 text-teal-700 shrink-0" />
                  <span>Acesso isolado — somente sua clínica vê seus dados</span>
                </li>
                <li className="flex items-center gap-2.5">
                  <Layers className="w-4 h-4 text-cyan-700 shrink-0" />
                  <span>Recupere tudo em qualquer computador ou celular</span>
                </li>
              </ul>

              {/* Subtle Secondary Escape Hatch */}
              <div className="mt-7 pt-5 border-t border-slate-100 text-center">
                <button
                  type="button"
                  onClick={onSkipToLogin}
                  className="text-xs font-medium text-slate-500 hover:text-teal-800 transition-colors cursor-pointer"
                >
                  Continuar sem conta Google por enquanto →
                </button>
              </div>
            </div>
          </motion.div>
        </div>
      </main>

      {/* Quiet Unboxed Footer */}
      <footer className="relative z-10 w-full max-w-[1220px] mx-auto px-6 sm:px-10 py-5 flex items-center justify-between flex-wrap gap-3 text-xs text-teal-100/70">
        <span>DDV CLINIC · Gestão inteligente de insumos</span>
        <span>Controle por lote · Redução de perdas · Auditoria completa</span>
      </footer>
    </div>
  );
};
