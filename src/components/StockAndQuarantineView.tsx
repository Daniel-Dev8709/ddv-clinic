import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Eye,
  PackagePlus,
  RotateCcw,
  Search,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { api } from '../api/client';
import {
  classifyExpiryRisk,
  formatBRL,
  getLotEffectiveStatus,
} from '../shared/clinicRules';
import type {
  ClinicBootstrapPayload,
  ReceiptCondition,
  ReturnWorkflowStatus,
  StockLot,
} from '../shared/types';

interface StockAndQuarantineViewProps {
  token: string;
  data: ClinicBootstrapPayload;
  onRefresh: () => Promise<void>;
  readOnly?: boolean;
}

const LOT_STATUS_LABEL: Record<string, { text: string; className: string }> = {
  disponivel: { text: 'Liberado FEFO', className: 'text-emerald-700' },
  pendente_conferencia: { text: 'Pendente Conferência', className: 'text-amber-700' },
  bloqueado: { text: 'Bloqueado (E04)', className: 'text-red-700' },
  em_quarentena: { text: 'Quarentena (E04)', className: 'text-amber-800' },
};

const RETURN_STATUS_LABEL: Record<ReturnWorkflowStatus, { text: string; className: string }> = {
  pendente_avaliacao: { text: 'Pendente de Avaliação', className: 'text-amber-700' },
  aprovado_reintegracao: { text: 'Aprovado p/ Reintegração', className: 'text-emerald-700' },
  bloqueado: { text: 'Bloqueado', className: 'text-red-700' },
  em_quarentena: { text: 'Em Quarentena', className: 'text-amber-800' },
  rejeitado_reutilizacao: { text: 'Rejeitado p/ Reutilização', className: 'text-red-800' },
  reintegrado: { text: 'Aprovado p/ Reintegração', className: 'text-emerald-700' },
  descartado: { text: 'Rejeitado p/ Reutilização', className: 'text-red-800' },
};

export const StockAndQuarantineView: React.FC<StockAndQuarantineViewProps> = ({
  token,
  data,
  onRefresh,
  readOnly = false,
}) => {
  const [tab, setTab] = useState<'all' | 'receipts' | 'quarantine'>('all');
  const [riskFilter, setRiskFilter] = useState<
    'all' | 'normal' | 'atencao' | 'critico' | 'vencido' | 'restritos'
  >('all');
  const [search, setSearch] = useState('');
  const [locationFilter, setLocationFilter] = useState('all');

  // Detailed Stock Entry Modal (§1.1)
  const [showEntryModal, setShowEntryModal] = useState(false);
  const [entrySupplyId, setEntrySupplyId] = useState(data.supplies[0]?.id || '');
  const [entryLotNumber, setEntryLotNumber] = useState('');
  const [entryExpiryDate, setEntryExpiryDate] = useState('');
  const [entryReqQty, setEntryReqQty] = useState(10);
  const [entryRecQty, setEntryRecQty] = useState(10);
  const [entryDamagedQty, setEntryDamagedQty] = useState(0);
  const [entryCost, setEntryCost] = useState(25);
  const [entrySupplierId, setEntrySupplierId] = useState(data.suppliers[0]?.id || '');
  const [entryLocationId, setEntryLocationId] = useState(data.locations[0]?.id || '');
  const [entryInvoice, setEntryInvoice] = useState('');
  const [entryCondition, setEntryCondition] = useState<ReceiptCondition>('integra');
  const [entryPendingInspection, setEntryPendingInspection] = useState(false);
  const [entryNotes, setEntryNotes] = useState('');

  // Return Modal inside Stock view (§1.3)
  const [showReturnModal, setShowReturnModal] = useState(false);
  const [returnLotId, setReturnLotId] = useState(data.lots[0]?.id || '');
  const [returnQty, setReturnQty] = useState(1);
  const [returnInitialStatus, setReturnInitialStatus] = useState<
    'pendente_avaliacao' | 'em_quarentena' | 'bloqueado'
  >('pendente_avaliacao');
  const [returnReason, setReturnReason] = useState('');
  const [returnCondition, setReturnCondition] = useState('');

  // Lot detail inspection modal (§2)
  const [inspectLot, setInspectLot] = useState<StockLot | null>(null);

  // Discard Modal
  const [discardLotId, setDiscardLotId] = useState<string | null>(null);
  const [discardQty, setDiscardQty] = useState(1);
  const [discardReason, setDiscardReason] = useState<'vencimento' | 'dano_fisico' | 'contaminacao'>(
    'vencimento',
  );
  const [discardNote, setDiscardNote] = useState('');

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null,
  );

  const nowIso = new Date().toISOString();

  const enrichedLots = useMemo(() => {
    return data.lots
      .filter((l) => l.quantity > 0)
      .map((lot) => {
        const supply = data.supplies.find((s) => s.id === lot.supplyId);
        const location = data.locations.find((loc) => loc.id === lot.locationId);
        const supplier = data.suppliers.find((sup) => sup.id === lot.supplierId);
        const risk = classifyExpiryRisk(lot.expiryDate, nowIso, data.config);
        const effectiveStatus = getLotEffectiveStatus(lot);
        return { lot, supply, location, supplier, risk, effectiveStatus };
      })
      .sort((a, b) => a.lot.expiryDate.localeCompare(b.lot.expiryDate));
  }, [data.lots, data.supplies, data.locations, data.suppliers, nowIso, data.config]);

  const filteredLots = useMemo(() => {
    return enrichedLots.filter((item) => {
      if (locationFilter !== 'all' && item.lot.locationId !== locationFilter) return false;
      if (riskFilter === 'restritos') {
        if (item.effectiveStatus === 'disponivel') return false;
      } else if (riskFilter !== 'all' && item.risk.level !== riskFilter) {
        return false;
      }
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const hit =
          item.supply?.name.toLowerCase().includes(q) ||
          item.lot.lotNumber.toLowerCase().includes(q) ||
          item.supply?.code.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [enrichedLots, locationFilter, riskFilter, search]);

  const pendingReceiptsCount = data.receipts.filter(
    (r) => r.status === 'pendente_conferencia' || r.status === 'bloqueada',
  ).length;

  const pendingReturnsCount = data.quarantine.filter(
    (q) =>
      q.status === 'pendente_avaliacao' ||
      q.status === 'em_quarentena' ||
      q.status === 'bloqueado',
  ).length;

  const handleCreateEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setBusy(true);
    try {
      const res = await api.addStockEntry(token, {
        supplyId: entrySupplyId,
        lotNumber: entryLotNumber,
        expiryDate: entryExpiryDate,
        requestedQuantity: entryReqQty,
        receivedQuantity: entryRecQty,
        damagedQuantity: entryDamagedQty,
        condition: entryCondition,
        unitCost: entryCost,
        supplierId: entrySupplierId,
        locationId: entryLocationId,
        invoiceNumber: entryInvoice.trim() || undefined,
        pendingInspection: entryPendingInspection,
        notes: entryNotes.trim() || undefined,
      });
      setShowEntryModal(false);
      setEntryLotNumber('');
      setEntryExpiryDate('');
      setEntryInvoice('');
      setEntryNotes('');
      setEntryCondition('integra');
      setEntryPendingInspection(false);
      setEntryDamagedQty(0);
      await onRefresh();
      setFeedback({
        type: 'success',
        message:
          res.receipt.status === 'validada'
            ? `Entrada ${res.receipt.code} validada e liberada para FEFO.`
            : `Recebimento ${res.receipt.code} registrado como "${res.receipt.status}" — saldo permanece bloqueado até conferência.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao registrar entrada.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleValidateReceipt = async (
    receiptId: string,
    action: 'aprovar' | 'bloquear' | 'rejeitar',
  ) => {
    setBusy(true);
    setFeedback(null);
    try {
      await api.validateReceipt(token, receiptId, {
        action,
        note:
          action === 'aprovar'
            ? 'Conferência de nota e lote validada.'
            : action === 'bloquear'
              ? 'Mantido bloqueado para contato com fornecedor.'
              : 'Recebimento recusado na conferência.',
      });
      await onRefresh();
      setFeedback({
        type: 'success',
        message:
          action === 'aprovar'
            ? 'Recebimento validado e unidades liberadas no saldo FEFO.'
            : action === 'bloquear'
              ? 'Recebimento mantido bloqueado fora do saldo operacional.'
              : 'Recebimento rejeitado e zerado do estoque pendente.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao validar recebimento.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleReturnSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      await api.returnToQuarantineOrStock(token, {
        lotId: returnLotId,
        quantity: returnQty,
        initialStatus: returnInitialStatus,
        integrityOk: returnInitialStatus === 'pendente_avaliacao',
        conditionAssessment: returnCondition.trim() || undefined,
        reason: returnReason.trim(),
      });
      setShowReturnModal(false);
      setReturnReason('');
      setReturnCondition('');
      await onRefresh();
      setFeedback({
        type: 'success',
        message:
          'Devolução registrada sem retorno automático ao saldo. Avalie na fila antes de reintegrar.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao registrar devolução.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleResolveReturn = async (
    id: string,
    action: 'aprovar_reintegracao' | 'bloquear' | 'quarentenar' | 'rejeitar',
  ) => {
    setBusy(true);
    setFeedback(null);
    try {
      await api.resolveQuarantine(
        token,
        id,
        action,
        action === 'aprovar_reintegracao'
          ? 'Inspeção sanitária e lacre aprovados.'
          : action === 'bloquear'
            ? 'Material bloqueado para análise técnica.'
            : action === 'quarentenar'
              ? 'Mantido em quarentena preventiva.'
              : 'Rejeitado para reutilização; descartado.',
      );
      await onRefresh();
      setFeedback({
        type: 'success',
        message:
          action === 'aprovar_reintegracao'
            ? 'Item aprovado na avaliação e reintegrado ao estoque disponível.'
            : 'Status da devolução atualizado com registro em auditoria.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao avaliar devolução.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDiscardSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!discardLotId) return;
    setFeedback(null);
    setBusy(true);
    try {
      await api.discardStock(token, {
        lotId: discardLotId,
        quantity: discardQty,
        lossReason: discardReason,
        justification: discardNote,
      });
      setDiscardLotId(null);
      setDiscardNote('');
      await onRefresh();
      setFeedback({ type: 'success', message: 'Descarte formalizado e registrado em auditoria.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao registrar descarte.',
      });
    } finally {
      setBusy(false);
    }
  };

  const canMutate = !readOnly && data.user.role !== 'gestor';
  const inspectSupply = inspectLot
    ? data.supplies.find((s) => s.id === inspectLot.supplyId)
    : undefined;
  const inspectSupplier = inspectLot
    ? data.suppliers.find((s) => s.id === inspectLot.supplierId)
    : undefined;

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Estoque, Recebimentos &amp; Devoluções
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Conferência de entrada com divergências, faixas exclusivas de validade e avaliação de
            sobras (RN24)
          </p>
        </div>
        {canMutate && (
          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
            <button
              type="button"
              disabled={data.lots.length === 0}
              onClick={() => {
                setReturnLotId(data.lots[0]?.id || '');
                setShowReturnModal(true);
              }}
              className="px-3.5 py-2.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 rounded-xl flex items-center gap-1.5 whitespace-nowrap min-h-[40px]"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Registrar Devolução</span>
            </button>
            <button
              type="button"
              disabled={data.supplies.length === 0}
              onClick={() => {
                setEntrySupplyId(data.supplies[0]?.id || '');
                setEntrySupplierId(data.suppliers[0]?.id || '');
                setEntryLocationId(data.locations[0]?.id || '');
                setShowEntryModal(true);
              }}
              className="px-4 py-2.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-xl flex items-center gap-2 whitespace-nowrap min-h-[40px] transition-colors"
            >
              <PackagePlus className="w-4 h-4" />
              <span>Nova Entrada de Estoque</span>
            </button>
          </div>
        )}
      </div>

      {feedback && (
        <div
          role="status"
          className={`p-4 rounded-xl border text-sm font-medium flex items-center gap-2.5 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" />
          ) : (
            <AlertTriangle className="w-5 h-5 text-red-700 shrink-0" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {/* Primary View Switcher & Filters */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl self-start">
          <button
            type="button"
            onClick={() => setTab('all')}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap transition-colors ${
              tab === 'all' ? 'bg-white text-slate-900' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Lotes em Estoque ({enrichedLots.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('receipts')}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap transition-colors ${
              tab === 'receipts' ? 'bg-white text-slate-900' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Recebimentos ({pendingReceiptsCount} pend.)
          </button>
          <button
            type="button"
            onClick={() => setTab('quarantine')}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap transition-colors ${
              tab === 'quarantine'
                ? 'bg-white text-slate-900'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Devoluções &amp; Quarentena ({pendingReturnsCount} pend.)
          </button>
        </div>

        {tab === 'all' && (
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filtrar por faixa de validade ou status"
              value={riskFilter}
              onChange={(e) => setRiskFilter(e.target.value as typeof riskFilter)}
              className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl text-slate-700 min-h-[38px]"
            >
              <option value="all">Todas as faixas e status</option>
              <option value="normal">Normal (&gt; {data.config.warningDays}d)</option>
              <option value="atencao">
                Atenção ({data.config.criticalDays + 1}–{data.config.warningDays}d)
              </option>
              <option value="critico">Crítico (1–{data.config.criticalDays}d)</option>
              <option value="vencido">Vencido (≤ 0d · Bloq.)</option>
              <option value="restritos">Pendentes / Bloqueados / Quarentena</option>
            </select>
            <div className="relative w-52">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar insumo ou lote..."
                aria-label="Buscar insumo ou lote"
                className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-200 rounded-xl min-h-[38px]"
              />
            </div>
            <select
              aria-label="Filtrar por local"
              value={locationFilter}
              onChange={(e) => setLocationFilter(e.target.value)}
              className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl text-slate-700 min-h-[38px]"
            >
              <option value="all">Todos os locais</option>
              {data.locations.map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {loc.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* TAB: RECEIPTS (§1.1) */}
      {tab === 'receipts' && (
        <section className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 flex items-center gap-2">
            <ClipboardList className="w-4 h-4 text-teal-700" />
            <h2 className="text-base font-semibold text-slate-900">
              Conferência de Recebimentos &amp; Divergências (Processo 1.1)
            </h2>
          </div>

          {data.receipts.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-500">
              Nenhum recebimento registrado ainda.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {data.receipts.map((r) => {
                const isPending = r.status === 'pendente_conferencia' || r.status === 'bloqueada';
                return (
                  <div
                    key={r.id}
                    className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono font-bold text-slate-900">{r.code}</span>
                        <span aria-hidden="true" className="text-slate-300">
                          ·
                        </span>
                        <span
                          className={`font-semibold ${
                            r.status === 'validada'
                              ? 'text-emerald-700'
                              : r.status === 'rejeitada'
                                ? 'text-slate-500'
                                : 'text-amber-700'
                          }`}
                        >
                          {r.status === 'validada'
                            ? 'Validado e Liberado'
                            : r.status === 'pendente_conferencia'
                              ? 'Pendente de Conferência (Bloqueado)'
                              : r.status === 'bloqueada'
                                ? 'Bloqueado (Avaria / Divergência)'
                                : 'Rejeitado / Recusado'}
                        </span>
                        {r.invoiceNumber && (
                          <>
                            <span aria-hidden="true" className="text-slate-300">
                              ·
                            </span>
                            <span className="font-mono text-slate-600">{r.invoiceNumber}</span>
                          </>
                        )}
                      </div>
                      <p className="text-sm font-bold text-slate-900">
                        {r.supplyName} · Lote {r.lotNumber} · Val: {r.expiryDate}
                      </p>
                      <p className="text-xs text-slate-600 font-mono tabular-nums">
                        Fornecedor: {r.supplierName} · Solicitado: {r.requestedQuantity} · Recebido:{' '}
                        {r.receivedQuantity}
                        {r.damagedQuantity > 0 ? ` · Avariado: ${r.damagedQuantity}` : ''}
                      </p>
                      {r.divergenceSummary && (
                        <p className="text-xs font-medium text-amber-800">{r.divergenceSummary}</p>
                      )}
                      <p className="text-[11px] text-slate-400">
                        Recebido por {r.receivedBy} em{' '}
                        {new Date(r.receivedAt).toLocaleString('pt-BR')}
                        {r.validatedBy ? ` · Conferido por ${r.validatedBy}` : ''}
                      </p>
                    </div>

                    {isPending && !readOnly && (
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleValidateReceipt(r.id, 'aprovar')}
                          className="px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg whitespace-nowrap"
                        >
                          Validar e Liberar Íntegros
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleValidateReceipt(r.id, 'bloquear')}
                          className="px-3 py-2 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded-lg whitespace-nowrap"
                        >
                          Manter Bloqueado
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleValidateReceipt(r.id, 'rejeitar')}
                          className="px-3 py-2 text-xs font-semibold text-red-700 bg-white border border-red-200 hover:bg-red-50 rounded-lg whitespace-nowrap"
                        >
                          Recusar Lote
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* TAB: RETURNS & QUARANTINE (§1.3) */}
      {tab === 'quarantine' && (
        <section className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-amber-600" />
            <h2 className="text-base font-semibold text-slate-900">
              Avaliação de Devoluções &amp; Quarentena Sanitária (Processo 1.3 / RN24)
            </h2>
          </div>

          {data.quarantine.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-500">
              Nenhuma devolução ou quarentena registrada.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {data.quarantine.map((q) => {
                const st = RETURN_STATUS_LABEL[q.status] || {
                  text: q.status,
                  className: 'text-slate-700',
                };
                const canDecide =
                  q.status === 'pendente_avaliacao' ||
                  q.status === 'em_quarentena' ||
                  q.status === 'bloqueado';
                return (
                  <div
                    key={q.id}
                    className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className={`font-semibold ${st.className}`}>{st.text}</span>
                        <span aria-hidden="true" className="text-slate-300">
                          ·
                        </span>
                        <span className="font-mono text-slate-700">{q.lotNumber}</span>
                        <span aria-hidden="true" className="text-slate-300">
                          ·
                        </span>
                        <span className="font-mono text-slate-500">Val: {q.expiryDate}</span>
                      </div>
                      <p className="text-sm font-bold text-slate-900">
                        {q.supplyName} · {q.quantity} un.
                      </p>
                      <p className="text-xs text-slate-600">
                        Motivo: {q.reason}
                        {q.conditionAssessment ? ` · Condição: ${q.conditionAssessment}` : ''}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        Devolvido por {q.reportedBy} em{' '}
                        {new Date(q.reportedAt).toLocaleString('pt-BR')}
                        {q.originLabel ? ` · Origem: ${q.originLabel}` : ''}
                        {q.resolvedBy ? ` · Avaliado por ${q.resolvedBy}` : ''}
                      </p>
                    </div>

                    {canDecide && !readOnly && (
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleResolveReturn(q.id, 'aprovar_reintegracao')}
                          className="px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg whitespace-nowrap"
                        >
                          Aprovar Reintegração
                        </button>
                        {q.status !== 'em_quarentena' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleResolveReturn(q.id, 'quarentenar')}
                            className="px-3 py-2 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded-lg whitespace-nowrap"
                          >
                            Quarentena
                          </button>
                        )}
                        {q.status !== 'bloqueado' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleResolveReturn(q.id, 'bloquear')}
                            className="px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg whitespace-nowrap"
                          >
                            Bloquear
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleResolveReturn(q.id, 'rejeitar')}
                          className="px-3 py-2 text-xs font-semibold text-red-700 bg-white border border-red-200 hover:bg-red-50 rounded-lg whitespace-nowrap"
                        >
                          Rejeitar p/ Reuso
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* TAB: ALL LOTS */}
      {tab === 'all' && (
        <section className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/50 text-[11px] font-semibold text-slate-500">
                  <th className="py-3 px-6">Insumo</th>
                  <th className="py-3 px-4">Lote</th>
                  <th className="py-3 px-4">Situação</th>
                  <th className="py-3 px-4">Validade / Faixa</th>
                  <th className="py-3 px-4 text-right">Saldo</th>
                  {data.user.role !== 'operacao' && (
                    <th className="py-3 px-4 text-right">Custo Unit.</th>
                  )}
                  <th className="py-3 px-6 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredLots.map(({ lot, supply, location, risk, effectiveStatus }) => {
                  const stMeta = LOT_STATUS_LABEL[effectiveStatus] || LOT_STATUS_LABEL.disponivel;
                  return (
                    <tr key={lot.id} className="hover:bg-slate-50/60 transition-colors">
                      <td className="py-3.5 px-6">
                        <p className="font-semibold text-slate-900">{supply?.name || lot.supplyId}</p>
                        <p className="text-xs text-slate-500 font-mono mt-0.5">
                          {supply?.code} · {location?.name}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 font-mono text-xs text-slate-800">
                        {lot.lotNumber}
                      </td>
                      <td className="py-3.5 px-4 text-xs">
                        <span className={`font-semibold ${stMeta.className}`}>{stMeta.text}</span>
                      </td>
                      <td className="py-3.5 px-4 text-xs">
                        <p className="font-mono text-slate-700">{lot.expiryDate}</p>
                        <p
                          className={`font-semibold mt-0.5 ${
                            risk.level === 'vencido' || risk.level === 'critico'
                              ? 'text-red-700'
                              : risk.level === 'atencao'
                                ? 'text-amber-700'
                                : 'text-emerald-700'
                          }`}
                        >
                          {risk.label}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                        {lot.quantity} {supply?.unit}
                      </td>
                      {data.user.role !== 'operacao' && (
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums text-xs text-slate-700">
                          {formatBRL(lot.unitCost)}
                        </td>
                      )}
                      <td className="py-3.5 px-6 text-right">
                        <div className="inline-flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => setInspectLot(lot)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-800 whitespace-nowrap"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Detalhes</span>
                          </button>
                          {canMutate && (
                            <button
                              type="button"
                              onClick={() => {
                                setDiscardLotId(lot.id);
                                setDiscardQty(Math.min(1, lot.quantity));
                                setDiscardReason(
                                  risk.level === 'vencido' ? 'vencimento' : 'dano_fisico',
                                );
                              }}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-red-700 hover:text-red-800 whitespace-nowrap"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Descartar</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredLots.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-sm text-slate-500">
                      Nenhum lote encontrado para os filtros atuais.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Detailed Entry Modal (§1.1) */}
      {showEntryModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="entry-modal-title"
          className="fixed inset-0 z-50 bg-slate-900/30 backdrop-blur-[1px] flex items-center justify-center p-4"
        >
          <div className="w-full max-w-xl max-h-[90vh] overflow-y-auto bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 id="entry-modal-title" className="text-base font-bold text-slate-900">
                Recebimento &amp; Entrada de Estoque (Processo 1.1)
              </h3>
              <button
                type="button"
                onClick={() => setShowEntryModal(false)}
                className="text-xs font-semibold text-slate-500 hover:text-slate-800"
              >
                Fechar
              </button>
            </div>

            <form onSubmit={handleCreateEntry} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="entry-supply"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Material / Insumo
                  </label>
                  <select
                    id="entry-supply"
                    value={entrySupplyId}
                    onChange={(e) => setEntrySupplyId(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl"
                  >
                    {data.supplies.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.code} — {s.name} ({s.unit})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="entry-nf"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Nota Fiscal / Documento
                  </label>
                  <input
                    id="entry-nf"
                    type="text"
                    value={entryInvoice}
                    onChange={(e) => setEntryInvoice(e.target.value)}
                    placeholder="Ex: NF-9042"
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="entry-lot"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Número do Lote
                  </label>
                  <input
                    id="entry-lot"
                    type="text"
                    required={entryCondition !== 'lote_sem_identificacao'}
                    value={entryLotNumber}
                    onChange={(e) => setEntryLotNumber(e.target.value)}
                    placeholder="Ex: LOT-2026A"
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl font-mono"
                  />
                </div>
                <div>
                  <label
                    htmlFor="entry-expiry"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Data de Validade
                  </label>
                  <input
                    id="entry-expiry"
                    type="date"
                    required
                    value={entryExpiryDate}
                    onChange={(e) => setEntryExpiryDate(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label
                    htmlFor="entry-req-qty"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Qtd Solicitada
                  </label>
                  <input
                    id="entry-req-qty"
                    type="number"
                    min={1}
                    required
                    value={entryReqQty}
                    onChange={(e) => setEntryReqQty(Math.max(1, Number(e.target.value)))}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl font-mono"
                  />
                </div>
                <div>
                  <label
                    htmlFor="entry-rec-qty"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Qtd Recebida
                  </label>
                  <input
                    id="entry-rec-qty"
                    type="number"
                    min={1}
                    required
                    value={entryRecQty}
                    onChange={(e) => setEntryRecQty(Math.max(1, Number(e.target.value)))}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl font-mono"
                  />
                </div>
                <div>
                  <label
                    htmlFor="entry-dmg-qty"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Qtd Avariada
                  </label>
                  <input
                    id="entry-dmg-qty"
                    type="number"
                    min={0}
                    value={entryDamagedQty}
                    onChange={(e) => setEntryDamagedQty(Math.max(0, Number(e.target.value)))}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl font-mono"
                  />
                </div>
                <div>
                  <label
                    htmlFor="entry-cost"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Custo Unit. (R$)
                  </label>
                  <input
                    id="entry-cost"
                    type="number"
                    step="0.01"
                    min={0.01}
                    required
                    value={entryCost}
                    onChange={(e) => setEntryCost(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="entry-supplier"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Fornecedor
                  </label>
                  <select
                    id="entry-supplier"
                    value={entrySupplierId}
                    onChange={(e) => setEntrySupplierId(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl"
                  >
                    {data.suppliers.map((sup) => (
                      <option key={sup.id} value={sup.id}>
                        {sup.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="entry-location"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Local de Armazenamento
                  </label>
                  <select
                    id="entry-location"
                    value={entryLocationId}
                    onChange={(e) => setEntryLocationId(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl"
                  >
                    {data.locations.map((loc) => (
                      <option key={loc.id} value={loc.id}>
                        {loc.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="entry-condition"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Condição da Entrega
                  </label>
                  <select
                    id="entry-condition"
                    value={entryCondition}
                    onChange={(e) => setEntryCondition(e.target.value as ReceiptCondition)}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl"
                  >
                    <option value="integra">Íntegra e conforme pedido</option>
                    <option value="parcial">Recebimento parcial</option>
                    <option value="divergente">Quantidade ou item divergente</option>
                    <option value="danificada">Material danificado / inadequado</option>
                    <option value="nao_solicitado">Produto não solicitado</option>
                    <option value="lote_sem_identificacao">Lote sem identificação</option>
                  </select>
                </div>
                <div className="flex items-end pb-2">
                  <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={entryPendingInspection}
                      onChange={(e) => setEntryPendingInspection(e.target.checked)}
                    />
                    <span>Manter bloqueado / pendente de conferência</span>
                  </label>
                </div>
              </div>

              <div>
                <label
                  htmlFor="entry-notes"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Observações de Recebimento
                </label>
                <input
                  id="entry-notes"
                  type="text"
                  value={entryNotes}
                  onChange={(e) => setEntryNotes(e.target.value)}
                  placeholder="Ex: Temperatura verificada na chegada ou divergência na caixa"
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowEntryModal(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-xl"
                >
                  {busy ? 'Salvando...' : 'Registrar Recebimento'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Return Registration Modal (§1.3) */}
      {showReturnModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="stock-return-title"
          className="fixed inset-0 z-50 bg-slate-900/30 backdrop-blur-[1px] flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 id="stock-return-title" className="text-base font-bold text-slate-900">
                Registrar Devolução de Sobra (§1.3)
              </h3>
              <button
                type="button"
                onClick={() => setShowReturnModal(false)}
                className="text-xs font-semibold text-slate-500 hover:text-slate-800"
              >
                Fechar
              </button>
            </div>
            <form onSubmit={handleReturnSubmit} className="space-y-3.5">
              <div>
                <label htmlFor="sr-lot" className="block text-xs font-semibold text-slate-700 mb-1">
                  Lote Devolvido
                </label>
                <select
                  id="sr-lot"
                  value={returnLotId}
                  onChange={(e) => setReturnLotId(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl"
                >
                  {data.lots.map((l) => {
                    const s = data.supplies.find((sup) => sup.id === l.supplyId);
                    return (
                      <option key={l.id} value={l.id}>
                        {s?.name} · {l.lotNumber} (Val: {l.expiryDate})
                      </option>
                    );
                  })}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="sr-qty" className="block text-xs font-semibold text-slate-700 mb-1">
                    Quantidade
                  </label>
                  <input
                    id="sr-qty"
                    type="number"
                    min={1}
                    value={returnQty}
                    onChange={(e) => setReturnQty(Math.max(1, Number(e.target.value)))}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="sr-state" className="block text-xs font-semibold text-slate-700 mb-1">
                    Estado Inicial
                  </label>
                  <select
                    id="sr-state"
                    value={returnInitialStatus}
                    onChange={(e) =>
                      setReturnInitialStatus(e.target.value as typeof returnInitialStatus)
                    }
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl"
                  >
                    <option value="pendente_avaliacao">Pendente de avaliação</option>
                    <option value="em_quarentena">Em quarentena</option>
                    <option value="bloqueado">Bloqueado</option>
                  </select>
                </div>
              </div>
              <div>
                <label htmlFor="sr-cond" className="block text-xs font-semibold text-slate-700 mb-1">
                  Condição do Material
                </label>
                <input
                  id="sr-cond"
                  type="text"
                  value={returnCondition}
                  onChange={(e) => setReturnCondition(e.target.value)}
                  placeholder="Ex: Embalagem fechada, sem umidade"
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label htmlFor="sr-reason" className="block text-xs font-semibold text-slate-700 mb-1">
                  Motivo (obrigatório)
                </label>
                <input
                  id="sr-reason"
                  type="text"
                  required
                  minLength={5}
                  value={returnReason}
                  onChange={(e) => setReturnReason(e.target.value)}
                  placeholder="Ex: Sobra de kit não utilizado no consultório"
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowReturnModal(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-xl"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-xl"
                >
                  Registrar em Avaliação
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Lot Inspection Modal (§2) */}
      {inspectLot && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="lot-detail-title"
          className="fixed inset-0 z-50 bg-slate-900/30 backdrop-blur-[1px] flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-6 space-y-4 text-xs">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 id="lot-detail-title" className="text-base font-bold text-slate-900">
                Detalhes do Lote {inspectLot.lotNumber}
              </h3>
              <button
                type="button"
                onClick={() => setInspectLot(null)}
                className="text-xs font-semibold text-slate-500 hover:text-slate-800"
              >
                Fechar
              </button>
            </div>
            <div className="space-y-2 text-slate-700">
              <p>
                <span className="font-semibold text-slate-900">Insumo:</span> {inspectSupply?.name}{' '}
                ({inspectSupply?.code})
              </p>
              <p>
                <span className="font-semibold text-slate-900">Fornecedor:</span>{' '}
                {inspectSupplier?.name || 'Padrão'}
              </p>
              <p>
                <span className="font-semibold text-slate-900">Status Operacional:</span>{' '}
                {LOT_STATUS_LABEL[getLotEffectiveStatus(inspectLot)]?.text}
              </p>
              <p>
                <span className="font-semibold text-slate-900">Classificação de Validade:</span>{' '}
                {classifyExpiryRisk(inspectLot.expiryDate, nowIso, data.config).label}
              </p>
              <p>
                <span className="font-semibold text-slate-900">Saldo atual:</span>{' '}
                {inspectLot.quantity} {inspectSupply?.unit}
              </p>
              {inspectLot.invoiceNumber && (
                <p>
                  <span className="font-semibold text-slate-900">NF / Documento:</span>{' '}
                  {inspectLot.invoiceNumber}
                </p>
              )}
              {inspectLot.blockedReason && (
                <p className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 font-medium">
                  Motivo da restrição: {inspectLot.blockedReason}
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Discard Modal */}
      {discardLotId && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="discard-modal-title"
          className="fixed inset-0 z-50 bg-slate-900/30 backdrop-blur-[1px] flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 id="discard-modal-title" className="text-base font-bold text-slate-900">
                Perda e Descarte (Processo 04)
              </h3>
              <button
                type="button"
                onClick={() => setDiscardLotId(null)}
                className="text-xs font-semibold text-slate-500 hover:text-slate-800"
              >
                Fechar
              </button>
            </div>
            <form onSubmit={handleDiscardSubmit} className="space-y-4">
              <div>
                <label htmlFor="discard-qty" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Quantidade a Descartar
                </label>
                <input
                  id="discard-qty"
                  type="number"
                  min={1}
                  required
                  value={discardQty}
                  onChange={(e) => setDiscardQty(Math.max(1, Number(e.target.value)))}
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl font-mono"
                />
              </div>

              <div>
                <label htmlFor="discard-reason" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Motivo Obrigatório
                </label>
                <select
                  id="discard-reason"
                  value={discardReason}
                  onChange={(e) =>
                    setDiscardReason(e.target.value as 'vencimento' | 'dano_fisico' | 'contaminacao')
                  }
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl"
                >
                  <option value="vencimento">Vencimento de Validade</option>
                  <option value="dano_fisico">Dano Físico / Embalagem Violada</option>
                  <option value="contaminacao">Contaminação / Desvio Térmico</option>
                </select>
              </div>

              <div>
                <label htmlFor="discard-note" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Observação Justificativa
                </label>
                <input
                  id="discard-note"
                  type="text"
                  required
                  value={discardNote}
                  onChange={(e) => setDiscardNote(e.target.value)}
                  placeholder="Descreva o motivo do descarte..."
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setDiscardLotId(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded-xl"
                >
                  Confirmar Descarte
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
