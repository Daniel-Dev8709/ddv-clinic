import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  CloudOff,
  PackageCheck,
  Plus,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import { api } from '../api/client';
import {
  classifyExpiryRisk,
  selectFefoLots,
  validateE03Substitution,
} from '../shared/clinicRules';
import type { ClinicBootstrapPayload, OfflineOperationType, ProcedureKit } from '../shared/types';

interface KitDispenseViewProps {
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

export const KitDispenseView: React.FC<KitDispenseViewProps> = ({
  token,
  data,
  onRefresh,
  isOffline,
  onEnqueueOffline,
}) => {
  const activeKits = data.kits.filter((k) => k.active);
  const [selectedKitId, setSelectedKitId] = useState<string>(activeKits[0]?.id || '');
  const [selectedLocationId, setSelectedLocationId] = useState<string>(
    data.locations[1]?.id || data.locations[0]?.id || '',
  );
  const [procedureReference, setProcedureReference] = useState('');

  // Exception E03 state
  const [showE03, setShowE03] = useState(false);
  const [overrides, setOverrides] = useState<
    Record<string, { replacementSupplyId: string; quantity: number }>
  >({});
  const [extraItems, setExtraItems] = useState<Array<{ supplyId: string; quantity: number }>>([]);
  const [e03Justification, setE03Justification] = useState('');

  // Return / Quarantine §1.3 modal state (never auto-reintegrates!)
  const [showReturnModal, setShowReturnModal] = useState(false);
  const [returnLotId, setReturnLotId] = useState(data.lots[0]?.id || '');
  const [returnQty, setReturnQty] = useState(1);
  const [returnInitialStatus, setReturnInitialStatus] = useState<
    'pendente_avaliacao' | 'em_quarentena' | 'bloqueado'
  >('pendente_avaliacao');
  const [returnOriginLabel, setReturnOriginLabel] = useState('Sobra pós-procedimento');
  const [returnConditionAssessment, setReturnConditionAssessment] = useState('');
  const [returnReason, setReturnReason] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null,
  );

  const nowIso = new Date().toISOString();
  const selectedKit: ProcedureKit | undefined =
    activeKits.find((k) => k.id === selectedKitId) || activeKits[0];

  const fefoPlan = useMemo(() => {
    if (!selectedKit) return [];
    const lines = selectedKit.items.map((item) => {
      const sub = overrides[item.supplyId];
      const targetSupplyId = sub ? sub.replacementSupplyId : item.supplyId;
      const targetQty = sub ? sub.quantity : item.quantity;
      const supply = data.supplies.find((s) => s.id === targetSupplyId);
      const origSupply = data.supplies.find((s) => s.id === item.supplyId);
      const fefo = selectFefoLots(
        data.lots,
        targetSupplyId,
        targetQty,
        nowIso,
        selectedLocationId,
        data.config,
      );
      const subCheck =
        sub && origSupply && supply
          ? validateE03Substitution(origSupply, supply, item)
          : { authorized: true };
      return {
        originalSupplyId: item.supplyId,
        originalSupplyName: origSupply?.name || item.supplyId,
        isSubstituted: Boolean(sub),
        isExtra: false,
        supply,
        targetQty,
        fefo,
        subCheck,
      };
    });

    for (const extra of extraItems) {
      if (!extra.supplyId || extra.quantity <= 0) continue;
      const supply = data.supplies.find((s) => s.id === extra.supplyId);
      const fefo = selectFefoLots(
        data.lots,
        extra.supplyId,
        extra.quantity,
        nowIso,
        selectedLocationId,
        data.config,
      );
      lines.push({
        originalSupplyId: extra.supplyId,
        originalSupplyName: supply?.name || extra.supplyId,
        isSubstituted: false,
        isExtra: true,
        supply,
        targetQty: extra.quantity,
        fefo,
        subCheck: { authorized: true },
      });
    }

    return lines;
  }, [
    selectedKit,
    overrides,
    extraItems,
    data.lots,
    data.supplies,
    nowIso,
    selectedLocationId,
    data.config,
  ]);

  const blockingSubError = fefoPlan.find((l) => !l.subCheck.authorized)?.subCheck.reason;
  const blockingFefoError = fefoPlan.find((l) => l.fefo.errorCode !== 'OK')?.fefo.errorMessage;
  const blockingError = blockingSubError || blockingFefoError;
  const hasE03 = Object.keys(overrides).length > 0 || extraItems.length > 0;

  const handleSelectKit = (kitId: string) => {
    setSelectedKitId(kitId);
    setOverrides({});
    setExtraItems([]);
    setE03Justification('');
    setShowE03(false);
    setFeedback(null);
  };

  const handleConfirmDispense = async () => {
    if (!selectedKit) return;
    setFeedback(null);
    if (hasE03 && e03Justification.trim().length < 5) {
      setFeedback({
        type: 'error',
        message: 'Informe a justificativa da alteração pontual (E03) antes de confirmar a baixa.',
      });
      return;
    }

    const overrideList = Object.entries(overrides).map(([originalSupplyId, val]) => ({
      originalSupplyId,
      replacementSupplyId: val.replacementSupplyId,
      quantity: val.quantity,
    }));

    const payload = {
      kitId: selectedKit.id,
      locationId: selectedLocationId,
      procedureReference: procedureReference.trim() || undefined,
      overrides: overrideList,
      extraItems,
      exceptionJustification: hasE03 ? e03Justification.trim() : undefined,
    };

    if (isOffline) {
      onEnqueueOffline({
        type: 'baixa_kit',
        label: `Baixa Offline: ${selectedKit.name}${procedureReference ? ` (${procedureReference})` : ''}`,
        payload,
      });
      setOverrides({});
      setExtraItems([]);
      setE03Justification('');
      setProcedureReference('');
      setShowE03(false);
      setFeedback({
        type: 'success',
        message: `Modo Offline (RF13): "${selectedKit.name}" enfileirado com ID único para sincronização e validação no servidor.`,
      });
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.dispenseKit(token, payload);
      setOverrides({});
      setExtraItems([]);
      setE03Justification('');
      setProcedureReference('');
      setShowE03(false);
      await onRefresh();
      setFeedback({
        type: 'success',
        message: `Baixa confirmada: ${res.movement.kitName} (${res.movement.items.length} lote(s) FEFO atualizados em tempo real).`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao confirmar baixa.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleReturnSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    const payload = {
      lotId: returnLotId,
      quantity: returnQty,
      initialStatus: returnInitialStatus,
      integrityOk: returnInitialStatus === 'pendente_avaliacao',
      originLabel: returnOriginLabel.trim(),
      conditionAssessment: returnConditionAssessment.trim() || undefined,
      reason: returnReason.trim(),
    };

    if (isOffline) {
      onEnqueueOffline({
        type: 'devolucao_sobra',
        label: `Devolução Offline (${returnQty} un.) — Aguardando Avaliação`,
        payload,
      });
      setShowReturnModal(false);
      setReturnReason('');
      setReturnConditionAssessment('');
      setFeedback({
        type: 'success',
        message: 'Modo Offline (RF13): Devolução enfileirada sem retorno automático ao saldo.',
      });
      return;
    }

    setSubmitting(true);
    try {
      await api.returnToQuarantineOrStock(token, payload);
      setShowReturnModal(false);
      setReturnReason('');
      setReturnConditionAssessment('');
      await onRefresh();
      setFeedback({
        type: 'success',
        message:
          'Devolução registrada em fila de avaliação (RN24). O saldo disponível só será atualizado após aprovação formal.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao registrar devolução.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* Top Bar Summary */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Baixa Rápida por Kit &amp; Procedimento
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Conferência de saldo válido · Regra FEFO estrita · Bloqueio automático de vencidos e
            quarentena (LGPD)
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <label htmlFor="dispense-location" className="sr-only">
            Local de atendimento
          </label>
          <select
            id="dispense-location"
            value={selectedLocationId}
            onChange={(e) => setSelectedLocationId(e.target.value)}
            className="px-3.5 py-2 text-xs font-medium bg-white border border-slate-200 rounded-xl text-slate-700 min-h-[40px]"
          >
            {data.locations.map((loc) => (
              <option key={loc.id} value={loc.id}>
                {loc.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Intuitive 3-Step Flow Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
        <div className="bg-white border border-slate-200/80 rounded-xl px-4 py-3 flex items-center gap-3">
          <span className="w-6 h-6 rounded-full bg-teal-50 text-teal-800 font-bold flex items-center justify-center shrink-0">
            1
          </span>
          <span className="font-medium text-slate-800">Selecionar kit clínico</span>
        </div>
        <div className="bg-white border border-slate-200/80 rounded-xl px-4 py-3 flex items-center gap-3">
          <span className="w-6 h-6 rounded-full bg-teal-50 text-teal-800 font-bold flex items-center justify-center shrink-0">
            2
          </span>
          <span className="font-medium text-slate-800">Conferir lotes válidos FEFO</span>
        </div>
        <div className="bg-white border border-slate-200/80 rounded-xl px-4 py-3 flex items-center gap-3">
          <span className="w-6 h-6 rounded-full bg-teal-700 text-white font-bold flex items-center justify-center shrink-0">
            3
          </span>
          <span className="font-semibold text-slate-900">Confirmar baixa em 1 clique</span>
        </div>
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
            <AlertCircle className="w-5 h-5 text-red-700 shrink-0" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {activeKits.length === 0 ? (
        <section className="bg-white border border-slate-200/90 rounded-2xl p-10 text-center space-y-2">
          <p className="text-base font-semibold text-slate-900">
            Nenhum kit de procedimento cadastrado ainda
          </p>
          <p className="text-xs text-slate-500">
            Acesse &quot;Catálogo, Kits &amp; Locais&quot; no perfil Manutenção para montar seus
            primeiros kits clínicos.
          </p>
        </section>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Step 1: Select Procedure Kit */}
          <section className="lg:col-span-5 space-y-4">
            <div className="pb-2 border-b border-slate-200/80">
              <h2 className="text-base font-semibold text-slate-900">
                1º Clique: Selecione o Kit de Procedimento
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Toque em um kit para pré-alocar lotes válidos e liberados (FEFO)
              </p>
            </div>

            <div className="space-y-2.5">
              {activeKits.map((kit) => {
                const isSelected = kit.id === selectedKit?.id;
                return (
                  <button
                    key={kit.id}
                    type="button"
                    onClick={() => handleSelectKit(kit.id)}
                    className={`w-full text-left p-4 rounded-2xl border transition-colors min-h-[68px] ${
                      isSelected
                        ? 'bg-teal-50/70 border-teal-700 text-slate-900'
                        : 'bg-white border-slate-200/90 hover:bg-slate-50/80 text-slate-800'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold">{kit.name}</span>
                      {isSelected ? (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 whitespace-nowrap">
                          <Check className="w-3.5 h-3.5" />
                          <span>Selecionado</span>
                        </span>
                      ) : (
                        <span className="text-xs font-medium text-slate-400 whitespace-nowrap">
                          {kit.items.length} itens
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 mt-1.5 leading-relaxed">
                      {kit.description}
                    </p>
                  </button>
                );
              })}
            </div>

            <div className="pt-2 text-xs text-slate-500 space-y-1">
              <p className="font-semibold text-slate-700 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-teal-700" />
                Validações Sanitárias &amp; Regras Ativas
              </p>
              <p>· E01: Bloqueia baixa quando o saldo liberado é insuficiente</p>
              <p>· E02: Impede uso de qualquer lote vencido</p>
              <p>· E04: Ignora lotes bloqueados, em quarentena ou pendentes de conferência</p>
            </div>
          </section>

          {/* Step 2 & 3: FEFO Conference & 1-Click Confirm */}
          <section className="lg:col-span-7 bg-white border border-slate-200/90 rounded-2xl p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  2º e 3º Cliques: Conferência FEFO &amp; Baixa
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {selectedKit ? `${selectedKit.name} · ${selectedKit.category}` : 'Nenhum kit'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowE03((prev) => !prev)}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100/80 hover:bg-slate-200/80 rounded-xl flex items-center gap-1.5 whitespace-nowrap self-start sm:self-auto min-h-[40px]"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>{showE03 ? 'Fechar Exceção E03' : 'Substituição / Extra (E03)'}</span>
              </button>
            </div>

            <div>
              <label
                htmlFor="proc-reference"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Referência do Procedimento / Atendimento (sem dados pessoais · LGPD)
              </label>
              <input
                id="proc-reference"
                type="text"
                value={procedureReference}
                onChange={(e) => setProcedureReference(e.target.value)}
                placeholder="Ex: Procedimento Estético Facial · Turno Manhã"
                className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:border-teal-700"
              />
            </div>

            {/* FEFO Allocation Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-100 text-[11px] font-semibold text-slate-500">
                    <th className="py-2.5 pr-4">Insumo</th>
                    <th className="py-2.5 px-3">Lote Prioritário (FEFO)</th>
                    <th className="py-2.5 px-3">Validade</th>
                    <th className="py-2.5 px-3 text-right">Disp.</th>
                    <th className="py-2.5 pl-3 text-right">Previsto</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {fefoPlan.map((line, idx) => {
                    const primaryAlloc = line.fefo.allocations[0];
                    const riskInfo = primaryAlloc
                      ? classifyExpiryRisk(primaryAlloc.lot.expiryDate, nowIso, data.config)
                      : null;

                    return (
                      <tr key={`${line.originalSupplyId}-${idx}`}>
                        <td className="py-3.5 pr-4">
                          <p className="font-semibold text-slate-900">
                            {line.supply?.name || line.originalSupplyId}
                          </p>
                          {(line.isSubstituted || line.isExtra) && (
                            <p
                              className={`text-[11px] font-medium mt-0.5 ${
                                line.subCheck.authorized ? 'text-teal-700' : 'text-red-700'
                              }`}
                            >
                              {line.isSubstituted
                                ? line.subCheck.authorized
                                  ? `Substituiu ${line.originalSupplyName} (E03)`
                                  : `Incompatível com ${line.originalSupplyName}`
                                : 'Item extra adicionado (E03)'}
                            </p>
                          )}
                        </td>
                        <td className="py-3.5 px-3 font-mono text-xs text-slate-700">
                          {line.fefo.errorCode === 'OK' ? (
                            line.fefo.allocations
                              .map((a) => `${a.lot.lotNumber} (${a.takeQuantity})`)
                              .join(' + ')
                          ) : (
                            <span className="text-red-700 font-semibold">{line.fefo.errorCode}</span>
                          )}
                        </td>
                        <td className="py-3.5 px-3 text-xs font-semibold">
                          {riskInfo ? (
                            <span
                              className={
                                riskInfo.level === 'critico'
                                  ? 'text-red-700'
                                  : riskInfo.level === 'atencao'
                                    ? 'text-amber-700'
                                    : 'text-emerald-700'
                              }
                            >
                              {riskInfo.label}
                            </span>
                          ) : (
                            <span className="text-red-700">Bloqueado</span>
                          )}
                        </td>
                        <td className="py-3.5 px-3 text-right font-mono tabular-nums text-xs text-slate-600">
                          {line.fefo.totalValidAvailable}
                        </td>
                        <td className="py-3.5 pl-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {line.targetQty} {line.supply?.unit}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Dynamic E03 Panel */}
            {showE03 && selectedKit && (
              <div className="p-4 rounded-xl bg-slate-50/90 border border-slate-200/80 space-y-4">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-bold text-slate-900">
                    Substituição Autorizada &amp; Adicionais (E03)
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      setExtraItems((prev) => [
                        ...prev,
                        { supplyId: data.supplies[0]?.id || '', quantity: 1 },
                      ])
                    }
                    className="text-xs font-semibold text-teal-700 hover:text-teal-800 flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Adicionar item extra</span>
                  </button>
                </div>

                <div className="space-y-2">
                  <p className="text-xs font-medium text-slate-600">
                    Substituir item por equivalente autorizado:
                  </p>
                  {selectedKit.items.map((item) => {
                    const orig = data.supplies.find((s) => s.id === item.supplyId);
                    const currentSub = overrides[item.supplyId];
                    return (
                      <div key={item.supplyId} className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <span className="text-xs text-slate-700 self-center truncate">
                          {orig?.name} (Padrão: {item.quantity})
                        </span>
                        <select
                          aria-label={`Substituir ${orig?.name}`}
                          value={currentSub?.replacementSupplyId || item.supplyId}
                          onChange={(e) => {
                            const val = e.target.value;
                            setOverrides((prev) => {
                              const next = { ...prev };
                              if (val === item.supplyId) {
                                delete next[item.supplyId];
                              } else {
                                next[item.supplyId] = {
                                  replacementSupplyId: val,
                                  quantity: item.quantity,
                                };
                              }
                              return next;
                            });
                          }}
                          className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-800"
                        >
                          {data.supplies.map((s) => {
                            const check = orig
                              ? validateE03Substitution(orig, s, item)
                              : { authorized: true };
                            return (
                              <option key={s.id} value={s.id}>
                                {s.id === item.supplyId
                                  ? `Manter: ${s.name}`
                                  : check.authorized
                                    ? `Substituir por: ${s.name} (Autorizado)`
                                    : `${s.name} (Categoria diferente — Bloq.)`}
                              </option>
                            );
                          })}
                        </select>
                      </div>
                    );
                  })}
                </div>

                {extraItems.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-medium text-slate-600">Itens adicionais:</p>
                    {extraItems.map((ext, i) => (
                      <div key={i} className="flex items-center gap-2">
                        <select
                          value={ext.supplyId}
                          onChange={(e) =>
                            setExtraItems((prev) =>
                              prev.map((row, idx) =>
                                idx === i ? { ...row, supplyId: e.target.value } : row,
                              ),
                            )
                          }
                          className="flex-1 px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
                        >
                          {data.supplies.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
                            </option>
                          ))}
                        </select>
                        <input
                          type="number"
                          min={1}
                          value={ext.quantity}
                          onChange={(e) =>
                            setExtraItems((prev) =>
                              prev.map((row, idx) =>
                                idx === i
                                  ? { ...row, quantity: Math.max(1, Number(e.target.value)) }
                                  : row,
                              ),
                            )
                          }
                          className="w-20 px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg font-mono"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setExtraItems((prev) => prev.filter((_, idx) => idx !== i))
                          }
                          className="text-xs text-red-700 font-semibold px-2 py-1"
                        >
                          Remover
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div>
                  <label
                    htmlFor="e03-justification"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Justificativa Obrigatória (não altera o kit padrão)
                  </label>
                  <input
                    id="e03-justification"
                    type="text"
                    value={e03Justification}
                    onChange={(e) => setE03Justification(e.target.value)}
                    placeholder="Ex: Luva M indisponível — substituição autorizada por Luva P"
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
                  />
                </div>
              </div>
            )}

            {blockingError && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-medium text-red-800"
              >
                {blockingError}
              </div>
            )}

            {/* Primary Touch Action Row */}
            <div className="pt-2 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => {
                  setReturnLotId(data.lots[0]?.id || '');
                  setShowReturnModal(true);
                }}
                disabled={data.lots.length === 0}
                className="px-4 py-3 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 rounded-xl flex items-center justify-center gap-2 min-h-[48px] whitespace-nowrap"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Devolver Sobra (RN24)</span>
              </button>

              <button
                type="button"
                disabled={submitting || Boolean(blockingError) || !selectedKit}
                onClick={handleConfirmDispense}
                className="flex-1 sm:flex-none px-6 py-3 text-sm font-bold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-xl flex items-center justify-center gap-2 min-h-[48px] whitespace-nowrap transition-colors"
              >
                {isOffline ? (
                  <CloudOff className="w-4 h-4" />
                ) : (
                  <PackageCheck className="w-4 h-4" />
                )}
                <span>
                  {submitting
                    ? 'Registrando baixa...'
                    : isOffline
                      ? 'Enfileirar Baixa (Offline)'
                      : 'Confirmar Baixa (1 Clique)'}
                </span>
              </button>
            </div>
          </section>
        </div>
      )}

      {/* Recent Kit Movements */}
      <section className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100">
          <h2 className="text-base font-semibold text-slate-900">
            Últimas Movimentações Registradas
          </h2>
        </div>
        <div className="divide-y divide-slate-100">
          {data.movements.slice(0, 6).map((mov) => (
            <div
              key={mov.id}
              className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
            >
              <div>
                <p className="font-semibold text-slate-900">
                  {mov.kitName || mov.type.replace(/_/g, ' ').toUpperCase()}
                  {mov.procedureReference ? ` · ${mov.procedureReference}` : ''}
                </p>
                <p className="text-slate-500 mt-0.5">
                  {mov.items
                    .map(
                      (i) =>
                        `${i.supplyName} (${i.lotNumber} · ${i.quantity}${
                          typeof i.previousBalance === 'number'
                            ? ` · saldo ${i.previousBalance}→${i.newBalance}`
                            : ''
                        })`,
                    )
                    .join(' | ')}
                </p>
                {mov.justification && (
                  <p className="text-teal-700 mt-0.5 font-medium">Obs: {mov.justification}</p>
                )}
              </div>
              <div className="text-slate-500 font-mono tabular-nums shrink-0 sm:text-right">
                <p>{new Date(mov.timestamp).toLocaleString('pt-BR')}</p>
                <p className="text-slate-700 font-sans font-medium">{mov.userName}</p>
              </div>
            </div>
          ))}
          {data.movements.length === 0 && (
            <div className="py-8 text-center text-xs text-slate-500">
              Nenhuma movimentação registrada ainda.
            </div>
          )}
        </div>
      </section>

      {/* RN24 Return / Evaluation Modal (§1.3: Never auto-reintegrates!) */}
      {showReturnModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="rn24-title"
          className="fixed inset-0 z-50 bg-slate-900/30 backdrop-blur-[1px] flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 id="rn24-title" className="text-base font-bold text-slate-900">
                Registrar Devolução de Sobra (RN24)
              </h3>
              <button
                type="button"
                onClick={() => setShowReturnModal(false)}
                className="text-xs font-semibold text-slate-500 hover:text-slate-800"
              >
                Fechar
              </button>
            </div>

            <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200/80 rounded-xl p-3">
              Regra §1.3 / RN24: Materiais devolvidos nunca retornam automaticamente ao estoque
              disponível. Eles entram para avaliação sanitária antes de qualquer reintegração.
            </p>

            <form onSubmit={handleReturnSubmit} className="space-y-3.5">
              <div>
                <label htmlFor="rn24-lot" className="block text-xs font-semibold text-slate-700 mb-1">
                  Insumo e Lote de Origem
                </label>
                <select
                  id="rn24-lot"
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
                  <label htmlFor="rn24-qty" className="block text-xs font-semibold text-slate-700 mb-1">
                    Quantidade Devolvida
                  </label>
                  <input
                    id="rn24-qty"
                    type="number"
                    min={1}
                    value={returnQty}
                    onChange={(e) => setReturnQty(Math.max(1, Number(e.target.value)))}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl font-mono"
                  />
                </div>
                <div>
                  <label
                    htmlFor="rn24-origin"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Origem
                  </label>
                  <input
                    id="rn24-origin"
                    type="text"
                    value={returnOriginLabel}
                    onChange={(e) => setReturnOriginLabel(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="rn24-state"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Triagem Inicial (Estado de Retenção)
                </label>
                <select
                  id="rn24-state"
                  value={returnInitialStatus}
                  onChange={(e) =>
                    setReturnInitialStatus(
                      e.target.value as 'pendente_avaliacao' | 'em_quarentena' | 'bloqueado',
                    )
                  }
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl"
                >
                  <option value="pendente_avaliacao">
                    Pendente de avaliação (embalagem aparentemente íntegra)
                  </option>
                  <option value="em_quarentena">
                    Em quarentena (dúvida de integridade / temperatura)
                  </option>
                  <option value="bloqueado">Bloqueado (avaria visível ou suspeita sanitária)</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="rn24-cond"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Avaliação Visual / Condições do Material
                </label>
                <input
                  id="rn24-cond"
                  type="text"
                  value={returnConditionAssessment}
                  onChange={(e) => setReturnConditionAssessment(e.target.value)}
                  placeholder="Ex: Lacre preservado, caixa externa levemente dobrada"
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl"
                />
              </div>

              <div>
                <label
                  htmlFor="rn24-reason"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Motivo da Devolução (obrigatório, mín. 5 caracteres)
                </label>
                <input
                  id="rn24-reason"
                  type="text"
                  required
                  minLength={5}
                  value={returnReason}
                  onChange={(e) => setReturnReason(e.target.value)}
                  placeholder="Ex: Sobra de procedimento cancelado antes da abertura"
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
                  disabled={submitting}
                  className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-xl"
                >
                  Registrar em Avaliação
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
