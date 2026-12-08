import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  BrainCircuit,
  CheckCircle2,
  FileCheck2,
  ShieldAlert,
  TrendingUp,
} from 'lucide-react';
import { api } from '../api/client';
import {
  classifyExpiryRisk,
  computeFinancialKpis,
  formatBRL,
} from '../shared/clinicRules';
import type { ClinicBootstrapPayload, PurchaseRecommendation } from '../shared/types';

interface DrRobertoDashboardProps {
  token: string;
  data: ClinicBootstrapPayload;
  onNavigate: (tab: string) => void;
  onQuickDecideQuotation: (id: string, decision: 'aprovada' | 'rejeitada') => Promise<void>;
  onQuickDecideInventory: (id: string, decision: 'aprovado' | 'rejeitado') => Promise<void>;
  onRefresh: () => Promise<void>;
  busyActionId: string | null;
  offlinePendingCount: number;
}

const RISK_BAR_STYLES: Record<string, { bar: string; text: string }> = {
  normal: { bar: 'bg-emerald-600', text: 'text-emerald-700' },
  atencao: { bar: 'bg-amber-500', text: 'text-amber-700' },
  critico: { bar: 'bg-red-600', text: 'text-red-700' },
  vencido: { bar: 'bg-slate-600', text: 'text-slate-700' },
};

const CONFIDENCE_LABEL: Record<PurchaseRecommendation['confidence'], { text: string; cls: string }> =
  {
    alta: { text: 'Confiança Alta', cls: 'text-emerald-700' },
    moderada: { text: 'Confiança Moderada', cls: 'text-teal-700' },
    insuficiente: { text: 'Dados Insuficientes (< 3d)', cls: 'text-amber-700' },
  };

export const DrRobertoDashboard: React.FC<DrRobertoDashboardProps> = ({
  token,
  data,
  onNavigate,
  onQuickDecideQuotation,
  onQuickDecideInventory,
  onRefresh,
  busyActionId,
  offlinePendingCount,
}) => {
  const [tableFilter, setTableFilter] = useState<'all' | 'expiry' | 'reorder'>('all');
  const [editedQty, setEditedQty] = useState<Record<string, number>>({});
  const [recBusyId, setRecBusyId] = useState<string | null>(null);
  const [recFeedback, setRecFeedback] = useState<string | null>(null);
  const nowIso = new Date().toISOString();

  const kpis = useMemo(
    () =>
      computeFinancialKpis(
        data.lots,
        data.movements,
        data.quotations,
        data.inventories,
        nowIso,
        data.config,
        data.supplies,
        data.quarantine,
        data.receipts,
      ),
    [
      data.lots,
      data.movements,
      data.quotations,
      data.inventories,
      nowIso,
      data.config,
      data.supplies,
      data.quarantine,
      data.receipts,
    ],
  );

  const pendingQuotations = data.quotations.filter((q) => q.status === 'aguardando_aprovacao');
  const pendingInventories = data.inventories.filter((i) => i.status === 'aguardando_aprovacao');

  const criticalLots = useMemo(() => {
    return data.lots
      .filter((l) => l.quantity > 0)
      .map((lot) => {
        const supply = data.supplies.find((s) => s.id === lot.supplyId);
        const location = data.locations.find((loc) => loc.id === lot.locationId);
        const risk = classifyExpiryRisk(lot.expiryDate, nowIso, data.config);
        return {
          lot,
          supply,
          location,
          risk,
          valueAtRisk: lot.quantity * lot.unitCost,
        };
      })
      .filter((item) => item.risk.level !== 'normal')
      .sort((a, b) => a.risk.daysLeft - b.risk.daysLeft);
  }, [data.lots, data.supplies, data.locations, nowIso, data.config]);

  const activeRecommendations = useMemo(() => {
    const order = { critico: 0, atencao: 1, normal: 2 };
    return [...data.purchaseRecommendations].sort(
      (a, b) => order[a.urgency] - order[b.urgency],
    );
  }, [data.purchaseRecommendations]);

  const handleRecDecision = async (
    rec: PurchaseRecommendation,
    decision: 'aprovada' | 'rejeitada' | 'converter_cotacao',
  ) => {
    setRecBusyId(rec.id);
    setRecFeedback(null);
    try {
      const qty = editedQty[rec.id] ?? rec.approvedQuantity ?? rec.suggestedQuantity;
      const res = await api.decideRecommendation(token, rec.id, {
        decision,
        approvedQuantity: qty,
        reviewNote:
          decision === 'converter_cotacao'
            ? 'Convertido em cotação após revisão da previsão inteligente.'
            : decision === 'aprovada'
              ? 'Recomendação aprovada pelo Gestor.'
              : 'Recomendação dispensada após análise.',
      });
      await onRefresh();
      setRecFeedback(
        res.quotation
          ? `Cotação ${res.quotation.code} gerada a partir da previsão para ${rec.supplyName} (${qty} ${rec.unit}).`
          : `Sugestão de ${rec.supplyName} marcada como "${decision}".`,
      );
    } finally {
      setRecBusyId(null);
    }
  };

  return (
    <div className="space-y-8">
      {/* Header Summary */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Painel Financeiro, Alertas &amp; Previsão de Compras
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            {data.config.clinicName} · Alçada de aprovação acima de{' '}
            <span className="font-mono tabular-nums text-slate-700">
              {formatBRL(data.config.approvalThreshold)}
            </span>
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('quotations')}
          className="px-4 py-2.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-xl transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 min-h-[40px] self-start sm:self-auto"
        >
          <span>Gerenciar Cotações</span>
          <ArrowUpRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* 4-Column Financial KPI Strip */}
      <section
        aria-label="Indicadores financeiros"
        className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4"
      >
        <div className="bg-white border border-slate-200/90 rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Economia Acumulada (Mês)</span>
            <div className="w-7 h-7 rounded-lg bg-teal-50 flex items-center justify-center">
              <TrendingUp className="w-3.5 h-3.5 text-teal-700" />
            </div>
          </div>
          <p className="mt-3 text-[26px] leading-tight font-bold text-slate-900 font-mono tabular-nums">
            {formatBRL(kpis.accumulatedMonthlySavings)}
          </p>
          <p className="mt-2 text-xs text-emerald-700 font-medium">
            Giro FEFO ativo · Cotações negociadas
          </p>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Capital em Risco (≤ {data.config.warningDays}d)</span>
            <div className="w-7 h-7 rounded-lg bg-amber-50 flex items-center justify-center">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
            </div>
          </div>
          <p className="mt-3 text-[26px] leading-tight font-bold text-slate-900 font-mono tabular-nums">
            {formatBRL(kpis.capitalAtRisk)}
          </p>
          <p className="mt-2 text-xs text-amber-700 font-medium tabular-nums">
            {kpis.capitalAtRiskLots} lote(s) exigem priorização FEFO
          </p>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Desperdícios Evitados</span>
            <div className="w-7 h-7 rounded-lg bg-emerald-50 flex items-center justify-center">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
            </div>
          </div>
          <p className="mt-3 text-[26px] leading-tight font-bold text-slate-900 font-mono tabular-nums">
            {formatBRL(kpis.avoidedWasteSavings)}
          </p>
          <p className="mt-2 text-xs text-slate-500 font-mono tabular-nums">
            Estoque ativo: {formatBRL(kpis.totalInventoryValue)}
          </p>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Pendências de Alçada</span>
            <div className="w-7 h-7 rounded-lg bg-red-50 flex items-center justify-center">
              <ShieldAlert className="w-3.5 h-3.5 text-red-600" />
            </div>
          </div>
          <p className="mt-3 text-[26px] leading-tight font-bold text-slate-900 font-mono tabular-nums">
            {kpis.pendingApprovalsCount}{' '}
            <span className="text-sm font-semibold text-slate-500 font-sans">
              {kpis.pendingApprovalsCount === 1 ? 'ação' : 'ações'}
            </span>
          </p>
          <p className="mt-2 text-xs text-slate-500 tabular-nums">
            {kpis.pendingQuotationsCount} compra(s) · {kpis.pendingInventoriesCount} inventário(s)
          </p>
        </div>
      </section>

      {/* §10 Compact Operational & Alert Summary Bar */}
      <section
        aria-label="Indicadores operacionais em tempo real"
        className="bg-white border border-slate-200/90 rounded-2xl px-6 py-4 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-4 text-xs"
      >
        <div>
          <p className="text-slate-500">Insumos</p>
          <p className="mt-1 text-base font-bold font-mono tabular-nums text-slate-900">
            {kpis.totalSuppliesCount}
          </p>
        </div>
        <div>
          <p className="text-slate-500">Estoque Crítico</p>
          <p className="mt-1 text-base font-bold font-mono tabular-nums text-red-700">
            {kpis.criticalStockCount}{' '}
            <span className="text-xs font-normal text-amber-700">(+{kpis.lowStockCount} bx)</span>
          </p>
        </div>
        <div>
          <p className="text-slate-500">A Vencer / Venc.</p>
          <p className="mt-1 text-base font-bold font-mono tabular-nums text-amber-700">
            {kpis.expiringSoonCount}{' '}
            <span className="text-xs font-normal text-red-700">/ {kpis.expiredCount}</span>
          </p>
        </div>
        <div>
          <p className="text-slate-500">Quarentena/Bloq.</p>
          <p className="mt-1 text-base font-bold font-mono tabular-nums text-slate-900">
            {kpis.quarantinedCount + kpis.blockedOrPendingLotsCount}
          </p>
        </div>
        <div>
          <p className="text-slate-500">Receb. Pend.</p>
          <p className="mt-1 text-base font-bold font-mono tabular-nums text-slate-900">
            {kpis.pendingReceiptsCount}
          </p>
        </div>
        <div>
          <p className="text-slate-500">Devol. Avaliar</p>
          <p className="mt-1 text-base font-bold font-mono tabular-nums text-slate-900">
            {kpis.pendingReturnsCount}
          </p>
        </div>
        <div>
          <p className="text-slate-500">Sug. Compra</p>
          <p className="mt-1 text-base font-bold font-mono tabular-nums text-teal-700">
            {activeRecommendations.filter((r) => r.status === 'pendente_revisao').length}
          </p>
        </div>
        <div>
          <p className="text-slate-500">Sync Offline</p>
          <p className="mt-1 text-base font-bold font-mono tabular-nums text-slate-900">
            {offlinePendingCount}
          </p>
        </div>
      </section>

      {/* Two-Column Middle Row: FEFO Distribution & Manager Approvals */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white border border-slate-200/90 rounded-2xl p-6 space-y-5">
          <div className="flex items-center justify-between pb-4 border-b border-slate-100">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Distribuição de Validade (FEFO)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Faixas mutuamente exclusivas de risco por vencimento
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('stock')}
              className="text-xs font-semibold text-teal-700 hover:text-teal-800 whitespace-nowrap"
            >
              Ver lotes
            </button>
          </div>

          <div className="h-3 w-full rounded-full bg-slate-100 overflow-hidden flex gap-0.5">
            {kpis.expiryDistribution.map((bucket) => {
              if (bucket.percentOfValue <= 0 && bucket.lotCount === 0) return null;
              const style = RISK_BAR_STYLES[bucket.level];
              return (
                <div
                  key={bucket.level}
                  title={`${bucket.label}: ${bucket.percentOfValue}%`}
                  className={`${style.bar} h-full transition-all duration-300`}
                  style={{ width: `${Math.max(bucket.percentOfValue, 2)}%` }}
                />
              );
            })}
          </div>

          <div className="space-y-3.5 pt-1">
            {kpis.expiryDistribution.map((bucket) => {
              const style = RISK_BAR_STYLES[bucket.level];
              return (
                <div key={bucket.level} className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2.5">
                    <span className={`w-2.5 h-2.5 rounded-sm ${style.bar} shrink-0`} />
                    <span className={`font-semibold ${style.text}`}>{bucket.label}</span>
                  </div>
                  <span className="text-slate-600 font-mono tabular-nums">
                    {formatBRL(bucket.value)} · {bucket.percentOfValue}% ({bucket.lotCount}{' '}
                    {bucket.lotCount === 1 ? 'lote' : 'lotes'})
                  </span>
                </div>
              );
            })}
          </div>
        </section>

        <section className="bg-white border border-slate-200/90 rounded-2xl p-6">
          <div className="flex items-center justify-between pb-4 border-b border-slate-100">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Aprovações Pendentes (RN13 / RN25)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Cotações acima da alçada e ajustes físicos com divergência
              </p>
            </div>
            <FileCheck2 className="w-4 h-4 text-slate-400" />
          </div>

          {pendingQuotations.length === 0 && pendingInventories.length === 0 ? (
            <div className="py-12 text-center">
              <CheckCircle2 className="w-7 h-7 text-emerald-600 mx-auto" />
              <p className="mt-2.5 text-sm font-semibold text-slate-800">
                Nenhuma pendência de alçada
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Todas as cotações e ajustes de inventário foram avaliados.
              </p>
            </div>
          ) : (
            <div className="mt-3 divide-y divide-slate-100">
              {pendingQuotations.map((q) => (
                <div
                  key={q.id}
                  className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                      <span className="font-mono font-semibold text-amber-700 whitespace-nowrap">
                        RN13 Alçada
                      </span>
                      <span aria-hidden="true" className="text-slate-300">
                        ·
                      </span>
                      <span className="font-mono font-semibold text-slate-900 whitespace-nowrap">
                        {q.code}
                      </span>
                      <span aria-hidden="true" className="text-slate-300">
                        ·
                      </span>
                      <span className="text-slate-600">{q.supplyName}</span>
                    </div>
                    <p className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
                      Valor vencedor: {formatBRL(q.totalValue)} ({q.requestedQuantity} un.)
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={busyActionId === q.id}
                      onClick={() => onQuickDecideQuotation(q.id, 'aprovada')}
                      className="px-3.5 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap min-h-[36px]"
                    >
                      Aprovar
                    </button>
                    <button
                      type="button"
                      disabled={busyActionId === q.id}
                      onClick={() => onQuickDecideQuotation(q.id, 'rejeitada')}
                      className="px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap min-h-[36px]"
                    >
                      Rejeitar
                    </button>
                  </div>
                </div>
              ))}

              {pendingInventories.map((inv) => (
                <div
                  key={inv.id}
                  className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                      <span className="font-mono font-semibold text-teal-700 whitespace-nowrap">
                        RN25 Ajuste
                      </span>
                      <span aria-hidden="true" className="text-slate-300">
                        ·
                      </span>
                      <span className="font-mono font-semibold text-slate-900 whitespace-nowrap">
                        {inv.code}
                      </span>
                      <span aria-hidden="true" className="text-slate-300">
                        ·
                      </span>
                      <span className="text-slate-600">{inv.areaName}</span>
                    </div>
                    <p className="text-xs text-slate-500 mt-1">
                      Impacto:{' '}
                      <span className="font-mono tabular-nums text-slate-800">
                        {formatBRL(inv.totalDivergenceValue)}
                      </span>{' '}
                      · Contado por {inv.countedBy}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={busyActionId === inv.id}
                      onClick={() => onQuickDecideInventory(inv.id, 'aprovado')}
                      className="px-3.5 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap min-h-[36px]"
                    >
                      Aprovar Ajuste
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate('inventory')}
                      className="px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap min-h-[36px]"
                    >
                      Revisar
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* §5 Intelligent Purchase Forecasting Section */}
      <section className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <BrainCircuit className="w-4 h-4 text-teal-700" />
              <span>Previsão Inteligente de Compras &amp; Aprovação Humana (RF08)</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Analisa saldo válido, consumo médio, tendência, demanda de kits e lead time — nenhuma
              compra ocorre sem revisão e aprovação gerencial.
            </p>
          </div>
          {recFeedback && (
            <span className="text-xs font-semibold text-teal-700">{recFeedback}</span>
          )}
        </div>

        {activeRecommendations.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500">
            Todos os insumos ativos possuem cobertura confortável acima do estoque mínimo.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {activeRecommendations.map((rec) => {
              const conf = CONFIDENCE_LABEL[rec.confidence];
              const currentQty = editedQty[rec.id] ?? rec.approvedQuantity ?? rec.suggestedQuantity;
              const isActionable =
                rec.status === 'pendente_revisao' || rec.status === 'aprovada';
              return (
                <div
                  key={rec.id}
                  className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-xs"
                >
                  <div className="space-y-1 max-w-2xl">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`font-semibold ${
                          rec.urgency === 'critico' ? 'text-red-700' : 'text-amber-700'
                        }`}
                      >
                        {rec.urgency === 'critico' ? 'Prioridade Crítica' : 'Reposição Atenção'}
                      </span>
                      <span aria-hidden="true" className="text-slate-300">
                        ·
                      </span>
                      <span className={`font-semibold ${conf.cls}`}>{conf.text}</span>
                      <span aria-hidden="true" className="text-slate-300">
                        ·
                      </span>
                      <span className="font-mono text-slate-500">
                        Tendência: {rec.trend} · Lead time: {rec.leadTimeHours}h
                      </span>
                    </div>
                    <p className="text-sm font-bold text-slate-900">
                      {rec.supplyName} ({rec.supplyCode})
                    </p>
                    <p className="text-slate-600">{rec.justificationSummary}</p>
                    <p className="text-[11px] text-slate-500">{rec.confidenceReason}</p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                    <div className="flex items-center gap-1.5">
                      <label
                        htmlFor={`rec-qty-${rec.id}`}
                        className="text-[11px] font-medium text-slate-500"
                      >
                        Qtd:
                      </label>
                      <input
                        id={`rec-qty-${rec.id}`}
                        type="number"
                        min={1}
                        disabled={!isActionable}
                        value={currentQty}
                        onChange={(e) =>
                          setEditedQty((prev) => ({
                            ...prev,
                            [rec.id]: Math.max(1, Number(e.target.value)),
                          }))
                        }
                        className="w-20 px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-lg text-right"
                      />
                    </div>

                    {rec.status === 'pendente_revisao' && (
                      <>
                        <button
                          type="button"
                          disabled={recBusyId === rec.id}
                          onClick={() => handleRecDecision(rec, 'aprovada')}
                          className="px-3 py-1.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap"
                        >
                          Aprovar Sugestão
                        </button>
                        <button
                          type="button"
                          disabled={recBusyId === rec.id}
                          onClick={() => handleRecDecision(rec, 'converter_cotacao')}
                          className="px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg whitespace-nowrap"
                        >
                          Converter em Cotação
                        </button>
                        <button
                          type="button"
                          disabled={recBusyId === rec.id}
                          onClick={() => handleRecDecision(rec, 'rejeitada')}
                          className="px-3 py-1.5 text-xs font-semibold text-red-700 bg-white border border-red-200 hover:bg-red-50 rounded-lg whitespace-nowrap"
                        >
                          Dispensar
                        </button>
                      </>
                    )}

                    {rec.status === 'aprovada' && (
                      <button
                        type="button"
                        disabled={recBusyId === rec.id}
                        onClick={() => handleRecDecision(rec, 'converter_cotacao')}
                        className="px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg whitespace-nowrap"
                      >
                        Abrir Cotação
                      </button>
                    )}

                    {rec.status === 'convertida_cotacao' && (
                      <button
                        type="button"
                        onClick={() => onNavigate('quotations')}
                        className="text-xs font-semibold text-teal-700 hover:underline whitespace-nowrap"
                      >
                        Cotação gerada →
                      </button>
                    )}

                    {rec.status === 'rejeitada' && (
                      <span className="text-xs font-semibold text-slate-400">Dispensada</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Critical Lots Table */}
      <section className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Monitoramento de Validades &amp; Ruptura
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Lotes em janela de atenção/crítico e insumos próximos ao estoque mínimo
            </p>
          </div>

          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl self-start sm:self-auto">
            <button
              type="button"
              onClick={() => setTableFilter('all')}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap ${
                tableFilter === 'all' ? 'bg-white text-slate-900' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Todos
            </button>
            <button
              type="button"
              onClick={() => setTableFilter('expiry')}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap ${
                tableFilter === 'expiry'
                  ? 'bg-white text-slate-900'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Validade ({criticalLots.length})
            </button>
            <button
              type="button"
              onClick={() => setTableFilter('reorder')}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap ${
                tableFilter === 'reorder'
                  ? 'bg-white text-slate-900'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Reposição ({activeRecommendations.length})
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50/50 text-[11px] font-semibold text-slate-500">
                <th className="py-3 px-6">Insumo / Lote</th>
                <th className="py-3 px-4">Local</th>
                <th className="py-3 px-4">Situação</th>
                <th className="py-3 px-4 text-right">Saldo</th>
                <th className="py-3 px-6 text-right">Valor em Risco</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {(tableFilter === 'all' || tableFilter === 'expiry') &&
                criticalLots.map(({ lot, supply, location, risk, valueAtRisk }) => (
                  <tr key={lot.id} className="hover:bg-slate-50/60 transition-colors">
                    <td className="py-3.5 px-6">
                      <p className="font-semibold text-slate-900">{supply?.name || lot.supplyId}</p>
                      <p className="text-xs text-slate-500 font-mono mt-0.5">
                        {lot.lotNumber} · Val: {lot.expiryDate}
                      </p>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-600">
                      {location?.name || 'Central'}
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`text-xs font-semibold ${
                          risk.level === 'critico' || risk.level === 'vencido'
                            ? 'text-red-700'
                            : 'text-amber-700'
                        }`}
                      >
                        {risk.label}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-800">
                      {lot.quantity} {supply?.unit}
                    </td>
                    <td className="py-3.5 px-6 text-right font-mono tabular-nums font-medium text-slate-900">
                      {formatBRL(valueAtRisk)}
                    </td>
                  </tr>
                ))}

              {(tableFilter === 'all' || tableFilter === 'reorder') &&
                activeRecommendations.map((rec) => (
                  <tr key={rec.id} className="hover:bg-slate-50/60 transition-colors">
                    <td className="py-3.5 px-6">
                      <p className="font-semibold text-slate-900">{rec.supplyName}</p>
                      <p className="text-xs text-slate-500 font-mono mt-0.5">
                        {rec.supplyCode} · Mínimo: {rec.minStock} {rec.unit}
                      </p>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-600">Previsão Inteligente</td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`text-xs font-semibold ${
                          rec.urgency === 'critico' ? 'text-red-700' : 'text-amber-700'
                        }`}
                      >
                        {rec.daysUntilStockout !== null
                          ? `Ruptura est. em ${rec.daysUntilStockout}d`
                          : 'Abaixo do mínimo'}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-800">
                      {rec.currentValidStock} {rec.unit}
                    </td>
                    <td className="py-3.5 px-6 text-right text-xs font-semibold text-teal-700">
                      Sugerido +{rec.suggestedQuantity} {rec.unit}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
