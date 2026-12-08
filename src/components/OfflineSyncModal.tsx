import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CloudOff,
  RefreshCw,
  Trash2,
  Wifi,
  X,
} from 'lucide-react';
import type { OfflineOperation, SyncLogEntry } from '../shared/types';

interface OfflineSyncModalProps {
  open: boolean;
  onClose: () => void;
  isOffline: boolean;
  simulatedOffline: boolean;
  onToggleSimulatedOffline: () => void;
  queue: OfflineOperation[];
  syncLogs: SyncLogEntry[];
  syncing: boolean;
  onSyncNow: () => Promise<void>;
  onRemoveOp: (clientOperationId: string) => void;
  onClearSynced: () => void;
}

const STATUS_DISPLAY: Record<
  OfflineOperation['syncStatus'],
  { label: string; textClass: string }
> = {
  aguardando_sincronizacao: {
    label: 'Aguardando sincronização',
    textClass: 'text-amber-700',
  },
  sincronizando: {
    label: 'Sincronizando...',
    textClass: 'text-teal-700',
  },
  sincronizado: {
    label: 'Sincronizado',
    textClass: 'text-emerald-700',
  },
  conflito_revisao: {
    label: 'Conflito — Revisão Necessária',
    textClass: 'text-red-700',
  },
  rejeitado: {
    label: 'Rejeitado pelo Servidor',
    textClass: 'text-red-700',
  },
};

export const OfflineSyncModal: React.FC<OfflineSyncModalProps> = ({
  open,
  onClose,
  isOffline,
  simulatedOffline,
  onToggleSimulatedOffline,
  queue,
  syncLogs,
  syncing,
  onSyncNow,
  onRemoveOp,
  onClearSynced,
}) => {
  if (!open) return null;

  const pendingCount = queue.filter((q) => q.syncStatus === 'aguardando_sincronizacao').length;
  const conflictCount = queue.filter(
    (q) => q.syncStatus === 'conflito_revisao' || q.syncStatus === 'rejeitado',
  ).length;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="offline-sync-title"
      className="fixed inset-0 z-50 bg-slate-900/35 backdrop-blur-[1px] flex items-center justify-center p-4"
    >
      <div className="w-full max-w-2xl max-h-[88vh] bg-white border border-slate-200 rounded-2xl flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-4">
          <div>
            <h2 id="offline-sync-title" className="text-base font-bold text-slate-900">
              Operação Offline &amp; Fila de Sincronização (RF13)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Idempotência por identificador único · Validação estrita no servidor ao reconectar
            </p>
          </div>
          <button
            type="button"
            aria-label="Fechar painel offline"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-6">
          {/* Connection & Action Bar */}
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs">
              {isOffline ? (
                <CloudOff className="w-4 h-4 text-amber-700 shrink-0" />
              ) : (
                <Wifi className="w-4 h-4 text-emerald-700 shrink-0" />
              )}
              <div>
                <p className="font-semibold text-slate-900">
                  {isOffline
                    ? simulatedOffline
                      ? 'Modo Offline Simulado (RF13 ativo)'
                      : 'Sem conexão com o servidor'
                    : 'Conexão online ativa com o servidor'}
                </p>
                <p className="text-slate-500 tabular-nums">
                  {pendingCount} pendente(s) · {conflictCount} conflito(s)
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onToggleSimulatedOffline}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
                  simulatedOffline
                    ? 'bg-amber-50 border-amber-300 text-amber-900'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {simulatedOffline ? 'Reconectar Online' : 'Simular Queda de Rede'}
              </button>

              <button
                type="button"
                disabled={isOffline || syncing || pendingCount + conflictCount === 0}
                onClick={onSyncNow}
                className="px-3.5 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg flex items-center gap-1.5 whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                <span>Sincronizar Agora</span>
              </button>
            </div>
          </div>

          {/* Local Queue */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                Fila Local ({queue.length})
              </h3>
              {queue.some((q) => q.syncStatus === 'sincronizado') && (
                <button
                  type="button"
                  onClick={onClearSynced}
                  className="text-xs font-semibold text-slate-500 hover:text-slate-800"
                >
                  Limpar concluídas
                </button>
              )}
            </div>

            {queue.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl">
                Nenhuma operação na fila local. Quando estiver offline, baixas de kit, devoluções e
                contagens serão armazenadas aqui com segurança.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 border border-slate-200/80 rounded-xl overflow-hidden">
                {queue.map((op) => {
                  const st = STATUS_DISPLAY[op.syncStatus];
                  const isConflict =
                    op.syncStatus === 'conflito_revisao' || op.syncStatus === 'rejeitado';
                  return (
                    <div key={op.clientOperationId} className="p-4 text-xs space-y-1.5 bg-white">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className={`font-semibold ${st.textClass}`}>{st.label}</span>
                            <span aria-hidden="true" className="text-slate-300">
                              ·
                            </span>
                            <span className="font-mono text-[11px] text-slate-500">
                              {op.clientOperationId}
                            </span>
                          </div>
                          <p className="text-sm font-semibold text-slate-900 mt-1">{op.label}</p>
                          <p className="text-[11px] text-slate-500">
                            Por {op.userName} em {new Date(op.createdAt).toLocaleString('pt-BR')}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => onRemoveOp(op.clientOperationId)}
                          title="Remover da fila local"
                          className="p-1.5 text-slate-400 hover:text-red-700 rounded-lg shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {op.serverMessage && (
                        <div
                          className={`mt-2 p-2.5 rounded-lg text-xs flex items-start gap-2 ${
                            isConflict
                              ? 'bg-red-50 text-red-800 border border-red-200'
                              : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                          }`}
                        >
                          {isConflict ? (
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          )}
                          <div>
                            <p className="font-semibold">{op.serverMessage}</p>
                            {op.conflictDetails && (
                              <p className="text-[11px] opacity-90 mt-0.5">{op.conflictDetails}</p>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Server Sync History */}
          {syncLogs.length > 0 && (
            <section className="space-y-2.5">
              <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                Histórico de Sincronização no Servidor ({syncLogs.length})
              </h3>
              <div className="divide-y divide-slate-100 border border-slate-200/80 rounded-xl overflow-hidden max-h-48 overflow-y-auto">
                {syncLogs.slice(0, 12).map((log) => (
                  <div key={log.id} className="px-4 py-2.5 text-xs flex items-start justify-between gap-3">
                    <div>
                      <p className="font-semibold text-slate-800">{log.summary}</p>
                      <p className="text-[11px] font-mono text-slate-400 mt-0.5">
                        {log.clientOperationId} · {log.outcome}
                      </p>
                    </div>
                    <span className="text-[11px] font-mono text-slate-500 whitespace-nowrap">
                      {new Date(log.timestamp).toLocaleTimeString('pt-BR')}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
