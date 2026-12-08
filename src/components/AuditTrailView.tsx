import React, { useMemo, useState } from 'react';
import { BookOpen, History, Lock, Search } from 'lucide-react';
import { BUSINESS_RULES_CATALOG, FUNCTIONAL_REQUIREMENTS_CATALOG } from '../shared/governanceCatalog';
import type { ClinicBootstrapPayload, MovementType } from '../shared/types';

interface AuditTrailViewProps {
  data: ClinicBootstrapPayload;
}

const MOVEMENT_TYPE_LABELS: Record<MovementType, string> = {
  entrada: 'Entrada de Estoque',
  baixa_kit: 'Baixa por Kit',
  baixa_avulsa: 'Baixa Avulsa',
  devolucao_estoque: 'Devolução Reintegrada',
  quarentena_entrada: 'Registro de Devolução / Quarentena',
  quarentena_liberacao: 'Liberação de Quarentena',
  descarte_perda: 'Descarte / Perda',
  ajuste_inventario: 'Ajuste de Inventário',
};

export const AuditTrailView: React.FC<AuditTrailViewProps> = ({ data }) => {
  const [subTab, setSubTab] = useState<'movements' | 'audit' | 'rules'>('movements');
  const [query, setQuery] = useState('');

  // Movement filters
  const [supplyFilter, setSupplyFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState<'all' | MovementType>('all');
  const [userFilter, setUserFilter] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const uniqueUsers = useMemo(
    () =>
      Array.from(
        new Set([
          ...data.movements.map((m) => m.userName),
          ...data.auditLogs.map((a) => a.userName),
        ]),
      ).sort(),
    [data.movements, data.auditLogs],
  );

  const filteredMovements = useMemo(() => {
    const q = query.trim().toLowerCase();
    return data.movements.filter((m) => {
      if (typeFilter !== 'all' && m.type !== typeFilter) return false;
      if (userFilter !== 'all' && m.userName !== userFilter) return false;
      if (
        supplyFilter !== 'all' &&
        !m.items.some((item) => item.supplyId === supplyFilter)
      ) {
        return false;
      }
      const day = m.timestamp.slice(0, 10);
      if (dateFrom && day < dateFrom) return false;
      if (dateTo && day > dateTo) return false;
      if (!q) return true;
      return (
        m.userName.toLowerCase().includes(q) ||
        (m.kitName && m.kitName.toLowerCase().includes(q)) ||
        (m.procedureReference && m.procedureReference.toLowerCase().includes(q)) ||
        (m.justification && m.justification.toLowerCase().includes(q)) ||
        m.items.some(
          (it) =>
            it.supplyName.toLowerCase().includes(q) || it.lotNumber.toLowerCase().includes(q),
        )
      );
    });
  }, [data.movements, query, typeFilter, userFilter, supplyFilter, dateFrom, dateTo]);

  const filteredLogs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return data.auditLogs.filter((l) => {
      if (userFilter !== 'all' && l.userName !== userFilter) return false;
      const day = l.timestamp.slice(0, 10);
      if (dateFrom && day < dateFrom) return false;
      if (dateTo && day > dateTo) return false;
      if (!q) return true;
      return (
        l.userName.toLowerCase().includes(q) ||
        l.action.toLowerCase().includes(q) ||
        l.summary.toLowerCase().includes(q)
      );
    });
  }, [data.auditLogs, query, userFilter, dateFrom, dateTo]);

  const filteredRfs = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return FUNCTIONAL_REQUIREMENTS_CATALOG;
    return FUNCTIONAL_REQUIREMENTS_CATALOG.filter(
      (r) =>
        r.code.toLowerCase().includes(q) ||
        r.title.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q),
    );
  }, [query]);

  const filteredRns = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return BUSINESS_RULES_CATALOG;
    return BUSINESS_RULES_CATALOG.filter(
      (r) =>
        r.code.toLowerCase().includes(q) ||
        r.title.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q),
    );
  }, [query]);

  return (
    <div className="space-y-8">
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Auditoria, Histórico de Movimentações &amp; Regras
            </h1>
            <p className="text-sm text-slate-500 mt-1">
              Rastreabilidade completa com saldo antes/depois, filtros por lote/usuário/período e
              catálogo RF/RN
            </p>
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar lote, insumo, ação ou regra..."
              aria-label="Filtrar histórico e auditoria"
              className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-200 rounded-xl min-h-[38px] focus:outline-none focus:border-teal-600"
            />
          </div>
        </div>

        <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl">
          <button
            type="button"
            onClick={() => setSubTab('movements')}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg flex items-center gap-1.5 transition-colors ${
              subTab === 'movements'
                ? 'bg-white text-slate-900'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span className="tabular-nums">Movimentações ({data.movements.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('audit')}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg flex items-center gap-1.5 transition-colors ${
              subTab === 'audit'
                ? 'bg-white text-slate-900'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Lock className="w-3.5 h-3.5" />
            <span className="tabular-nums">Trilha de Auditoria ({data.auditLogs.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('rules')}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg flex items-center gap-1.5 transition-colors ${
              subTab === 'rules'
                ? 'bg-white text-slate-900'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>Requisitos &amp; Regras (RF / RN)</span>
          </button>
        </div>
      </div>

      {/* Filters bar for movements / audit */}
      {subTab !== 'rules' && (
        <div className="bg-white border border-slate-200/90 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
          {subTab === 'movements' && (
            <>
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">Insumo</label>
                <select
                  aria-label="Filtrar por insumo"
                  value={supplyFilter}
                  onChange={(e) => setSupplyFilter(e.target.value)}
                  className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-lg"
                >
                  <option value="all">Todos os insumos</option>
                  {data.supplies.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                  Tipo de Operação
                </label>
                <select
                  aria-label="Filtrar por tipo de operação"
                  value={typeFilter}
                  onChange={(e) => setTypeFilter(e.target.value as 'all' | MovementType)}
                  className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-lg"
                >
                  <option value="all">Todas as operações</option>
                  {Object.entries(MOVEMENT_TYPE_LABELS).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Usuário</label>
            <select
              aria-label="Filtrar por usuário"
              value={userFilter}
              onChange={(e) => setUserFilter(e.target.value)}
              className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-lg"
            >
              <option value="all">Todos os usuários</option>
              {uniqueUsers.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Data Início</label>
            <input
              type="date"
              aria-label="Data inicial"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-lg font-mono"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Data Fim</label>
            <input
              type="date"
              aria-label="Data final"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-lg font-mono"
            />
          </div>
        </div>
      )}

      {/* TAB 1: MOVEMENTS HISTORY */}
      {subTab === 'movements' && (
        <section className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 bg-slate-50/50 flex items-center justify-between text-xs font-semibold text-slate-600">
            <span className="tabular-nums">
              Movimentações de estoque registradas · {filteredMovements.length} registro(s)
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-100 text-[11px] text-slate-500 font-semibold">
                  <th className="py-3 px-6">Data / Hora</th>
                  <th className="py-3 px-4">Operação &amp; Origem</th>
                  <th className="py-3 px-4">Responsável / Aprovação</th>
                  <th className="py-3 px-4">Itens, Lotes &amp; Saldo (Antes → Depois)</th>
                  <th className="py-3 px-6">Motivo / Justificativa</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredMovements.map((mov) => (
                  <tr key={mov.id} className="hover:bg-slate-50/60 transition-colors align-top">
                    <td className="py-3.5 px-6 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {new Date(mov.timestamp).toLocaleString('pt-BR')}
                    </td>
                    <td className="py-3.5 px-4">
                      <p className="font-semibold text-slate-900">
                        {MOVEMENT_TYPE_LABELS[mov.type] || mov.type}
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {mov.origin || mov.kitName || 'Operação Direta'}
                        {mov.procedureReference ? ` · Ref.: ${mov.procedureReference}` : ''}
                      </p>
                      {mov.status && (
                        <p className="text-[11px] font-mono text-teal-700 mt-0.5">
                          Status: {mov.status}
                        </p>
                      )}
                    </td>
                    <td className="py-3.5 px-4">
                      <p className="font-semibold text-slate-900">{mov.userName}</p>
                      <p className="text-[11px] text-slate-500">
                        {mov.approvedBy ? `Aprov.: ${mov.approvedBy}` : mov.userRole}
                      </p>
                    </td>
                    <td className="py-3.5 px-4 space-y-1">
                      {mov.items.map((it, idx) => (
                        <div key={`${mov.id}-${idx}`} className="text-slate-700">
                          <span className="font-semibold text-slate-900">{it.supplyName}</span> ·{' '}
                          <span className="font-mono text-slate-500">{it.lotNumber}</span> ·{' '}
                          <span className="font-mono font-semibold text-teal-800">
                            {it.quantity} un.
                          </span>
                          {it.previousBalance !== undefined && it.newBalance !== undefined && (
                            <span className="text-[11px] font-mono text-slate-500 ml-1">
                              ({it.previousBalance} → {it.newBalance})
                            </span>
                          )}
                        </div>
                      ))}
                    </td>
                    <td className="py-3.5 px-6 text-slate-600 max-w-xs">
                      {mov.justification || mov.lossReason || '—'}
                    </td>
                  </tr>
                ))}
                {filteredMovements.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-slate-500">
                      Nenhuma movimentação encontrada para os filtros informados.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB 2: AUDIT LOGS */}
      {subTab === 'audit' && (
        <section className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 bg-slate-50/50 flex items-center gap-2 text-xs font-semibold text-slate-600">
            <Lock className="w-3.5 h-3.5 text-teal-700" />
            <span className="tabular-nums">
              Registros somente leitura · {filteredLogs.length} evento(s)
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-100 text-[11px] text-slate-500 font-semibold">
                  <th className="py-3 px-6">Data / Hora</th>
                  <th className="py-3 px-4">Usuário / Perfil</th>
                  <th className="py-3 px-4">Evento</th>
                  <th className="py-3 px-4">Descrição</th>
                  <th className="py-3 px-6 text-right">Antes / Depois</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/60 transition-colors">
                    <td className="py-3.5 px-6 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {new Date(log.timestamp).toLocaleString('pt-BR')}
                    </td>
                    <td className="py-3.5 px-4">
                      <p className="font-semibold text-slate-900">{log.userName}</p>
                      <p className="text-[11px] text-slate-500">{log.userRole}</p>
                    </td>
                    <td className="py-3.5 px-4 font-mono text-[11px] font-semibold text-teal-800">
                      {log.action}
                    </td>
                    <td className="py-3.5 px-4 text-slate-700 max-w-md">{log.summary}</td>
                    <td className="py-3.5 px-6 text-right font-mono tabular-nums text-[11px] text-slate-500 whitespace-nowrap">
                      {log.beforeValue || log.afterValue
                        ? `${log.beforeValue ?? '—'} → ${log.afterValue ?? '—'}`
                        : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB 3: FORMALIZED RF & RN CATALOG */}
      {subTab === 'rules' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          <section className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100">
              <h2 className="text-base font-semibold text-slate-900">
                Requisitos Funcionais (RF01–RF14)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Escopo implementado e auditado na plataforma
              </p>
            </div>
            <div className="divide-y divide-slate-100">
              {filteredRfs.map((rf) => (
                <div key={rf.code} className="p-4 sm:px-6 space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-mono font-bold text-teal-800">
                      {rf.code} · {rf.category}
                    </span>
                    <span className="text-emerald-700 font-semibold">Implementado</span>
                  </div>
                  <p className="text-sm font-semibold text-slate-900">{rf.title}</p>
                  <p className="text-xs text-slate-600 leading-relaxed">{rf.description}</p>
                  <p className="text-[11px] font-mono text-slate-400">
                    Regras vinculadas: {rf.relatedRules.join(', ')}
                  </p>
                </div>
              ))}
            </div>
          </section>

          <section className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100">
              <h2 className="text-base font-semibold text-slate-900">
                Regras de Negócio Formalizadas (RN01–RN16)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Critérios objetivos de validação, bloqueio e governança sem conflitos
              </p>
            </div>
            <div className="divide-y divide-slate-100">
              {filteredRns.map((rn) => (
                <div key={rn.code} className="p-4 sm:px-6 space-y-1">
                  <p className="text-xs font-mono font-bold text-slate-900">
                    {rn.code} · {rn.title}
                  </p>
                  <p className="text-xs text-slate-600 leading-relaxed">{rn.description}</p>
                  <p className="text-[11px] text-slate-500">
                    <span className="font-semibold text-slate-700">Condição:</span> {rn.condition}
                  </p>
                  <p className="text-[11px] text-teal-800">
                    <span className="font-semibold">Comportamento:</span> {rn.expectedBehavior}
                  </p>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
