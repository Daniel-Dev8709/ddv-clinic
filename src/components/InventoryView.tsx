import React, { useMemo, useState } from 'react';
import { CheckCircle2, ClipboardCheck, CloudOff, XCircle } from 'lucide-react';
import { api } from '../api/client';
import { formatBRL } from '../shared/clinicRules';
import type { ClinicBootstrapPayload, OfflineOperationType } from '../shared/types';

interface InventoryViewProps {
  token: string;
  data: ClinicBootstrapPayload;
  onRefresh: () => Promise<void>;
  isOffline: boolean;
  onEnqueueOffline: (params: {
    type: OfflineOperationType;
    label: string;
    payload: Record<string, unknown>;
  }) => void;
}

type LineCondition = 'ok' | 'vencido' | 'nao_localizado' | 'nao_cadastrado';

const CONDITION_LABEL: Record<LineCondition, string> = {
  ok: 'Íntegro / Conforme',
  vencido: 'Vencido no local',
  nao_localizado: 'Não localizado',
  nao_cadastrado: 'Divergência cadastral',
};

export const InventoryView: React.FC<InventoryViewProps> = ({
  token,
  data,
  onRefresh,
  isOffline,
  onEnqueueOffline,
}) => {
  const canCount = data.user.role === 'operacao' || data.user.role === 'manutencao';
  const canApprove = data.user.role === 'gestor' || data.user.role === 'manutencao';

  const [selectedLocationId, setSelectedLocationId] = useState(data.locations[0]?.id || '');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [conditions, setConditions] = useState<Record<string, LineCondition>>({});
  const [lineNotes, setLineNotes] = useState<Record<string, string>>({});
  const [justification, setJustification] = useState('');
  const [unregisteredFindings, setUnregisteredFindings] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error' | 'offline';
    message: string;
  } | null>(null);

  const categories = useMemo(
    () => Array.from(new Set(data.supplies.map((s) => s.category))).sort(),
    [data.supplies],
  );

  const locationLots = useMemo(
    () =>
      data.lots.filter((l) => {
        if (l.locationId !== selectedLocationId) return false;
        if (categoryFilter === 'all') return true;
        const supply = data.supplies.find((s) => s.id === l.supplyId);
        return supply?.category === categoryFilter;
      }),
    [data.lots, data.supplies, selectedLocationId, categoryFilter],
  );

  const getCountValue = (lotId: string, systemQty: number) =>
    counts[lotId] !== undefined ? counts[lotId] : systemQty;

  const hasDivergence =
    locationLots.some((l) => getCountValue(l.id, l.quantity) !== l.quantity) ||
    locationLots.some((l) => (conditions[l.id] || 'ok') !== 'ok') ||
    unregisteredFindings.trim().length > 0;

  const handleLocationChange = (locId: string) => {
    setSelectedLocationId(locId);
    setCounts({});
    setConditions({});
    setLineNotes({});
    setJustification('');
    setUnregisteredFindings('');
    setFeedback(null);
  };

  const handleSubmitCount = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (locationLots.length === 0) {
      setFeedback({ type: 'error', message: 'Nenhum lote cadastrado para este filtro.' });
      return;
    }
    if (hasDivergence && justification.trim().length < 5) {
      setFeedback({
        type: 'error',
        message:
          'RN25: Informe justificativa textual obrigatória para divergências ou ocorrências encontradas.',
      });
      return;
    }

    const payloadCounts = locationLots.map((l) => ({
      lotId: l.id,
      countedQuantity: getCountValue(l.id, l.quantity),
      itemCondition: conditions[l.id] || 'ok',
      notes: lineNotes[l.id]?.trim() || undefined,
    }));

    const payload = {
      locationId: selectedLocationId,
      categoryFilter,
      counts: payloadCounts,
      justification: justification.trim(),
      unregisteredFindings: unregisteredFindings.trim() || undefined,
    };

    if (isOffline) {
      const locName = data.locations.find((l) => l.id === selectedLocationId)?.name || 'Local';
      onEnqueueOffline({
        type: 'contagem_inventario',
        label: `Inventário Físico · ${locName} (${payloadCounts.length} lote(s))`,
        payload,
      });
      setCounts({});
      setConditions({});
      setLineNotes({});
      setJustification('');
      setUnregisteredFindings('');
      setFeedback({
        type: 'offline',
        message:
          'Modo Offline (RF13): Contagem de inventário enfileirada localmente com ID único para validação ao reconectar.',
      });
      return;
    }

    setBusy(true);
    try {
      const res = await api.submitInventory(token, payload);
      setCounts({});
      setConditions({});
      setLineNotes({});
      setJustification('');
      setUnregisteredFindings('');
      await onRefresh();
      setFeedback({
        type: 'success',
        message:
          res.session.status === 'aguardando_aprovacao'
            ? `Sessão ${res.session.code} enviada para aprovação formal do Gestor (RN25).`
            : `Sessão ${res.session.code} concluída sem divergências.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao enviar inventário.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDecideInventory = async (id: string, decision: 'aprovado' | 'rejeitado') => {
    setBusy(true);
    setFeedback(null);
    try {
      await api.decideInventory(
        token,
        id,
        decision,
        decision === 'aprovado'
          ? 'Ajuste aprovado após validação de justificativa.'
          : 'Recontagem solicitada ao almoxarifado.',
      );
      await onRefresh();
      setFeedback({
        type: 'success',
        message:
          decision === 'aprovado'
            ? 'Ajuste de inventário aprovado, saldos atualizados e log gravado.'
            : 'Ajuste rejeitado. Recontagem solicitada.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao decidir inventário.',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Inventário Físico &amp; Ajuste Controlado (RN25)
        </h1>
        <p className="text-sm text-slate-500 mt-1">
          Confronto por local e categoria entre contagem física e sistema com aprovação gerencial
          antes de ajustar o saldo
        </p>
      </div>

      {feedback && (
        <div
          role="status"
          className={`p-4 rounded-xl border text-sm font-medium flex items-center gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : feedback.type === 'offline'
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          {feedback.type === 'offline' && <CloudOff className="w-4 h-4 shrink-0" />}
          <span>{feedback.message}</span>
        </div>
      )}

      {/* Physical Count Form (Operação / Manutenção) */}
      {canCount && (
        <section className="bg-white border border-slate-200/90 rounded-2xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div>
              <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                <ClipboardCheck className="w-4 h-4 text-teal-700" />
                <span>Nova Sessão de Contagem Física</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Ajustes com divergência permanecem bloqueados até aprovação do Gestor (RN25)
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Local da contagem"
                value={selectedLocationId}
                onChange={(e) => handleLocationChange(e.target.value)}
                className="px-3.5 py-2 text-xs font-medium bg-white border border-slate-200 rounded-xl text-slate-800 min-h-[38px] focus:outline-none focus:border-teal-600"
              >
                {data.locations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.name}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filtrar categoria do inventário"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="px-3.5 py-2 text-xs font-medium bg-white border border-slate-200 rounded-xl text-slate-800 min-h-[38px] focus:outline-none focus:border-teal-600"
              >
                <option value="all">Todas as Categorias</option>
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <form onSubmit={handleSubmitCount} className="space-y-4">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50/50 text-[11px] font-semibold text-slate-500">
                    <th className="py-3 px-4">Insumo / Lote</th>
                    <th className="py-3 px-3 text-right">Sistema</th>
                    <th className="py-3 px-3 text-right">Contagem</th>
                    <th className="py-3 px-3">Condição Física</th>
                    <th className="py-3 px-3">Observação</th>
                    <th className="py-3 px-4 text-right">Divergência</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {locationLots.map((lot) => {
                    const supply = data.supplies.find((s) => s.id === lot.supplyId);
                    const counted = getCountValue(lot.id, lot.quantity);
                    const diff = counted - lot.quantity;
                    return (
                      <tr key={lot.id} className="hover:bg-slate-50/60 transition-colors">
                        <td className="py-3.5 px-4">
                          <p className="font-semibold text-slate-900">{supply?.name}</p>
                          <p className="text-xs text-slate-500 font-mono mt-0.5">
                            {lot.lotNumber} · {supply?.category}
                          </p>
                        </td>
                        <td className="py-3.5 px-3 text-right font-mono tabular-nums text-slate-600">
                          {lot.quantity} {supply?.unit}
                        </td>
                        <td className="py-3.5 px-3 text-right">
                          <input
                            type="number"
                            min={0}
                            aria-label={`Contagem de ${supply?.name} lote ${lot.lotNumber}`}
                            value={counted}
                            onChange={(e) =>
                              setCounts((prev) => ({
                                ...prev,
                                [lot.id]: Math.max(0, Number(e.target.value)),
                              }))
                            }
                            className="w-20 px-2.5 py-1.5 text-right text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                          />
                        </td>
                        <td className="py-3.5 px-3">
                          <select
                            aria-label={`Condição de ${lot.lotNumber}`}
                            value={conditions[lot.id] || 'ok'}
                            onChange={(e) =>
                              setConditions((prev) => ({
                                ...prev,
                                [lot.id]: e.target.value as LineCondition,
                              }))
                            }
                            className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                          >
                            <option value="ok">Íntegro / Conforme</option>
                            <option value="vencido">Vencido no local</option>
                            <option value="nao_localizado">Não localizado</option>
                            <option value="nao_cadastrado">Divergência cadastral</option>
                          </select>
                        </td>
                        <td className="py-3.5 px-3">
                          <input
                            type="text"
                            aria-label={`Observação lote ${lot.lotNumber}`}
                            value={lineNotes[lot.id] || ''}
                            onChange={(e) =>
                              setLineNotes((prev) => ({ ...prev, [lot.id]: e.target.value }))
                            }
                            placeholder="Opcional..."
                            className="w-32 px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                          />
                        </td>
                        <td
                          className={`py-3.5 px-4 text-right font-mono tabular-nums text-xs font-semibold ${
                            diff === 0
                              ? 'text-slate-400'
                              : diff > 0
                                ? 'text-emerald-700'
                                : 'text-red-700'
                          }`}
                        >
                          {diff > 0 ? `+${diff}` : diff}
                        </td>
                      </tr>
                    );
                  })}
                  {locationLots.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-xs text-slate-500">
                        Nenhum lote alocado neste local/categoria.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="inv-justification"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Justificativa das Divergências{' '}
                  {hasDivergence ? '(Obrigatória - RN25)' : '(Opcional sem divergências)'}
                </label>
                <input
                  id="inv-justification"
                  type="text"
                  value={justification}
                  onChange={(e) => setJustification(e.target.value)}
                  required={hasDivergence}
                  placeholder="Explique a causa da diferença entre contagem física e sistema..."
                  className="w-full px-3 py-2.5 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-teal-600"
                />
              </div>

              <div>
                <label
                  htmlFor="inv-unregistered"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Ocorrências / Itens Encontrados Sem Cadastro (opcional)
                </label>
                <input
                  id="inv-unregistered"
                  type="text"
                  value={unregisteredFindings}
                  onChange={(e) => setUnregisteredFindings(e.target.value)}
                  placeholder="Ex: 2 caixas de gaze sem etiqueta identificadas na prateleira B..."
                  className="w-full px-3 py-2.5 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-teal-600"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={busy || locationLots.length === 0}
                className="px-5 py-2.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-xl min-h-[40px] transition-colors"
              >
                {isOffline
                  ? 'Enfileirar Contagem Offline (RF13)'
                  : hasDivergence
                    ? 'Submeter Ajuste para Aprovação'
                    : 'Finalizar Conferência'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Sessions History & Manager Approval */}
      <section className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100">
          <h2 className="text-base font-semibold text-slate-900">
            Sessões de Inventário &amp; Aprovações (RN25)
          </h2>
        </div>

        {data.inventories.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Nenhuma sessão de inventário registrada nesta clínica ainda.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {data.inventories.map((inv) => (
              <div key={inv.id} className="p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono font-bold text-slate-900">{inv.code}</span>
                      <span aria-hidden="true" className="text-slate-300">
                        ·
                      </span>
                      <span
                        className={`font-semibold ${
                          inv.status === 'aguardando_aprovacao'
                            ? 'text-amber-700'
                            : inv.status === 'aprovado'
                              ? 'text-emerald-700'
                              : 'text-red-700'
                        }`}
                      >
                        {inv.status === 'aguardando_aprovacao'
                          ? 'Aguardando Gestor'
                          : inv.status === 'aprovado'
                            ? 'Aprovado'
                            : 'Rejeitado'}
                      </span>
                      <span aria-hidden="true" className="text-slate-300">
                        ·
                      </span>
                      <span className="text-slate-600">{inv.areaName}</span>
                    </div>
                    <p className="text-xs text-slate-600 mt-1">
                      Justificativa: <span className="text-slate-900">{inv.justification}</span>
                    </p>
                    {inv.unregisteredFindings && (
                      <p className="text-xs text-amber-800 mt-1">
                        Ocorrências sem cadastro: {inv.unregisteredFindings}
                      </p>
                    )}
                    <p className="text-[11px] text-slate-400 mt-1">
                      Contado por {inv.countedBy} em {new Date(inv.createdAt).toLocaleString('pt-BR')}
                      {inv.reviewedBy ? ` · Revisado por ${inv.reviewedBy}` : ''}
                    </p>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    {data.user.role !== 'operacao' && (
                      <span className="text-sm font-bold font-mono tabular-nums text-slate-900">
                        {formatBRL(inv.totalDivergenceValue)}
                      </span>
                    )}

                    {canApprove && inv.status === 'aguardando_aprovacao' && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleDecideInventory(inv.id, 'aprovado')}
                          className="px-3.5 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg flex items-center gap-1 whitespace-nowrap min-h-[36px] transition-colors"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Aprovar Ajuste</span>
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleDecideInventory(inv.id, 'rejeitado')}
                          className="px-3.5 py-1.5 text-xs font-semibold text-red-700 bg-white border border-red-200 hover:bg-red-50 rounded-lg flex items-center gap-1 whitespace-nowrap min-h-[36px] transition-colors"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Rejeitar</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-1">
                  {inv.lines.map((line) => (
                    <div
                      key={line.lotId}
                      className="px-3.5 py-2.5 rounded-xl bg-slate-50/90 text-xs flex items-center justify-between"
                    >
                      <div className="truncate pr-2">
                        <p className="font-semibold text-slate-800 truncate">{line.supplyName}</p>
                        <p className="text-[11px] font-mono text-slate-500">
                          {line.lotNumber}
                          {line.itemCondition && line.itemCondition !== 'ok'
                            ? ` · ${CONDITION_LABEL[line.itemCondition]}`
                            : ''}
                        </p>
                      </div>
                      <div className="text-right font-mono tabular-nums shrink-0">
                        <p className="text-slate-600">
                          {line.systemQuantity} → {line.countedQuantity}
                        </p>
                        <p
                          className={`font-semibold ${
                            line.divergence === 0
                              ? 'text-slate-400'
                              : line.divergence < 0
                                ? 'text-red-700'
                                : 'text-emerald-700'
                          }`}
                        >
                          {line.divergence > 0 ? `+${line.divergence}` : line.divergence}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
