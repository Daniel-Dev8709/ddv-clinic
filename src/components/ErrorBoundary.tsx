import React from 'react';
import { RefreshCw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let friendly = 'Ocorreu um erro inesperado ao processar os dados.';
    try {
      const parsed = JSON.parse(error.message) as { error?: string; operationType?: string };
      if (parsed?.error?.toLowerCase().includes('permission')) {
        friendly =
          'Permissão insuficiente no banco de dados em nuvem. Faça login com sua conta Google verificada e tente novamente.';
      } else if (parsed?.error?.toLowerCase().includes('quota')) {
        friendly =
          'Limite diário gratuito do banco de dados atingido. A cota é renovada automaticamente no próximo ciclo.';
      }
    } catch {
      if (error.message) {
        friendly = error.message;
      }
    }
    return { hasError: true, message: friendly };
  }

  componentDidCatch(error: Error): void {
    console.error('App ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#f5f7f9] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-6 space-y-4 shadow-sm">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-teal-700 text-white font-bold text-xs flex items-center justify-center">
                D+V
              </div>
              <span className="text-base font-bold text-slate-900">DDV CLINIC</span>
            </div>
            <h1 className="text-base font-semibold text-slate-900">
              Não foi possível concluir a operação
            </h1>
            <p className="text-xs text-slate-600 leading-relaxed">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="w-full py-2.5 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Recarregar aplicação</span>
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
