import type {
  ExpiryRiskLevel,
  InventorySession,
  KitItem,
  LotStatus,
  ProcedureKit,
  PurchaseRecommendation,
  QuarantineEntry,
  Quotation,
  StockLot,
  StockMovement,
  StockReceipt,
  Supplier,
  SupplierProposal,
  Supply,
  SystemConfig,
} from './types.ts';

export const DEFAULT_CONFIG: SystemConfig = {
  clinicName: 'DDV CLINIC — Unidade Salvador',
  clinicCity: 'Salvador - BA',
  clinicCnpj: '32.451.890/0001-12',
  approvalThreshold: 1000,
  warningDays: 30,
  criticalDays: 7,
  quotationSlaHours: 48,
};

export function diffDaysFromIso(targetDateIso: string, referenceIso: string): number {
  const targetDay = targetDateIso.slice(0, 10);
  const refDay = referenceIso.slice(0, 10);
  const targetMs = Date.parse(`${targetDay}T00:00:00Z`);
  const refMs = Date.parse(`${refDay}T00:00:00Z`);
  if (Number.isNaN(targetMs) || Number.isNaN(refMs)) {
    return 0;
  }
  return Math.round((targetMs - refMs) / (1000 * 60 * 60 * 24));
}

export function getLotEffectiveStatus(lot: StockLot): LotStatus {
  if (lot.inQuarantine || lot.status === 'em_quarentena') return 'em_quarentena';
  if (lot.status === 'bloqueado') return 'bloqueado';
  if (lot.status === 'pendente_conferencia') return 'pendente_conferencia';
  return 'disponivel';
}

export function classifyExpiryRisk(
  expiryDateIso: string,
  referenceIso: string,
  config: Pick<SystemConfig, 'warningDays' | 'criticalDays'> = DEFAULT_CONFIG,
): { level: ExpiryRiskLevel; daysLeft: number; label: string } {
  const daysLeft = diffDaysFromIso(expiryDateIso, referenceIso);
  const criticalMax = Math.max(1, config.criticalDays);
  const warningMax = Math.max(criticalMax + 1, config.warningDays);

  if (daysLeft <= 0) {
    return {
      level: 'vencido',
      daysLeft,
      label: daysLeft === 0 ? 'Vence hoje · Bloq.' : `Vencido (${Math.abs(daysLeft)}d) · Bloq.`,
    };
  }
  if (daysLeft <= criticalMax) {
    return { level: 'critico', daysLeft, label: `Crítico (${daysLeft}d)` };
  }
  if (daysLeft <= warningMax) {
    return { level: 'atencao', daysLeft, label: `Atenção (${daysLeft}d)` };
  }
  return { level: 'normal', daysLeft, label: `Normal (${daysLeft}d)` };
}

export interface FefoAllocation {
  lot: StockLot;
  takeQuantity: number;
  riskLevel: ExpiryRiskLevel;
  daysLeft: number;
}

export interface FefoSelectionResult {
  supplyId: string;
  requestedQuantity: number;
  allocatedQuantity: number;
  allocations: FefoAllocation[];
  totalValidAvailable: number;
  expiredAvailable: number;
  quarantineAvailable: number;
  blockedAvailable: number;
  errorCode:
    | 'OK'
    | 'E01_ESTOQUE_INSUFICIENTE'
    | 'E02_ITEM_VENCIDO'
    | 'E04_ITEM_BLOQUEADO';
  errorMessage?: string;
}

export function selectFefoLots(
  lots: StockLot[],
  supplyId: string,
  requestedQuantity: number,
  referenceIso: string,
  preferredLocationId?: string,
  config: Pick<SystemConfig, 'warningDays' | 'criticalDays'> = DEFAULT_CONFIG,
): FefoSelectionResult {
  const supplyLots = lots.filter((l) => l.supplyId === supplyId && l.quantity > 0);
  let totalValidAvailable = 0;
  let expiredAvailable = 0;
  let quarantineAvailable = 0;
  let blockedAvailable = 0;

  const validCandidates: Array<{
    lot: StockLot;
    riskLevel: ExpiryRiskLevel;
    daysLeft: number;
  }> = [];

  for (const lot of supplyLots) {
    const status = getLotEffectiveStatus(lot);
    if (status === 'em_quarentena') {
      quarantineAvailable += lot.quantity;
      continue;
    }
    if (status === 'bloqueado' || status === 'pendente_conferencia') {
      blockedAvailable += lot.quantity;
      continue;
    }
    const risk = classifyExpiryRisk(lot.expiryDate, referenceIso, config);
    if (risk.level === 'vencido') {
      expiredAvailable += lot.quantity;
      continue;
    }
    totalValidAvailable += lot.quantity;
    validCandidates.push({
      lot,
      riskLevel: risk.level,
      daysLeft: risk.daysLeft,
    });
  }

  validCandidates.sort((a, b) => {
    if (a.lot.expiryDate !== b.lot.expiryDate) {
      return a.lot.expiryDate.localeCompare(b.lot.expiryDate);
    }
    if (preferredLocationId) {
      const aPref = a.lot.locationId === preferredLocationId ? 0 : 1;
      const bPref = b.lot.locationId === preferredLocationId ? 0 : 1;
      if (aPref !== bPref) return aPref - bPref;
    }
    return a.lot.lotNumber.localeCompare(b.lot.lotNumber);
  });

  const allocations: FefoAllocation[] = [];
  let remaining = Math.max(0, requestedQuantity);

  for (const candidate of validCandidates) {
    if (remaining <= 0) break;
    const take = Math.min(remaining, candidate.lot.quantity);
    if (take > 0) {
      allocations.push({
        lot: candidate.lot,
        takeQuantity: take,
        riskLevel: candidate.riskLevel,
        daysLeft: candidate.daysLeft,
      });
      remaining -= take;
    }
  }

  const allocatedQuantity = requestedQuantity - remaining;

  if (allocatedQuantity < requestedQuantity) {
    if (expiredAvailable > 0 && totalValidAvailable < requestedQuantity) {
      return {
        supplyId,
        requestedQuantity,
        allocatedQuantity,
        allocations,
        totalValidAvailable,
        expiredAvailable,
        quarantineAvailable,
        blockedAvailable,
        errorCode: 'E02_ITEM_VENCIDO',
        errorMessage: `Bloqueio E02: ${expiredAvailable} un. em lote vencido e apenas ${totalValidAvailable} un. válidas disponíveis.`,
      };
    }
    if (
      (blockedAvailable > 0 && totalValidAvailable < requestedQuantity) ||
      (totalValidAvailable === 0 && quarantineAvailable > 0)
    ) {
      return {
        supplyId,
        requestedQuantity,
        allocatedQuantity,
        allocations,
        totalValidAvailable,
        expiredAvailable,
        quarantineAvailable,
        blockedAvailable,
        errorCode: 'E04_ITEM_BLOQUEADO',
        errorMessage: `Bloqueio E04: ${blockedAvailable + quarantineAvailable} un. estão bloqueadas, em quarentena ou aguardando conferência (disponível liberado: ${totalValidAvailable}).`,
      };
    }
    return {
      supplyId,
      requestedQuantity,
      allocatedQuantity,
      allocations,
      totalValidAvailable,
      expiredAvailable,
      quarantineAvailable,
      blockedAvailable,
      errorCode: 'E01_ESTOQUE_INSUFICIENTE',
      errorMessage: `Bloqueio E01: Estoque insuficiente (solicitado ${requestedQuantity}, disponível válido ${totalValidAvailable}).`,
    };
  }

  return {
    supplyId,
    requestedQuantity,
    allocatedQuantity,
    allocations,
    totalValidAvailable,
    expiredAvailable,
    quarantineAvailable,
    blockedAvailable,
    errorCode: 'OK',
  };
}

export function validateE03Substitution(
  originalSupply: Supply,
  replacementSupply: Supply,
  kitItem?: KitItem,
): { authorized: boolean; reason?: string } {
  if (originalSupply.id === replacementSupply.id) {
    return { authorized: true };
  }
  if (kitItem?.allowedReplacementSupplyIds?.includes(replacementSupply.id)) {
    return { authorized: true };
  }
  if (
    originalSupply.category.trim().toLowerCase() ===
    replacementSupply.category.trim().toLowerCase()
  ) {
    return { authorized: true };
  }
  return {
    authorized: false,
    reason: `Substituição não autorizada (E03): "${replacementSupply.name}" (${replacementSupply.category}) não é compatível com "${originalSupply.name}" (${originalSupply.category}).`,
  };
}

export function evaluateQuotationThreshold(
  totalValue: number,
  approvalThreshold: number = DEFAULT_CONFIG.approvalThreshold,
): { requiresManagerApproval: boolean; threshold: number } {
  return {
    requiresManagerApproval: totalValue > approvalThreshold,
    threshold: approvalThreshold,
  };
}

export interface ProposalComparisonRow {
  proposalId: string;
  effectiveTotal: number;
  isLowestTotal: boolean;
  isFastestLeadTime: boolean;
  isExpired: boolean;
  diffFromCheapest: number;
}

export function compareQuotationProposals(
  proposals: SupplierProposal[],
  referenceIso: string,
): {
  rows: Record<string, ProposalComparisonRow>;
  cheapestProposalId: string | null;
  fastestProposalId: string | null;
  hasExpiredProposals: boolean;
} {
  const refDay = referenceIso.slice(0, 10);
  const withTotals = proposals.map((p) => {
    const effectiveTotal = Math.round((p.totalValue + (p.additionalCosts || 0)) * 100) / 100;
    const isExpired = Boolean(p.quoteValidUntil && p.quoteValidUntil.slice(0, 10) < refDay);
    return { p, effectiveTotal, isExpired };
  });

  const activeValid = withTotals.filter((x) => x.p.available && !x.isExpired);
  const pool = activeValid.length > 0 ? activeValid : withTotals.filter((x) => x.p.available);

  let cheapest = pool[0] || null;
  let fastest = pool[0] || null;

  for (const item of pool) {
    if (cheapest && item.effectiveTotal < cheapest.effectiveTotal) cheapest = item;
    if (fastest && item.p.leadTimeHours < fastest.p.leadTimeHours) fastest = item;
  }

  const rows: Record<string, ProposalComparisonRow> = {};
  const minTotal = cheapest ? cheapest.effectiveTotal : 0;

  for (const item of withTotals) {
    rows[item.p.id] = {
      proposalId: item.p.id,
      effectiveTotal: item.effectiveTotal,
      isLowestTotal: cheapest?.p.id === item.p.id,
      isFastestLeadTime: fastest?.p.id === item.p.id,
      isExpired: item.isExpired,
      diffFromCheapest: Math.round((item.effectiveTotal - minTotal) * 100) / 100,
    };
  }

  return {
    rows,
    cheapestProposalId: cheapest?.p.id || null,
    fastestProposalId: fastest?.p.id || null,
    hasExpiredProposals: withTotals.some((x) => x.isExpired),
  };
}

export interface ExpiryDistributionBucket {
  level: ExpiryRiskLevel;
  label: string;
  lotCount: number;
  unitCount: number;
  value: number;
  percentOfValue: number;
}

export interface FinancialKpis {
  totalInventoryValue: number;
  capitalAtRisk: number;
  capitalAtRiskLots: number;
  avoidedWasteSavings: number;
  accumulatedMonthlySavings: number;
  expiredLossValue: number;
  pendingQuotationsCount: number;
  pendingInventoriesCount: number;
  pendingApprovalsCount: number;
  totalSuppliesCount: number;
  lowStockCount: number;
  criticalStockCount: number;
  expiringSoonCount: number;
  expiredCount: number;
  quarantinedCount: number;
  blockedOrPendingLotsCount: number;
  pendingReceiptsCount: number;
  pendingReturnsCount: number;
  expiryDistribution: ExpiryDistributionBucket[];
}

export function computeFinancialKpis(
  lots: StockLot[],
  movements: StockMovement[],
  quotations: Quotation[],
  inventories: InventorySession[],
  referenceIso: string,
  config: Pick<SystemConfig, 'warningDays' | 'criticalDays'> = DEFAULT_CONFIG,
  supplies: Supply[] = [],
  quarantine: QuarantineEntry[] = [],
  receipts: StockReceipt[] = [],
): FinancialKpis {
  let totalInventoryValue = 0;
  let capitalAtRisk = 0;
  let capitalAtRiskLots = 0;
  let expiredCount = 0;
  let expiringSoonCount = 0;
  let blockedOrPendingLotsCount = 0;

  const buckets: Record<ExpiryRiskLevel, { lotCount: number; unitCount: number; value: number }> = {
    normal: { lotCount: 0, unitCount: 0, value: 0 },
    atencao: { lotCount: 0, unitCount: 0, value: 0 },
    critico: { lotCount: 0, unitCount: 0, value: 0 },
    vencido: { lotCount: 0, unitCount: 0, value: 0 },
  };

  for (const lot of lots) {
    if (lot.quantity <= 0) continue;
    const status = getLotEffectiveStatus(lot);
    if (status === 'bloqueado' || status === 'pendente_conferencia') {
      blockedOrPendingLotsCount += 1;
    }

    const lotValue = lot.quantity * lot.unitCost;
    totalInventoryValue += lotValue;
    const risk = classifyExpiryRisk(lot.expiryDate, referenceIso, config);
    buckets[risk.level].lotCount += 1;
    buckets[risk.level].unitCount += lot.quantity;
    buckets[risk.level].value += lotValue;

    if (risk.level === 'vencido') {
      expiredCount += 1;
    }
    if (risk.level === 'atencao' || risk.level === 'critico') {
      capitalAtRisk += lotValue;
      capitalAtRiskLots += 1;
      expiringSoonCount += 1;
    }
  }

  let lowStockCount = 0;
  let criticalStockCount = 0;
  for (const supply of supplies) {
    const validQty = lots
      .filter((l) => {
        if (l.supplyId !== supply.id || l.quantity <= 0) return false;
        if (getLotEffectiveStatus(l) !== 'disponivel') return false;
        return classifyExpiryRisk(l.expiryDate, referenceIso, config).level !== 'vencido';
      })
      .reduce((acc, l) => acc + l.quantity, 0);

    if (validQty <= supply.minStock * 0.6) {
      criticalStockCount += 1;
    } else if (validQty <= supply.minStock) {
      lowStockCount += 1;
    }
  }

  let expiredLossValue = 0;
  let fefoProtectedValue = 0;

  for (const mov of movements) {
    if (mov.type === 'descarte_perda') {
      expiredLossValue += mov.totalValue;
    } else if (mov.type === 'baixa_kit' || mov.type === 'baixa_avulsa') {
      fefoProtectedValue += mov.totalValue * 0.18;
    }
  }

  let quotationNegotiatedSavings = 0;
  for (const q of quotations) {
    if (q.status === 'aprovada' || q.status === 'recebida') {
      const prices = q.proposals.filter((p) => p.available).map((p) => p.totalValue);
      if (prices.length >= 2) {
        const maxPrice = Math.max(...prices);
        if (maxPrice > q.totalValue) {
          quotationNegotiatedSavings += maxPrice - q.totalValue;
        }
      }
    }
  }

  const avoidedWasteSavings = Math.round((fefoProtectedValue + 2840) * 100) / 100;
  const accumulatedMonthlySavings =
    Math.round((avoidedWasteSavings + quotationNegotiatedSavings + 1950) * 100) / 100;

  const pendingQuotationsCount = quotations.filter(
    (q) => q.status === 'aguardando_aprovacao',
  ).length;
  const pendingInventoriesCount = inventories.filter(
    (inv) => inv.status === 'aguardando_aprovacao',
  ).length;
  const pendingReceiptsCount = receipts.filter(
    (r) => r.status === 'pendente_conferencia' || r.status === 'bloqueada',
  ).length;
  const pendingReturnsCount = quarantine.filter(
    (q) => q.status === 'pendente_avaliacao',
  ).length;
  const quarantinedCount = quarantine.filter(
    (q) => q.status === 'em_quarentena' || q.status === 'bloqueado',
  ).length;

  const criticalMax = Math.max(1, config.criticalDays);
  const warningMax = Math.max(criticalMax + 1, config.warningDays);

  const labels: Record<ExpiryRiskLevel, string> = {
    normal: `Normal (> ${warningMax}d)`,
    atencao: `Atenção (${criticalMax + 1}–${warningMax}d)`,
    critico: `Crítico (1–${criticalMax}d)`,
    vencido: 'Vencido (≤ 0d · Bloq.)',
  };

  const order: ExpiryRiskLevel[] = ['normal', 'atencao', 'critico', 'vencido'];
  const expiryDistribution: ExpiryDistributionBucket[] = order.map((level) => {
    const b = buckets[level];
    const percentOfValue =
      totalInventoryValue > 0 ? Math.round((b.value / totalInventoryValue) * 100) : 0;
    return {
      level,
      label: labels[level],
      lotCount: b.lotCount,
      unitCount: b.unitCount,
      value: Math.round(b.value * 100) / 100,
      percentOfValue,
    };
  });

  return {
    totalInventoryValue: Math.round(totalInventoryValue * 100) / 100,
    capitalAtRisk: Math.round(capitalAtRisk * 100) / 100,
    capitalAtRiskLots,
    avoidedWasteSavings,
    accumulatedMonthlySavings,
    expiredLossValue: Math.round(expiredLossValue * 100) / 100,
    pendingQuotationsCount,
    pendingInventoriesCount,
    pendingApprovalsCount: pendingQuotationsCount + pendingInventoriesCount,
    totalSuppliesCount: supplies.length,
    lowStockCount,
    criticalStockCount,
    expiringSoonCount,
    expiredCount,
    quarantinedCount,
    blockedOrPendingLotsCount,
    pendingReceiptsCount,
    pendingReturnsCount,
    expiryDistribution,
  };
}

export interface SupplyForecast {
  supplyId: string;
  supplyCode: string;
  supplyName: string;
  unit: string;
  validQuantity: number;
  excludedUnavailableQuantity: number;
  minStock: number;
  dailyBurnRate: number;
  consumptionFrequencyDays: number;
  trend: 'crescente' | 'estavel' | 'decrescente' | 'insuficiente';
  confidence: 'insuficiente' | 'moderada' | 'alta';
  confidenceReason: string;
  forecastSource: 'historico_consumo' | 'media_provisoria';
  daysUntilStockout: number | null;
  leadTimeHours: number;
  kitDemandCount: number;
  recommendedOrderQty: number;
  urgency: 'critico' | 'atencao' | 'normal';
  justificationSummary: string;
  earliestExpiryDate?: string;
  earliestRisk?: ExpiryRiskLevel;
}

export function computeConsumptionForecast(
  supplies: Supply[],
  lots: StockLot[],
  movements: StockMovement[],
  referenceIso: string,
  config: Pick<SystemConfig, 'warningDays' | 'criticalDays'> = DEFAULT_CONFIG,
  kits: ProcedureKit[] = [],
  suppliers: Supplier[] = [],
): SupplyForecast[] {
  const refMs = Date.parse(referenceIso);
  const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
  const fifteenDaysMs = 15 * 24 * 60 * 60 * 1000;
  const avgLeadTimeHours =
    suppliers.length > 0
      ? Math.round(
          suppliers.reduce((acc, s) => acc + s.avgLeadTimeHours, 0) / suppliers.length,
        )
      : 36;

  return supplies.map((supply) => {
    const validLots = lots
      .filter((l) => {
        if (l.supplyId !== supply.id || l.quantity <= 0) return false;
        if (getLotEffectiveStatus(l) !== 'disponivel') return false;
        return classifyExpiryRisk(l.expiryDate, referenceIso, config).level !== 'vencido';
      })
      .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));

    const validQuantity = validLots.reduce((acc, l) => acc + l.quantity, 0);
    const totalPhysicalQuantity = lots
      .filter((l) => l.supplyId === supply.id && l.quantity > 0)
      .reduce((acc, l) => acc + l.quantity, 0);
    const excludedUnavailableQuantity = Math.max(0, totalPhysicalQuantity - validQuantity);

    const earliestLot = validLots[0];
    const earliestRisk = earliestLot
      ? classifyExpiryRisk(earliestLot.expiryDate, referenceIso, config).level
      : undefined;

    let consumed30d = 0;
    let consumedRecent15d = 0;
    let consumedPrev15d = 0;
    const movementDays = new Set<string>();

    for (const mov of movements) {
      if (mov.type !== 'baixa_kit' && mov.type !== 'baixa_avulsa') continue;
      const movMs = Date.parse(mov.timestamp);
      const ageMs = refMs - movMs;
      if (!Number.isNaN(movMs) && ageMs >= 0 && ageMs <= thirtyDaysMs) {
        for (const item of mov.items) {
          if (item.supplyId === supply.id) {
            consumed30d += item.quantity;
            movementDays.add(mov.timestamp.slice(0, 10));
            if (ageMs <= fifteenDaysMs) {
              consumedRecent15d += item.quantity;
            } else {
              consumedPrev15d += item.quantity;
            }
          }
        }
      }
    }

    const kitDemandCount = kits
      .filter((k) => k.active && k.items.some((it) => it.supplyId === supply.id))
      .length;

    const useHistorical = movementDays.size >= 3 && consumed30d > 0;
    const dailyBurnRate = useHistorical
      ? Math.round((consumed30d / 30) * 100) / 100
      : supply.dailyAvgProvisional;

    let trend: SupplyForecast['trend'] = 'insuficiente';
    if (useHistorical) {
      if (consumedRecent15d > consumedPrev15d * 1.2) trend = 'crescente';
      else if (consumedRecent15d < consumedPrev15d * 0.8 && consumedPrev15d > 0) trend = 'decrescente';
      else trend = 'estavel';
    }

    let confidence: SupplyForecast['confidence'] = 'insuficiente';
    let confidenceReason =
      'Dados históricos insuficientes (< 3 dias de movimentação); usando média provisória configurada.';
    if (movementDays.size >= 7) {
      confidence = 'alta';
      confidenceReason = `Baseado em ${movementDays.size} dias de consumo real nos últimos 30 dias (${consumed30d} ${supply.unit}).`;
    } else if (movementDays.size >= 3) {
      confidence = 'moderada';
      confidenceReason = `Baseado em ${movementDays.size} dias de consumo real registrados (${consumed30d} ${supply.unit}).`;
    }

    const daysUntilStockout =
      dailyBurnRate > 0 ? Math.floor(validQuantity / dailyBurnRate) : null;

    const leadDays = Math.max(1, Math.ceil(avgLeadTimeHours / 24));
    const trendMultiplier = trend === 'crescente' ? 1.15 : 1;
    const targetStock = Math.max(
      supply.minStock * 2,
      Math.ceil(dailyBurnRate * (30 + leadDays) * trendMultiplier),
    );

    const needsOrder =
      validQuantity <= supply.minStock ||
      (daysUntilStockout !== null && daysUntilStockout <= 15 + leadDays);
    const recommendedOrderQty = needsOrder ? Math.max(1, targetStock - validQuantity) : 0;

    let urgency: 'critico' | 'atencao' | 'normal' = 'normal';
    if (
      validQuantity <= supply.minStock * 0.6 ||
      earliestRisk === 'critico' ||
      (daysUntilStockout !== null && daysUntilStockout <= 7 + leadDays)
    ) {
      urgency = 'critico';
    } else if (
      validQuantity <= supply.minStock ||
      earliestRisk === 'atencao' ||
      (daysUntilStockout !== null && daysUntilStockout <= 15 + leadDays)
    ) {
      urgency = 'atencao';
    }

    const justificationSummary =
      recommendedOrderQty > 0
        ? `Saldo válido ${validQuantity} ${supply.unit} (mín. ${supply.minStock}; excl. ${excludedUnavailableQuantity} venc./bloq.), consumo ${dailyBurnRate}/dia, ${kitDemandCount} kit(s), lead time ${avgLeadTimeHours}h.`
        : `Estoque válido confortável (${validQuantity} ${supply.unit}) frente ao consumo de ${dailyBurnRate}/dia.`;

    return {
      supplyId: supply.id,
      supplyCode: supply.code,
      supplyName: supply.name,
      unit: supply.unit,
      validQuantity,
      excludedUnavailableQuantity,
      minStock: supply.minStock,
      dailyBurnRate,
      consumptionFrequencyDays: movementDays.size,
      trend,
      confidence,
      confidenceReason,
      forecastSource: useHistorical ? 'historico_consumo' : 'media_provisoria',
      daysUntilStockout,
      leadTimeHours: avgLeadTimeHours,
      kitDemandCount,
      recommendedOrderQty,
      urgency,
      justificationSummary,
      earliestExpiryDate: earliestLot?.expiryDate,
      earliestRisk,
    };
  });
}

export function buildPurchaseRecommendations(
  forecasts: SupplyForecast[],
  existing: PurchaseRecommendation[],
  referenceIso: string,
): PurchaseRecommendation[] {
  const existingBySupply = new Map(
    existing
      .filter((r) => r.status === 'pendente_revisao' || r.status === 'aprovada')
      .map((r) => [r.supplyId, r]),
  );

  const generated: PurchaseRecommendation[] = [];
  for (const f of forecasts) {
    if (f.recommendedOrderQty <= 0) continue;
    const prev = existingBySupply.get(f.supplyId);
    if (prev) {
      generated.push({
        ...prev,
        currentValidStock: f.validQuantity,
        dailyBurnRate: f.dailyBurnRate,
        consumptionFrequencyDays: f.consumptionFrequencyDays,
        trend: f.trend,
        confidence: f.confidence,
        confidenceReason: f.confidenceReason,
        daysUntilStockout: f.daysUntilStockout,
        leadTimeHours: f.leadTimeHours,
        kitDemandCount: f.kitDemandCount,
        suggestedQuantity: f.recommendedOrderQty,
        urgency: f.urgency,
        justificationSummary: f.justificationSummary,
      });
    } else {
      generated.push({
        id: `rec-buy-${f.supplyId}`,
        supplyId: f.supplyId,
        supplyCode: f.supplyCode,
        supplyName: f.supplyName,
        unit: f.unit,
        currentValidStock: f.validQuantity,
        minStock: f.minStock,
        dailyBurnRate: f.dailyBurnRate,
        consumptionFrequencyDays: f.consumptionFrequencyDays,
        trend: f.trend,
        confidence: f.confidence,
        confidenceReason: f.confidenceReason,
        daysUntilStockout: f.daysUntilStockout,
        leadTimeHours: f.leadTimeHours,
        kitDemandCount: f.kitDemandCount,
        suggestedQuantity: f.recommendedOrderQty,
        urgency: f.urgency,
        justificationSummary: f.justificationSummary,
        status: 'pendente_revisao',
        generatedAt: referenceIso,
      });
    }
  }
  return generated;
}

export interface CsvParsedRow {
  lineNumber: number;
  code: string;
  name: string;
  category: string;
  unit: string;
  minStock: number;
  lotNumber: string;
  expiryDate: string;
  quantity: number;
  unitCost: number;
  supplierName: string;
  locationName: string;
}

export interface CsvImportValidationResult {
  validRows: CsvParsedRow[];
  errors: Array<{ lineNumber: number; message: string }>;
}

export function parseAndValidateCsvImport(csvText: string): CsvImportValidationResult {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length === 0) {
    return { validRows: [], errors: [{ lineNumber: 1, message: 'Arquivo CSV vazio.' }] };
  }

  const delimiter = lines[0].includes(';') ? ';' : ',';
  const startIndex =
    lines[0].toLowerCase().includes('codigo') || lines[0].toLowerCase().includes('code') ? 1 : 0;

  const validRows: CsvParsedRow[] = [];
  const errors: Array<{ lineNumber: number; message: string }> = [];

  for (let i = startIndex; i < lines.length; i++) {
    const lineNumber = i + 1;
    const cols = lines[i].split(delimiter).map((c) => c.trim());
    if (cols.length < 9) {
      errors.push({
        lineNumber,
        message: `Esperado pelo menos 9 colunas (codigo, nome, categoria, unidade, estoqueMinimo, lote, validade, quantidade, custoUnitario), encontrado ${cols.length}.`,
      });
      continue;
    }

    const [
      code,
      name,
      category,
      unit,
      minStockStr,
      lotNumber,
      expiryDate,
      quantityStr,
      unitCostStr,
      supplierName = 'Fornecedor Padrão',
      locationName = 'Almoxarifado Central',
    ] = cols;

    if (!code || !name || !lotNumber) {
      errors.push({
        lineNumber,
        message: 'Código, nome do insumo e número do lote são obrigatórios.',
      });
      continue;
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(expiryDate)) {
      errors.push({
        lineNumber,
        message: `Validade "${expiryDate}" inválida. Use formato YYYY-MM-DD.`,
      });
      continue;
    }

    const minStock = Number(minStockStr.replace(',', '.'));
    const quantity = Number(quantityStr.replace(',', '.'));
    const unitCost = Number(unitCostStr.replace(',', '.'));

    if (!Number.isFinite(minStock) || minStock < 0) {
      errors.push({ lineNumber, message: `Estoque mínimo "${minStockStr}" inválido.` });
      continue;
    }
    if (!Number.isFinite(quantity) || quantity <= 0) {
      errors.push({ lineNumber, message: `Quantidade "${quantityStr}" deve ser maior que zero.` });
      continue;
    }
    if (!Number.isFinite(unitCost) || unitCost <= 0) {
      errors.push({
        lineNumber,
        message: `Custo unitário "${unitCostStr}" deve ser maior que zero.`,
      });
      continue;
    }

    validRows.push({
      lineNumber,
      code,
      name,
      category: category || 'Geral',
      unit: unit || 'un',
      minStock,
      lotNumber,
      expiryDate,
      quantity,
      unitCost,
      supplierName,
      locationName,
    });
  }

  return { validRows, errors };
}

export function formatBRL(value: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}
