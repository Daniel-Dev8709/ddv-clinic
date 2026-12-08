import React, { useMemo, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Clock,
  FilePlus2,
  PackageCheck,
  Plus,
  ShieldAlert,
  Trash2,
  XCircle,
} from 'lucide-react';
import { api } from '../api/client';
import {
  compareQuotationProposals,
  evaluateQuotationThreshold,
  formatBRL,
} from '../shared/clinicRules';
import type { ClinicBootstrapPayload, Quotation } from '../shared/types';

interface QuotationsViewProps {
  token: string;
  data: ClinicBootstrapPayload;
  onRefresh: () => Promise<void>;
}

interface ProposalDraft {
  supplierId: string;
  unitPrice: number;
  additionalCosts: number;
  leadTimeHours: number;
  offeredQuantity: number;
  quoteValidUntil: string;
  paymentTerms: string;
  notes: string;
}

const STATUS_LABEL: Record<Quotation['status'], { text: string; color: string }> = {
  em_cotacao: { text: 'Em Cotação', color: 'text-slate-600' },
  aguardando_aprovacao: { text: 'Aguardando Gestor (RN13)', color: 'text-amber-700' },
  aprovada: { text: 'Aprovada · Aguardando Entrega', color: 'text-teal-700' },
  rejeitada: { text: 'Rejeitada', color: 'text-red-700' },
  recebida: { text: 'Recebida no Estoque', color: 'text-emerald-700' },
};

function defaultValidUntilDate(): string {
  return new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
}

export const QuotationsView: React.FC<QuotationsViewProps> = ({ token, data, onRefresh }) => {
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [supplyId, setSupplyId] = useState(data.supplies[0]?.id || '');
  const [requestedQty, setRequestedQty] = useState(10);

  const makeInitialProposals = (): ProposalDraft[] => [
    {
      supplierId: data.suppliers[0]?.id || '',
      unitPrice: 120,
      additionalCosts: 0,
      leadTimeHours: data.suppliers[0]?.avgLeadTimeHours || 24,
      offeredQuantity: 10,
      quoteValidUntil: defaultValidUntilDate(),
      paymentTerms: '28 dias',
      notes: 'Entrega expressa',
    },
    {
      supplierId: data.suppliers[1]?.id || data.suppliers[0]?.id || '',
      unitPrice: 132,
      additionalCosts: 25,
      leadTimeHours: data.suppliers[1]?.avgLeadTimeHours || 48,
      offeredQuantity: 10,
      quoteValidUntil: defaultValidUntilDate(),
      paymentTerms: '30/60 dias',
      notes: 'Condição parcelada',
    },
  ];

  const [proposals, setProposals] = useState<ProposalDraft[]>(makeInitialProposals);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [selectionJustification, setSelectionJustification] = useState('');

  // Manager override during review
  const [overrideProposalByQuote, setOverrideProposalByQuote] = useState<Record<string, string>>({});
  const [decisionNoteByQuote, setDecisionNoteByQuote] = useState<Record<string, string>>({});

  // Receive quotation modal
  const [receiveQuotation, setReceiveQuotation] = useState<Quotation | null>(null);
  const [receiveLotNumber, setReceiveLotNumber] = useState('');
  const [receiveExpiry, setReceiveExpiry] = useState('');
  const [receiveInvoice, setReceiveInvoice] = useState('');
  const [receiveLocationId, setReceiveLocationId] = useState(data.locations[0]?.id || '');

  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null,
  );

  const nowIso = new Date().toISOString();

  const draftComparison = useMemo(() => {
    const simulated = proposals.map((p, idx) => ({
      id: `draft-${idx}`,
      supplierId: p.supplierId,
      supplierName: data.suppliers.find((s) => s.id === p.supplierId)?.name || `Fornecedor ${idx + 1}`,
      offeredQuantity: p.offeredQuantity,
      unitPrice: p.unitPrice,
      additionalCosts: p.additionalCosts,
      totalValue: Math.round(p.unitPrice * requestedQty * 100) / 100,
      leadTimeHours: p.leadTimeHours,
      quoteValidUntil: p.quoteValidUntil,
      paymentTerms: p.paymentTerms,
      available: true,
    }));
    return compareQuotationProposals(simulated, nowIso);
  }, [proposals, requestedQty, data.suppliers, nowIso]);

  const safeSelectedIdx = Math.min(selectedIdx, Math.max(0, proposals.length - 1));
  const selectedDraft = proposals[safeSelectedIdx];
  const previewTotal = selectedDraft
    ? Math.round((selectedDraft.unitPrice * requestedQty + (selectedDraft.additionalCosts || 0)) * 100) /
      100
    : 0;
  const previewThreshold = evaluateQuotationThreshold(previewTotal, data.config.approvalThreshold);
  const selectedIsCheapest =
    draftComparison.cheapestProposalId === `draft-${safeSelectedIdx}`;

  const handleOpenCreateModal = () => {
    setSupplyId(data.supplies[0]?.id || '');
    setRequestedQty(10);
    setProposals(makeInitialProposals());
    setSelectedIdx(0);
    setSelectionJustification('');
    setShowCreateModal(true);
  };

  const handleUpdateProposal = (index: number, patch: Partial<ProposalDraft>) => {
    setProposals((prev) => prev.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  };

  const handleAddProposalRow = () => {
    if (proposals.length >= 4) return;
    const fallbackSupplier =
      data.suppliers[proposals.length % Math.max(1, data.suppliers.length)]?.id || '';
    setProposals((prev) => [
      ...prev,
      {
        supplierId: fallbackSupplier,
        unitPrice: 125,
        additionalCosts: 0,
        leadTimeHours: data.config.quotationSlaHours,
        offeredQuantity: requestedQty,
        quoteValidUntil: defaultValidUntilDate(),
        paymentTerms: 'À vista / 28d',
        notes: '',
      },
    ]);
  };

  const handleRemoveProposalRow = (index: number) => {
    if (proposals.length <= 1) return;
    setProposals((prev) => prev.filter((_, i) => i !== index));
    if (selectedIdx >= index && selectedIdx > 0) {
      setSelectedIdx(selectedIdx - 1);
    }
  };

  const handleCreateQuotation = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!selectedIsCheapest && selectionJustification.trim().length < 5) {
      setFeedback({
        type: 'error',
        message:
          'Informe uma justificativa (mín. 5 caracteres) ao escolher uma proposta que não é a de menor custo total.',
      });
      return;
    }

    setBusyId('new');
    try {
      const res = await api.createQuotation(token, {
        supplyId,
        requestedQuantity: requestedQty,
        proposals: proposals.map((p) => ({
          supplierId: p.supplierId,
          offeredQuantity: p.offeredQuantity,
          unitPrice: p.unitPrice,
          additionalCosts: p.additionalCosts,
          leadTimeHours: p.leadTimeHours,
          quoteValidUntil: p.quoteValidUntil,
          paymentTerms: p.paymentTerms,
          notes: p.notes,
        })),
        selectedIndex: safeSelectedIdx,
        selectionJustification: selectionJustification.trim() || undefined,
      });
      setShowCreateModal(false);
      await onRefresh();
      setFeedback({
        type: 'success',
        message: res.quotation.requiresManagerApproval
          ? `Cotação ${res.quotation.code} criada (${formatBRL(res.quotation.totalValue)}) e enviada para aprovação do Gestor (RN13).`
          : `Cotação ${res.quotation.code} aprovada automaticamente dentro da alçada (${formatBRL(res.quotation.totalValue)}).`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao criar cotação.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleDecide = async (q: Quotation, decision: 'aprovada' | 'rejeitada') => {
    const chosenId = overrideProposalByQuote[q.id] || q.selectedProposalId;
    const note = decisionNoteByQuote[q.id]?.trim() || '';
    const comparison = compareQuotationProposals(q.proposals, nowIso);

    if (
      decision === 'aprovada' &&
      chosenId &&
      comparison.cheapestProposalId &&
      chosenId !== comparison.cheapestProposalId &&
      !q.selectionJustification &&
      note.length < 5
    ) {
      setFeedback({
        type: 'error',
        message:
          'Informe justificativa para aprovar proposta diferente da opção de menor custo total.',
      });
      return;
    }

    setBusyId(q.id);
    setFeedback(null);
    try {
      await api.decideQuotation(
        token,
        q.id,
        decision,
        note ||
          (decision === 'aprovada'
            ? 'Aprovado formalmente pela alçada financeira.'
            : 'Reprovado na revisão de custo.'),
        chosenId,
      );
      await onRefresh();
      setFeedback({
        type: 'success',
        message: `Cotação ${q.code} ${decision === 'aprovada' ? 'aprovada' : 'rejeitada'} e registrada em auditoria.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao registrar decisão.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleReceiveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!receiveQuotation) return;
    setBusyId(receiveQuotation.id);
    setFeedback(null);
    try {
      await api.receiveQuotation(token, receiveQuotation.id, {
        lotNumber: receiveLotNumber,
        expiryDate: receiveExpiry,
        locationId: receiveLocationId,
        invoiceNumber: receiveInvoice.trim() || undefined,
      });
      setReceiveQuotation(null);
      setReceiveLotNumber('');
      setReceiveExpiry('');
      setReceiveInvoice('');
      await onRefresh();
      setFeedback({
        type: 'success',
        message: `Ordem ${receiveQuotation.code} recebida e lote integrado ao estoque FEFO.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao receber ordem.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const canManageQuotations = data.user.role === 'gestor' || data.user.role === 'manutencao';

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Cotações &amp; Alçada de Compras (RN13 / RN23)
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Comparativo lado a lado (menor preço, frete, prazo e validade) · aprovação formal acima
            de{' '}
            <span className="font-mono tabular-nums text-slate-700">
              {formatBRL(data.config.approvalThreshold)}
            </span>
          </p>
        </div>
        {canManageQuotations && (
          <button
            type="button"
            onClick={handleOpenCreateModal}
            className="px-4 py-2.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-xl flex items-center gap-2 whitespace-nowrap self-start sm:self-auto min-h-[40px] transition-colors"
          >
            <FilePlus2 className="w-4 h-4" />
            <span>Nova Cotação</span>
          </button>
        )}
      </div>

      {feedback && (
        <div
          role="status"
          className={`p-4 rounded-xl border text-sm font-medium ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          {feedback.message}
        </div>
      )}

      {data.quotations.length === 0 ? (
        <section className="bg-white border border-slate-200/90 rounded-2xl p-10 text-center space-y-3">
          <p className="text-sm font-semibold text-slate-800">Nenhuma cotação registrada ainda.</p>
          <p className="text-xs text-slate-500">
            Dispare uma nova cotação ou converta uma recomendação de compra no painel executivo.
          </p>
        </section>
      ) : (
        <div className="space-y-6">
          {data.quotations.map((q) => {
            const st = STATUS_LABEL[q.status];
            const comparison = compareQuotationProposals(q.proposals, nowIso);
            const activeSelectedId = overrideProposalByQuote[q.id] || q.selectedProposalId;
            const selectedProposal =
              q.proposals.find((p) => p.id === activeSelectedId) || q.proposals[0];
            const selectedEffectiveTotal =
              (selectedProposal && comparison.rows[selectedProposal.id]?.effectiveTotal) ||
              q.totalValue;

            return (
              <section
                key={q.id}
                className="bg-white border border-slate-200/90 rounded-2xl p-6 space-y-5"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono font-bold text-slate-900">{q.code}</span>
                      <span aria-hidden="true" className="text-slate-300">
                        ·
                      </span>
                      <span className={`font-semibold ${st.color}`}>{st.text}</span>
                      {q.requiresManagerApproval && (
                        <>
                          <span aria-hidden="true" className="text-slate-300">
                            ·
                          </span>
                          <span className="text-amber-700 font-medium flex items-center gap-1">
                            <ShieldAlert className="w-3.5 h-3.5" />
                            Exige alçada Gestor
                          </span>
                        </>
                      )}
                      {comparison.hasExpiredProposals && (
                        <>
                          <span aria-hidden="true" className="text-slate-300">
                            ·
                          </span>
                          <span className="text-red-700 font-medium">
                            Contém proposta expirada
                          </span>
                        </>
                      )}
                    </div>
                    <h2 className="text-base font-bold text-slate-900 mt-1">
                      {q.supplyName} ·{' '}
                      <span className="font-mono tabular-nums">{q.requestedQuantity} un.</span>
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Criada por {q.createdBy} em {new Date(q.createdAt).toLocaleString('pt-BR')}
                      {q.approvedBy ? ` · Decisão: ${q.approvedBy}` : ''}
                    </p>
                    {q.selectionJustification && (
                      <p className="text-xs text-slate-600 mt-1">
                        Critério de seleção:{' '}
                        <span className="font-medium text-slate-800">{q.selectionJustification}</span>
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <div className="text-left sm:text-right mr-2">
                      <p className="text-[11px] font-medium text-slate-500">Proposta Selecionada</p>
                      <p className="text-lg font-bold text-slate-900 font-mono tabular-nums">
                        {formatBRL(selectedEffectiveTotal)}
                      </p>
                    </div>

                    {canManageQuotations && q.status === 'aprovada' && (
                      <button
                        type="button"
                        onClick={() => setReceiveQuotation(q)}
                        className="px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg flex items-center gap-1.5 whitespace-nowrap min-h-[36px] transition-colors"
                      >
                        <PackageCheck className="w-3.5 h-3.5" />
                        <span>Receber no Estoque</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Side-by-Side Comparison Table */}
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-100 text-[11px] text-slate-500 font-semibold">
                        <th className="py-2.5 pr-4">Fornecedor</th>
                        <th className="py-2.5 px-3">Condições &amp; Validade</th>
                        <th className="py-2.5 px-3">Prazo</th>
                        <th className="py-2.5 px-3 text-right">Unit. + Adic.</th>
                        <th className="py-2.5 px-3 text-right">Total Efetivo</th>
                        <th className="py-2.5 px-3 text-right">Dif. p/ Menor</th>
                        <th className="py-2.5 pl-3 text-right">Seleção</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {q.proposals.map((p) => {
                        const row = comparison.rows[p.id];
                        const isWinner = p.id === activeSelectedId;
                        const isReviewable = canManageQuotations && q.status === 'aguardando_aprovacao';
                        return (
                          <tr
                            key={p.id}
                            className={
                              row?.isExpired
                                ? 'bg-red-50/40'
                                : isWinner
                                  ? 'bg-teal-50/45'
                                  : 'hover:bg-slate-50/60'
                            }
                          >
                            <td className="py-3 pr-4">
                              <p className="font-semibold text-slate-900">{p.supplierName}</p>
                              <div className="flex flex-wrap items-center gap-2 mt-0.5 text-[11px]">
                                {row?.isLowestTotal && !row.isExpired && (
                                  <span className="text-emerald-700 font-semibold flex items-center gap-1">
                                    <Award className="w-3 h-3" />
                                    Menor Custo Total
                                  </span>
                                )}
                                {row?.isFastestLeadTime && !row.isExpired && (
                                  <span className="text-teal-700 font-semibold flex items-center gap-1">
                                    <Clock className="w-3 h-3" />
                                    Entrega Mais Rápida
                                  </span>
                                )}
                                {row?.isExpired && (
                                  <span className="text-red-700 font-semibold">
                                    Proposta Expirada ({p.quoteValidUntil})
                                  </span>
                                )}
                              </div>
                              {p.notes && <p className="text-[11px] text-slate-500 mt-0.5">{p.notes}</p>}
                            </td>
                            <td className="py-3 px-3 text-slate-600">
                              <p>{p.paymentTerms || '28 dias'}</p>
                              <p className="text-[11px] font-mono text-slate-500">
                                Qtd: {p.offeredQuantity || q.requestedQuantity} un.
                                {p.quoteValidUntil ? ` · Val.: ${p.quoteValidUntil}` : ''}
                              </p>
                            </td>
                            <td className="py-3 px-3 font-mono text-slate-700 whitespace-nowrap">
                              {p.leadTimeHours}h
                            </td>
                            <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                              <p>{formatBRL(p.unitPrice)}</p>
                              {(p.additionalCosts || 0) > 0 && (
                                <p className="text-[11px] text-slate-500">
                                  + {formatBRL(p.additionalCosts || 0)}
                                </p>
                              )}
                            </td>
                            <td className="py-3 px-3 text-right font-mono tabular-nums font-bold text-slate-900 whitespace-nowrap">
                              {formatBRL(row?.effectiveTotal ?? p.totalValue)}
                            </td>
                            <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                              {row && row.diffFromCheapest > 0 ? (
                                <span className="text-amber-700">
                                  +{formatBRL(row.diffFromCheapest)}
                                </span>
                              ) : row?.isLowestTotal ? (
                                <span className="text-emerald-700 font-semibold">Base (0,00)</span>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                            <td className="py-3 pl-3 text-right whitespace-nowrap">
                              {isReviewable ? (
                                <button
                                  type="button"
                                  disabled={row?.isExpired || !p.available}
                                  onClick={() =>
                                    setOverrideProposalByQuote((prev) => ({
                                      ...prev,
                                      [q.id]: p.id,
                                    }))
                                  }
                                  className={`px-2.5 py-1 text-[11px] font-semibold rounded-lg border transition-colors disabled:opacity-40 ${
                                    isWinner
                                      ? 'bg-teal-700 text-white border-teal-700'
                                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                                  }`}
                                >
                                  {isWinner ? 'Selecionada' : 'Selecionar'}
                                </button>
                              ) : isWinner ? (
                                <span className="font-semibold text-teal-700">Vencedora</span>
                              ) : (
                                <span className="text-slate-400">Alternativa</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Manager decision bar */}
                {canManageQuotations && q.status === 'aguardando_aprovacao' && (
                  <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
                    <input
                      type="text"
                      aria-label={`Justificativa da decisão para ${q.code}`}
                      value={decisionNoteByQuote[q.id] || ''}
                      onChange={(e) =>
                        setDecisionNoteByQuote((prev) => ({ ...prev, [q.id]: e.target.value }))
                      }
                      placeholder="Justificativa gerencial (obrigatória se escolher proposta mais cara ou rejeitar)..."
                      className="flex-1 px-3 py-2 text-xs bg-slate-50/70 border border-slate-200 rounded-xl focus:outline-none focus:border-teal-600"
                    />
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={busyId === q.id}
                        onClick={() => handleDecide(q, 'aprovada')}
                        className="px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg flex items-center gap-1.5 whitespace-nowrap min-h-[36px] transition-colors"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Aprovar Compra</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyId === q.id}
                        onClick={() => handleDecide(q, 'rejeitada')}
                        className="px-3.5 py-2 text-xs font-semibold text-red-700 bg-white border border-red-200 hover:bg-red-50 rounded-lg flex items-center gap-1.5 whitespace-nowrap min-h-[36px] transition-colors"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Rejeitar</span>
                      </button>
                    </div>
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      {/* Create Quotation Modal */}
      {showCreateModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="new-quote-title"
          className="fixed inset-0 z-50 bg-slate-900/35 backdrop-blur-[1px] flex items-center justify-center p-4"
        >
          <div className="w-full max-w-3xl max-h-[90vh] overflow-y-auto bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 id="new-quote-title" className="text-base font-bold text-slate-900">
                Disparar Nova Cotação Comparativa (RN13 / RN23)
              </h3>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="text-xs font-semibold text-slate-500 hover:text-slate-800"
              >
                Fechar
              </button>
            </div>

            <form onSubmit={handleCreateQuotation} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="q-supply" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Insumo
                  </label>
                  <select
                    id="q-supply"
                    value={supplyId}
                    onChange={(e) => setSupplyId(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-teal-600"
                  >
                    {data.supplies.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.unit})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="q-qty" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Quantidade Solicitada
                  </label>
                  <input
                    id="q-qty"
                    type="number"
                    min={1}
                    required
                    value={requestedQty}
                    onChange={(e) => {
                      const val = Math.max(1, Number(e.target.value));
                      setRequestedQty(val);
                    }}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl font-mono focus:outline-none focus:border-teal-600"
                  />
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800">
                    Propostas dos Fornecedores ({proposals.length}/4)
                  </span>
                  {proposals.length < 4 && (
                    <button
                      type="button"
                      onClick={handleAddProposalRow}
                      className="text-xs font-semibold text-teal-700 hover:text-teal-800 flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Adicionar Fornecedor</span>
                    </button>
                  )}
                </div>

                {proposals.map((prop, idx) => {
                  const rowInfo = draftComparison.rows[`draft-${idx}`];
                  const isChosen = safeSelectedIdx === idx;
                  return (
                    <div
                      key={idx}
                      className={`p-3.5 rounded-xl border space-y-3 ${
                        isChosen ? 'border-teal-600 bg-teal-50/25' : 'border-slate-200 bg-slate-50/40'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <label className="flex items-center gap-2 text-xs font-semibold text-slate-900 cursor-pointer">
                          <input
                            type="radio"
                            name="winner-proposal"
                            checked={isChosen}
                            onChange={() => setSelectedIdx(idx)}
                            className="accent-teal-700"
                          />
                          <span>Proposta {idx + 1}</span>
                          {rowInfo?.isLowestTotal && (
                            <span className="text-emerald-700">· Menor Custo</span>
                          )}
                          {rowInfo?.isFastestLeadTime && (
                            <span className="text-teal-700">· Mais Rápida</span>
                          )}
                        </label>
                        {proposals.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveProposalRow(idx)}
                            className="text-xs text-slate-400 hover:text-red-700"
                            title="Remover proposta"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                        <div className="col-span-2">
                          <label className="block text-[11px] text-slate-600 mb-1">Fornecedor</label>
                          <select
                            value={prop.supplierId}
                            onChange={(e) => handleUpdateProposal(idx, { supplierId: e.target.value })}
                            className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg"
                          >
                            {data.suppliers.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-600 mb-1">Preço Unit. (R$)</label>
                          <input
                            type="number"
                            step="0.01"
                            min={0.01}
                            required
                            value={prop.unitPrice}
                            onChange={(e) =>
                              handleUpdateProposal(idx, { unitPrice: Number(e.target.value) })
                            }
                            className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg font-mono"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-600 mb-1">Frete/Adic. (R$)</label>
                          <input
                            type="number"
                            step="0.01"
                            min={0}
                            value={prop.additionalCosts}
                            onChange={(e) =>
                              handleUpdateProposal(idx, { additionalCosts: Number(e.target.value) })
                            }
                            className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg font-mono"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-600 mb-1">Prazo (h)</label>
                          <input
                            type="number"
                            min={1}
                            value={prop.leadTimeHours}
                            onChange={(e) =>
                              handleUpdateProposal(idx, { leadTimeHours: Number(e.target.value) })
                            }
                            className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg font-mono"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-600 mb-1">Validade Proposta</label>
                          <input
                            type="date"
                            value={prop.quoteValidUntil}
                            onChange={(e) =>
                              handleUpdateProposal(idx, { quoteValidUntil: e.target.value })
                            }
                            className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg font-mono"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-600 mb-1">Pagamento</label>
                          <input
                            type="text"
                            value={prop.paymentTerms}
                            onChange={(e) =>
                              handleUpdateProposal(idx, { paymentTerms: e.target.value })
                            }
                            className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-600 mb-1">Total Efetivo</label>
                          <div className="px-2.5 py-1.5 bg-slate-100 rounded-lg font-mono font-semibold text-slate-900">
                            {formatBRL(rowInfo?.effectiveTotal || 0)}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {!selectedIsCheapest && (
                <div>
                  <label htmlFor="q-sel-just" className="block text-xs font-semibold text-amber-800 mb-1.5">
                    Justificativa de Seleção (Obrigatória — proposta escolhida não é a mais barata)
                  </label>
                  <input
                    id="q-sel-just"
                    type="text"
                    required
                    value={selectionJustification}
                    onChange={(e) => setSelectionJustification(e.target.value)}
                    placeholder="Ex: Prazo de entrega emergencial reduz risco de ruptura cirúrgica..."
                    className="w-full px-3 py-2 text-xs bg-white border border-amber-300 rounded-xl focus:outline-none focus:border-teal-600"
                  />
                </div>
              )}

              <div className="p-3.5 rounded-xl bg-slate-50/90 text-xs">
                <p className="font-semibold text-slate-900 font-mono tabular-nums">
                  Total estimado da proposta selecionada: {formatBRL(previewTotal)}
                </p>
                <p
                  className={`mt-1 ${
                    previewThreshold.requiresManagerApproval ? 'text-amber-700 font-semibold' : 'text-emerald-700'
                  }`}
                >
                  {previewThreshold.requiresManagerApproval
                    ? `Acima de ${formatBRL(previewThreshold.threshold)} — exigirá aprovação eletrônica do Gestor (RN13).`
                    : `Dentro da alçada automática (≤ ${formatBRL(previewThreshold.threshold)}).`}
                </p>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={busyId === 'new'}
                  className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-xl"
                >
                  Registrar Cotação
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Receive Quotation Modal */}
      {receiveQuotation && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="receive-quote-title"
          className="fixed inset-0 z-50 bg-slate-900/30 backdrop-blur-[1px] flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 id="receive-quote-title" className="text-base font-bold text-slate-900">
                Receber Ordem {receiveQuotation.code} no Estoque
              </h3>
              <button
                type="button"
                onClick={() => setReceiveQuotation(null)}
                className="text-xs font-semibold text-slate-500 hover:text-slate-800"
              >
                Fechar
              </button>
            </div>
            <form onSubmit={handleReceiveSubmit} className="space-y-4">
              <div>
                <label htmlFor="rec-lot" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Número do Lote Recebido
                </label>
                <input
                  id="rec-lot"
                  type="text"
                  required
                  value={receiveLotNumber}
                  onChange={(e) => setReceiveLotNumber(e.target.value)}
                  placeholder="Ex: LOT-REC90"
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl font-mono focus:outline-none focus:border-teal-600"
                />
              </div>
              <div>
                <label htmlFor="rec-exp" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Data de Validade
                </label>
                <input
                  id="rec-exp"
                  type="date"
                  required
                  value={receiveExpiry}
                  onChange={(e) => setReceiveExpiry(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl font-mono focus:outline-none focus:border-teal-600"
                />
              </div>
              <div>
                <label htmlFor="rec-nf" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Nota Fiscal / Documento (opcional)
                </label>
                <input
                  id="rec-nf"
                  type="text"
                  value={receiveInvoice}
                  onChange={(e) => setReceiveInvoice(e.target.value)}
                  placeholder="Ex: NF-2026-9910"
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl font-mono focus:outline-none focus:border-teal-600"
                />
              </div>
              <div>
                <label htmlFor="rec-loc" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Local de Armazenamento
                </label>
                <select
                  id="rec-loc"
                  value={receiveLocationId}
                  onChange={(e) => setReceiveLocationId(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-teal-600"
                >
                  {data.locations.map((loc) => (
                    <option key={loc.id} value={loc.id}>
                      {loc.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setReceiveQuotation(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={busyId === receiveQuotation.id}
                  className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-xl"
                >
                  Confirmar Recebimento
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
