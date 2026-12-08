import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyExpiryRisk,
  compareQuotationProposals,
  computeConsumptionForecast,
  computeFinancialKpis,
  evaluateQuotationThreshold,
  parseAndValidateCsvImport,
  selectFefoLots,
  validateE03Substitution,
} from './clinicRules';
import type { ProcedureKit, Quotation, StockLot, StockMovement, Supplier, SupplierProposal, Supply } from './types';

const REF_DATE = '2026-12-01T12:00:00Z';

test('classifyExpiryRisk classifies normal (>30), atencao (8-30), critico (1-7), and vencido (<=0) strictly', () => {
  assert.equal(classifyExpiryRisk('2027-01-01', REF_DATE).level, 'normal'); // 31d
  assert.equal(classifyExpiryRisk('2026-12-31', REF_DATE).level, 'atencao'); // 30d
  assert.equal(classifyExpiryRisk('2026-12-09', REF_DATE).level, 'atencao'); // 8d
  assert.equal(classifyExpiryRisk('2026-12-08', REF_DATE).level, 'critico'); // 7d
  assert.equal(classifyExpiryRisk('2026-12-02', REF_DATE).level, 'critico'); // 1d
  assert.equal(classifyExpiryRisk('2026-12-01', REF_DATE).level, 'vencido'); // 0d
  assert.equal(classifyExpiryRisk('2026-11-28', REF_DATE).level, 'vencido'); // -3d
});

test('selectFefoLots prioritizes earliest valid lot and enforces E01, E02, and E04', () => {
  const lots: StockLot[] = [
    {
      id: 'l-expired',
      supplyId: 's1',
      lotNumber: 'LOT-OLD',
      expiryDate: '2026-11-25',
      quantity: 10,
      unitCost: 100,
      supplierId: 'sup1',
      locationId: 'loc1',
      inQuarantine: false,
      createdAt: REF_DATE,
    },
    {
      id: 'l-quarantine',
      supplyId: 's1',
      lotNumber: 'LOT-QUAR',
      expiryDate: '2026-12-04',
      quantity: 5,
      unitCost: 100,
      supplierId: 'sup1',
      locationId: 'loc1',
      inQuarantine: true,
      status: 'em_quarentena',
      createdAt: REF_DATE,
    },
    {
      id: 'l-pending',
      supplyId: 's1',
      lotNumber: 'LOT-PEND',
      expiryDate: '2027-01-15',
      quantity: 6,
      unitCost: 100,
      supplierId: 'sup1',
      locationId: 'loc1',
      inQuarantine: false,
      status: 'pendente_conferencia',
      createdAt: REF_DATE,
    },
    {
      id: 'l-late',
      supplyId: 's1',
      lotNumber: 'LOT-LATE',
      expiryDate: '2027-03-01',
      quantity: 8,
      unitCost: 100,
      supplierId: 'sup1',
      locationId: 'loc1',
      inQuarantine: false,
      createdAt: REF_DATE,
    },
    {
      id: 'l-soon',
      supplyId: 's1',
      lotNumber: 'LOT-SOON',
      expiryDate: '2026-12-06',
      quantity: 2,
      unitCost: 100,
      supplierId: 'sup1',
      locationId: 'loc1',
      inQuarantine: false,
      createdAt: REF_DATE,
    },
  ];

  // Should pick LOT-SOON (2) then LOT-LATE (1) for qty 3
  const okRes = selectFefoLots(lots, 's1', 3, REF_DATE);
  assert.equal(okRes.errorCode, 'OK');
  assert.equal(okRes.allocations.length, 2);
  assert.equal(okRes.allocations[0].lot.lotNumber, 'LOT-SOON');
  assert.equal(okRes.allocations[0].takeQuantity, 2);
  assert.equal(okRes.allocations[1].lot.lotNumber, 'LOT-LATE');
  assert.equal(okRes.allocations[1].takeQuantity, 1);

  // Requesting 12 triggers E02 because expired stock exists while valid stock is only 10
  const e02Res = selectFefoLots(lots, 's1', 12, REF_DATE);
  assert.equal(e02Res.errorCode, 'E02_ITEM_VENCIDO');

  // Removing expired lot still leaves pending/quarantined lots blocking full 12 -> E04
  const e04Res = selectFefoLots(
    lots.filter((l) => l.id !== 'l-expired'),
    's1',
    12,
    REF_DATE,
  );
  assert.equal(e04Res.errorCode, 'E04_ITEM_BLOQUEADO');

  // Supply with only valid stock triggers E01 when requesting more than valid total
  const e01Res = selectFefoLots(
    lots.filter((l) => l.id === 'l-soon' || l.id === 'l-late'),
    's1',
    12,
    REF_DATE,
  );
  assert.equal(e01Res.errorCode, 'E01_ESTOQUE_INSUFICIENTE');
});

test('validateE03Substitution allows compatible replacements and rejects incompatible categories', () => {
  const sOrig: Supply = {
    id: 's1',
    code: 'INS-01',
    name: 'Gaze Estéril 7,5cm',
    category: 'Curativos',
    unit: 'pct',
    minStock: 10,
    dailyAvgProvisional: 1,
    createdAt: REF_DATE,
  };
  const sSameCat: Supply = {
    id: 's2',
    code: 'INS-02',
    name: 'Compressa Estéril 10cm',
    category: 'Curativos',
    unit: 'pct',
    minStock: 10,
    dailyAvgProvisional: 1,
    createdAt: REF_DATE,
  };
  const sWrongCat: Supply = {
    id: 's3',
    code: 'INS-03',
    name: 'Lidocaína 2%',
    category: 'Anestésicos',
    unit: 'frasco',
    minStock: 5,
    dailyAvgProvisional: 1,
    createdAt: REF_DATE,
  };

  assert.equal(validateE03Substitution(sOrig, sSameCat).authorized, true);
  assert.equal(validateE03Substitution(sOrig, sWrongCat).authorized, false);
  assert.equal(
    validateE03Substitution(sOrig, sWrongCat, {
      supplyId: 's1',
      quantity: 1,
      allowedReplacementSupplyIds: ['s3'],
    }).authorized,
    true,
  );
});

test('compareQuotationProposals identifies cheapest effective total, fastest delivery, and expired quotes', () => {
  const proposals: SupplierProposal[] = [
    {
      id: 'p1',
      supplierId: 'sup1',
      supplierName: 'Fornecedor A',
      unitPrice: 100,
      additionalCosts: 150,
      totalValue: 1000,
      leadTimeHours: 24,
      quoteValidUntil: '2026-12-20',
      available: true,
    },
    {
      id: 'p2',
      supplierId: 'sup2',
      supplierName: 'Fornecedor B',
      unitPrice: 105,
      additionalCosts: 0,
      totalValue: 1050,
      leadTimeHours: 48,
      quoteValidUntil: '2026-12-20',
      available: true,
    },
    {
      id: 'p3',
      supplierId: 'sup3',
      supplierName: 'Fornecedor Expirado',
      unitPrice: 80,
      additionalCosts: 0,
      totalValue: 800,
      leadTimeHours: 12,
      quoteValidUntil: '2026-11-20',
      available: true,
    },
  ];

  const res = compareQuotationProposals(proposals, REF_DATE);
  assert.equal(res.cheapestProposalId, 'p2'); // p2 = 1050 < p1 = 1150, ignoring expired p3
  assert.equal(res.fastestProposalId, 'p1');
  assert.equal(res.hasExpiredProposals, true);
  assert.equal(res.rows['p3'].isExpired, true);
  assert.equal(res.rows['p1'].diffFromCheapest, 100);
});

test('evaluateQuotationThreshold enforces RN13 (> R$ 1.000,00)', () => {
  assert.equal(evaluateQuotationThreshold(1000).requiresManagerApproval, false);
  assert.equal(evaluateQuotationThreshold(1000.01).requiresManagerApproval, true);
  assert.equal(evaluateQuotationThreshold(3450).requiresManagerApproval, true);
});

test('computeFinancialKpis aggregates risk capital, pending approvals, and expiry distribution', () => {
  const lots: StockLot[] = [
    {
      id: 'l1',
      supplyId: 's1',
      lotNumber: 'L1',
      expiryDate: '2026-12-06',
      quantity: 4,
      unitCost: 300,
      supplierId: 'sup1',
      locationId: 'loc1',
      inQuarantine: false,
      createdAt: REF_DATE,
    },
    {
      id: 'l2',
      supplyId: 's2',
      lotNumber: 'L2',
      expiryDate: '2027-04-01',
      quantity: 10,
      unitCost: 80,
      supplierId: 'sup1',
      locationId: 'loc1',
      inQuarantine: false,
      createdAt: REF_DATE,
    },
  ];
  const movements: StockMovement[] = [];
  const quotations: Quotation[] = [
    {
      id: 'q1',
      code: 'COT-084',
      supplyId: 's1',
      supplyName: 'Ácido Hialurônico',
      requestedQuantity: 10,
      deadlineHours: 48,
      createdAt: REF_DATE,
      createdBy: 'Camila',
      proposals: [],
      totalValue: 3450,
      requiresManagerApproval: true,
      status: 'aguardando_aprovacao',
    },
  ];

  const kpis = computeFinancialKpis(lots, movements, quotations, [], REF_DATE);
  assert.equal(kpis.totalInventoryValue, 2000);
  assert.equal(kpis.capitalAtRisk, 1200);
  assert.equal(kpis.capitalAtRiskLots, 1);
  assert.equal(kpis.pendingApprovalsCount, 1);
});

test('computeConsumptionForecast evaluates insufficient (<3d) vs historical confidence, kit demand and lead time', () => {
  const supplies: Supply[] = [
    {
      id: 's1',
      code: 'INS-01',
      name: 'Luva Nitrílica',
      category: 'Descartáveis',
      unit: 'par',
      minStock: 10,
      dailyAvgProvisional: 2,
      createdAt: REF_DATE,
    },
    {
      id: 's2',
      code: 'INS-02',
      name: 'Gaze Estéril',
      category: 'Curativos',
      unit: 'pct',
      minStock: 5,
      dailyAvgProvisional: 1,
      createdAt: REF_DATE,
    },
  ];
  const lots: StockLot[] = [
    {
      id: 'l1',
      supplyId: 's1',
      lotNumber: 'L1',
      expiryDate: '2027-05-01',
      quantity: 5,
      unitCost: 2,
      supplierId: 'sup1',
      locationId: 'loc1',
      inQuarantine: false,
      createdAt: REF_DATE,
    },
    {
      id: 'l1-exp',
      supplyId: 's1',
      lotNumber: 'L1-EXP',
      expiryDate: '2026-11-01',
      quantity: 20,
      unitCost: 2,
      supplierId: 'sup1',
      locationId: 'loc1',
      inQuarantine: false,
      createdAt: REF_DATE,
    },
  ];
  const movements: StockMovement[] = [
    {
      id: 'm1',
      type: 'baixa_kit',
      timestamp: '2026-11-28T10:00:00Z',
      userId: 'u1',
      userName: 'Camila',
      userRole: 'operacao',
      items: [{ supplyId: 's1', supplyName: 'Luva', lotId: 'l1', lotNumber: 'L1', quantity: 10, unitCost: 2 }],
      totalValue: 20,
    },
    {
      id: 'm2',
      type: 'baixa_kit',
      timestamp: '2026-11-29T10:00:00Z',
      userId: 'u1',
      userName: 'Camila',
      userRole: 'operacao',
      items: [{ supplyId: 's1', supplyName: 'Luva', lotId: 'l1', lotNumber: 'L1', quantity: 10, unitCost: 2 }],
      totalValue: 20,
    },
    {
      id: 'm3',
      type: 'baixa_kit',
      timestamp: '2026-11-30T10:00:00Z',
      userId: 'u1',
      userName: 'Camila',
      userRole: 'operacao',
      items: [{ supplyId: 's1', supplyName: 'Luva', lotId: 'l1', lotNumber: 'L1', quantity: 10, unitCost: 2 }],
      totalValue: 20,
    },
  ];
  const kits: ProcedureKit[] = [
    {
      id: 'k1',
      name: 'Kit Base',
      category: 'Procedimento',
      description: 'Teste',
      items: [{ supplyId: 's1', quantity: 2 }],
      active: true,
    },
  ];
  const suppliers: Supplier[] = [
    { id: 'sup1', name: 'Fornecedor', cnpj: '00', contactEmail: 'a@b.c', phone: '1', avgLeadTimeHours: 48 },
  ];

  const forecasts = computeConsumptionForecast(
    supplies,
    lots,
    movements,
    REF_DATE,
    undefined,
    kits,
    suppliers,
  );
  const s1Forecast = forecasts.find((f) => f.supplyId === 's1')!;
  const s2Forecast = forecasts.find((f) => f.supplyId === 's2')!;

  assert.equal(s1Forecast.forecastSource, 'historico_consumo');
  assert.equal(s1Forecast.confidence, 'moderada');
  assert.equal(s1Forecast.validQuantity, 5);
  assert.equal(s1Forecast.excludedUnavailableQuantity, 20);
  assert.equal(s1Forecast.kitDemandCount, 1);
  assert.equal(s1Forecast.leadTimeHours, 48);
  assert.equal(s1Forecast.urgency, 'critico');
  assert.ok(s1Forecast.recommendedOrderQty > 0);

  assert.equal(s2Forecast.forecastSource, 'media_provisoria');
  assert.equal(s2Forecast.confidence, 'insuficiente');
});

test('parseAndValidateCsvImport validates valid rows and reports malformed lines', () => {
  const csv = [
    'codigo;nome;categoria;unidade;estoqueMinimo;lote;validade;quantidade;custoUnitario;fornecedor;local',
    'INS-099;Seringa 5ml;Descartáveis;un;50;LOT-SR01;2027-08-15;100;1.50;MedSupply;Almoxarifado Central',
    'INS-ERR;Item Inválido;Geral;un;10;LOT-ERR;15/08/2027;10;5.00',
  ].join('\n');

  const res = parseAndValidateCsvImport(csv);
  assert.equal(res.validRows.length, 1);
  assert.equal(res.errors.length, 1);
  assert.equal(res.validRows[0].code, 'INS-099');
  assert.equal(res.errors[0].lineNumber, 3);
});
