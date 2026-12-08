import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  AuditLog,
  ClinicLocation,
  ClinicWorkspaceSummary,
  InventorySession,
  ProcedureKit,
  PublicUser,
  PurchaseRecommendation,
  QuarantineEntry,
  Quotation,
  StockLot,
  StockMovement,
  StockReceipt,
  Supplier,
  Supply,
  SyncLogEntry,
  SystemConfig,
  UserRole,
} from '../src/shared/types.ts';
import {
  buildPurchaseRecommendations,
  computeConsumptionForecast,
  DEFAULT_CONFIG,
} from '../src/shared/clinicRules.ts';
import { hashPassword, normalizeAccessKey, verifyPassword } from './auth.ts';

export interface StoredUser extends PublicUser {
  passwordHash: string | null;
}

export interface ClinicDatabase {
  clinicId: string;
  accessKeyHash: string | null;
  users: StoredUser[];
  config: SystemConfig;
  locations: ClinicLocation[];
  suppliers: Supplier[];
  supplies: Supply[];
  lots: StockLot[];
  kits: ProcedureKit[];
  movements: StockMovement[];
  receipts: StockReceipt[];
  quarantine: QuarantineEntry[];
  quotations: Quotation[];
  inventories: InventorySession[];
  purchaseRecommendations: PurchaseRecommendation[];
  processedOfflineOpIds: string[];
  syncLogs: SyncLogEntry[];
  auditLogs: AuditLog[];
}

export const DEFAULT_CLINIC_ID = 'ddv-salvador';

let cachedDataRoot: string | null = null;
let cachedEnvDataDir: string | undefined;

function getDataRoot(): string {
  const envDir = process.env.CLINIC_DATA_DIR;
  if (cachedDataRoot && cachedEnvDataDir === envDir) {
    return cachedDataRoot;
  }
  const preferred = path.resolve(process.cwd(), envDir || '.data');
  try {
    fs.mkdirSync(preferred, { recursive: true });
    fs.accessSync(preferred, fs.constants.W_OK);
    cachedDataRoot = preferred;
    cachedEnvDataDir = envDir;
    return preferred;
  } catch {
    const fallback = path.join(os.tmpdir(), 'ddv-clinic-data');
    fs.mkdirSync(fallback, { recursive: true });
    cachedDataRoot = fallback;
    cachedEnvDataDir = envDir;
    return fallback;
  }
}

function getClinicsDir(): string {
  return path.join(getDataRoot(), 'clinics');
}

function getRegistryFile(): string {
  return path.join(getDataRoot(), 'registry.json');
}

export function sanitizeClinicSlug(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

function resolveClinicDbPath(clinicId: string): string {
  if (!/^[a-z0-9-]{3,48}$/.test(clinicId)) {
    throw new Error('Identificador de clínica inválido.');
  }
  const clinicsDir = getClinicsDir();
  const target = path.resolve(clinicsDir, `${clinicId}.json`);
  if (!target.startsWith(clinicsDir + path.sep)) {
    throw new Error('Caminho de clínica não permitido.');
  }
  return target;
}

function addDaysIso(baseDate: Date, days: number): string {
  const d = new Date(baseDate.getTime() + days * 24 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
}

function minusHoursIso(baseDate: Date, hours: number): string {
  return new Date(baseDate.getTime() - hours * 60 * 60 * 1000).toISOString();
}

function createInitialSeed(): ClinicDatabase {
  const now = new Date();
  const nowIso = now.toISOString();

  const users: StoredUser[] = [
    {
      id: 'u-operacao',
      name: 'Enfermagem · Operação',
      email: 'operacao@ddvclinic.com.br',
      role: 'operacao',
      title: 'Enfermagem · Operação Clínica',
      active: true,
      passwordHash: null,
    },
    {
      id: 'u-gestor',
      name: 'Gestão Clínica',
      email: 'gestor@ddvclinic.com.br',
      role: 'gestor',
      title: 'Diretoria · Gestor / Decisor',
      active: true,
      passwordHash: null,
    },
    {
      id: 'u-manutencao',
      name: 'Administração TI',
      email: 'manutencao@ddvclinic.com.br',
      role: 'manutencao',
      title: 'Administrador de TI & Manutenção',
      active: true,
      passwordHash: null,
    },
  ];

  const locations: ClinicLocation[] = [
    { id: 'loc-central', name: 'Almoxarifado Central', type: 'almoxarifado', active: true },
    { id: 'loc-cons1', name: 'Consultório 01 (Estética)', type: 'consultorio', active: true },
    { id: 'loc-cons2', name: 'Consultório 02 (Odonto)', type: 'consultorio', active: true },
    { id: 'loc-proc1', name: 'Sala de Procedimentos 01', type: 'procedimentos', active: true },
  ];

  const suppliers: Supplier[] = [
    {
      id: 'sup-bahia',
      name: 'BahiaMed Insumos Hospitalares',
      cnpj: '14.892.310/0001-42',
      contactEmail: 'vendas@bahiamed.com.br',
      phone: '(71) 3342-1890',
      avgLeadTimeHours: 24,
    },
    {
      id: 'sup-odonto',
      name: 'Salvador Dental & Estética',
      cnpj: '27.419.008/0001-19',
      contactEmail: 'comercial@salvadordental.com.br',
      phone: '(71) 3241-5520',
      avgLeadTimeHours: 36,
    },
    {
      id: 'sup-nordeste',
      name: 'Distribuidora MedNorte',
      cnpj: '09.512.774/0001-88',
      contactEmail: 'cotacoes@mednorte.com.br',
      phone: '(71) 3019-4400',
      avgLeadTimeHours: 48,
    },
  ];

  const supplies: Supply[] = [
    {
      id: 'ins-001',
      code: 'INS-001',
      name: 'Ácido Hialurônico 1ml',
      category: 'Estética Injetável',
      unit: 'un',
      minStock: 4,
      dailyAvgProvisional: 0.4,
      createdAt: nowIso,
    },
    {
      id: 'ins-002',
      code: 'INS-002',
      name: 'Toxina Botulínica 100U',
      category: 'Estética Injetável',
      unit: 'frasco',
      minStock: 4,
      dailyAvgProvisional: 0.3,
      createdAt: nowIso,
    },
    {
      id: 'ins-003',
      code: 'INS-003',
      name: 'Agulha 30G 13mm',
      category: 'Perfurocortantes',
      unit: 'un',
      minStock: 30,
      dailyAvgProvisional: 3,
      createdAt: nowIso,
    },
    {
      id: 'ins-004',
      code: 'INS-004',
      name: 'Luva Nitrílica M',
      category: 'EPI & Descartáveis',
      unit: 'par',
      minStock: 40,
      dailyAvgProvisional: 5,
      createdAt: nowIso,
    },
    {
      id: 'ins-005',
      code: 'INS-005',
      name: 'Luva Nitrílica P (Cx 100)',
      category: 'EPI & Descartáveis',
      unit: 'caixa',
      minStock: 8,
      dailyAvgProvisional: 0.6,
      createdAt: nowIso,
    },
    {
      id: 'ins-006',
      code: 'INS-006',
      name: 'Gaze Estéril 7,5x7,5cm',
      category: 'Curativos',
      unit: 'pct',
      minStock: 25,
      dailyAvgProvisional: 4,
      createdAt: nowIso,
    },
    {
      id: 'ins-007',
      code: 'INS-007',
      name: 'Anestésico Lidocaína 2%',
      category: 'Odontologia',
      unit: 'tubete',
      minStock: 15,
      dailyAvgProvisional: 2,
      createdAt: nowIso,
    },
    {
      id: 'ins-008',
      code: 'INS-008',
      name: 'Resina Composta A2',
      category: 'Odontologia',
      unit: 'seringa',
      minStock: 6,
      dailyAvgProvisional: 0.5,
      createdAt: nowIso,
    },
    {
      id: 'ins-009',
      code: 'INS-009',
      name: 'Sugador Descartável',
      category: 'Odontologia',
      unit: 'un',
      minStock: 20,
      dailyAvgProvisional: 2.5,
      createdAt: nowIso,
    },
    {
      id: 'ins-010',
      code: 'INS-010',
      name: 'Fio Nylon 4-0',
      category: 'Sutura',
      unit: 'env',
      minStock: 12,
      dailyAvgProvisional: 1,
      createdAt: nowIso,
    },
    {
      id: 'ins-011',
      code: 'INS-011',
      name: 'Clorexidina 2% 100ml',
      category: 'Antissépticos',
      unit: 'frasco',
      minStock: 6,
      dailyAvgProvisional: 0.8,
      createdAt: nowIso,
    },
    {
      id: 'ins-012',
      code: 'INS-012',
      name: 'Campo Estéril Fenestrado',
      category: 'Curativos',
      unit: 'un',
      minStock: 10,
      dailyAvgProvisional: 1,
      createdAt: nowIso,
    },
  ];

  const lots: StockLot[] = [
    {
      id: 'lot-ah92',
      supplyId: 'ins-001',
      lotNumber: 'LOT-AH92',
      expiryDate: addDaysIso(now, 5), // Crítico (5d)
      quantity: 4,
      unitCost: 320,
      supplierId: 'sup-odonto',
      locationId: 'loc-central',
      inQuarantine: false,
      status: 'disponivel',
      createdAt: nowIso,
    },
    {
      id: 'lot-ah98',
      supplyId: 'ins-001',
      lotNumber: 'LOT-AH98',
      expiryDate: addDaysIso(now, 145),
      quantity: 6,
      unitCost: 315,
      supplierId: 'sup-odonto',
      locationId: 'loc-central',
      inQuarantine: false,
      status: 'disponivel',
      createdAt: nowIso,
    },
    {
      id: 'lot-tb19',
      supplyId: 'ins-002',
      lotNumber: 'LOT-TB19',
      expiryDate: addDaysIso(now, 22), // Atenção (22d)
      quantity: 2,
      unitCost: 450,
      supplierId: 'sup-odonto',
      locationId: 'loc-cons1',
      inQuarantine: false,
      status: 'disponivel',
      createdAt: nowIso,
    },
    {
      id: 'lot-ag14',
      supplyId: 'ins-003',
      lotNumber: 'LOT-AG14',
      expiryDate: addDaysIso(now, 24),
      quantity: 18,
      unitCost: 2.8,
      supplierId: 'sup-bahia',
      locationId: 'loc-central',
      inQuarantine: false,
      status: 'disponivel',
      createdAt: nowIso,
    },
    {
      id: 'lot-ag22',
      supplyId: 'ins-003',
      lotNumber: 'LOT-AG22',
      expiryDate: addDaysIso(now, 210),
      quantity: 45,
      unitCost: 2.6,
      supplierId: 'sup-bahia',
      locationId: 'loc-central',
      inQuarantine: false,
      status: 'disponivel',
      createdAt: nowIso,
    },
    {
      id: 'lot-ag99',
      supplyId: 'ins-003',
      lotNumber: 'LOT-AG99',
      expiryDate: addDaysIso(now, 300),
      quantity: 18,
      unitCost: 2.65,
      supplierId: 'sup-bahia',
      locationId: 'loc-central',
      inQuarantine: false,
      status: 'pendente_conferencia',
      blockedReason: 'Recebimento parcial aguardando conferência de NF-4821 (solicitado 20, entregue 18).',
      invoiceNumber: 'NF-4821',
      createdAt: nowIso,
    },
    {
      id: 'lot-lv08',
      supplyId: 'ins-004',
      lotNumber: 'LOT-LV08',
      expiryDate: addDaysIso(now, 180),
      quantity: 80,
      unitCost: 1.9,
      supplierId: 'sup-bahia',
      locationId: 'loc-central',
      inQuarantine: false,
      status: 'disponivel',
      createdAt: nowIso,
    },
    {
      id: 'lot-lv04',
      supplyId: 'ins-005',
      lotNumber: 'LOT-LV04',
      expiryDate: addDaysIso(now, 160),
      quantity: 5,
      unitCost: 38,
      supplierId: 'sup-bahia',
      locationId: 'loc-central',
      inQuarantine: false,
      status: 'disponivel',
      createdAt: nowIso,
    },
    {
      id: 'lot-gz01',
      supplyId: 'ins-006',
      lotNumber: 'LOT-GZ01',
      expiryDate: addDaysIso(now, -3), // Vencido
      quantity: 4,
      unitCost: 4.5,
      supplierId: 'sup-nordeste',
      locationId: 'loc-central',
      inQuarantine: false,
      status: 'disponivel',
      createdAt: nowIso,
    },
    {
      id: 'lot-gz09',
      supplyId: 'ins-006',
      lotNumber: 'LOT-GZ09',
      expiryDate: addDaysIso(now, 110),
      quantity: 38,
      unitCost: 4.5,
      supplierId: 'sup-bahia',
      locationId: 'loc-central',
      inQuarantine: false,
      status: 'disponivel',
      createdAt: nowIso,
    },
    {
      id: 'lot-ld11',
      supplyId: 'ins-007',
      lotNumber: 'LOT-LD11',
      expiryDate: addDaysIso(now, 195),
      quantity: 22,
      unitCost: 12.5,
      supplierId: 'sup-odonto',
      locationId: 'loc-cons2',
      inQuarantine: false,
      status: 'disponivel',
      createdAt: nowIso,
    },
    {
      id: 'lot-rc04',
      supplyId: 'ins-008',
      lotNumber: 'LOT-RC04',
      expiryDate: addDaysIso(now, 18),
      quantity: 5,
      unitCost: 95,
      supplierId: 'sup-odonto',
      locationId: 'loc-cons2',
      inQuarantine: false,
      status: 'disponivel',
      createdAt: nowIso,
    },
    {
      id: 'lot-sg30',
      supplyId: 'ins-009',
      lotNumber: 'LOT-SG30',
      expiryDate: addDaysIso(now, 240),
      quantity: 42,
      unitCost: 0.9,
      supplierId: 'sup-odonto',
      locationId: 'loc-cons2',
      inQuarantine: false,
      status: 'disponivel',
      createdAt: nowIso,
    },
    {
      id: 'lot-fn15',
      supplyId: 'ins-010',
      lotNumber: 'LOT-FN15',
      expiryDate: addDaysIso(now, 150),
      quantity: 16,
      unitCost: 18,
      supplierId: 'sup-bahia',
      locationId: 'loc-proc1',
      inQuarantine: false,
      status: 'disponivel',
      createdAt: nowIso,
    },
    {
      id: 'lot-cl07',
      supplyId: 'ins-011',
      lotNumber: 'LOT-CL07',
      expiryDate: addDaysIso(now, 6), // Crítico (6d)
      quantity: 5,
      unitCost: 22,
      supplierId: 'sup-nordeste',
      locationId: 'loc-proc1',
      inQuarantine: false,
      status: 'disponivel',
      createdAt: nowIso,
    },
    {
      id: 'lot-ce12',
      supplyId: 'ins-012',
      lotNumber: 'LOT-CE12',
      expiryDate: addDaysIso(now, 200),
      quantity: 18,
      unitCost: 14,
      supplierId: 'sup-bahia',
      locationId: 'loc-proc1',
      inQuarantine: false,
      status: 'disponivel',
      createdAt: nowIso,
    },
  ];

  const kits: ProcedureKit[] = [
    {
      id: 'kit-preenchimento',
      name: 'Kit Preenchimento Estético',
      category: 'Estética Facial',
      description: 'Ácido Hialurônico 1ml · Agulha 30G · Gaze Estéril · Luva Nitrílica M',
      active: true,
      items: [
        { supplyId: 'ins-001', quantity: 1, allowedReplacementSupplyIds: ['ins-002'] },
        { supplyId: 'ins-003', quantity: 2 },
        { supplyId: 'ins-006', quantity: 2, allowedReplacementSupplyIds: ['ins-012'] },
        { supplyId: 'ins-004', quantity: 1, allowedReplacementSupplyIds: ['ins-005'] },
      ],
    },
    {
      id: 'kit-restauracao',
      name: 'Kit Restauração Odontológica',
      category: 'Odontologia',
      description: 'Resina Composta A2 · Anestésico Lidocaína · Sugador · Luva Nitrílica M',
      active: true,
      items: [
        { supplyId: 'ins-008', quantity: 1 },
        { supplyId: 'ins-007', quantity: 1 },
        { supplyId: 'ins-009', quantity: 1 },
        { supplyId: 'ins-004', quantity: 1, allowedReplacementSupplyIds: ['ins-005'] },
      ],
    },
    {
      id: 'kit-curativo',
      name: 'Kit Curativo / Sutura Ambulatorial',
      category: 'Procedimentos Clínicos',
      description: 'Fio Nylon 4-0 · Clorexidina 2% · Campo Estéril · Gaze · Luva Nitrílica M',
      active: true,
      items: [
        { supplyId: 'ins-010', quantity: 1 },
        { supplyId: 'ins-011', quantity: 1 },
        { supplyId: 'ins-012', quantity: 1, allowedReplacementSupplyIds: ['ins-006'] },
        { supplyId: 'ins-006', quantity: 2, allowedReplacementSupplyIds: ['ins-012'] },
        { supplyId: 'ins-004', quantity: 1, allowedReplacementSupplyIds: ['ins-005'] },
      ],
    },
    {
      id: 'kit-toxina',
      name: 'Kit Aplicação Toxina Botulínica',
      category: 'Estética Facial',
      description: 'Toxina Botulínica 100U · Agulha 30G (3 un) · Gaze Estéril · Luva Nitrílica M',
      active: true,
      items: [
        { supplyId: 'ins-002', quantity: 1, allowedReplacementSupplyIds: ['ins-001'] },
        { supplyId: 'ins-003', quantity: 3 },
        { supplyId: 'ins-006', quantity: 1, allowedReplacementSupplyIds: ['ins-012'] },
        { supplyId: 'ins-004', quantity: 1, allowedReplacementSupplyIds: ['ins-005'] },
      ],
    },
  ];

  const movements: StockMovement[] = [
    {
      id: 'mov-001',
      type: 'baixa_kit',
      timestamp: minusHoursIso(now, 48),
      userId: 'u-operacao',
      userName: 'Enfermagem · Operação',
      userRole: 'operacao',
      kitId: 'kit-preenchimento',
      kitName: 'Kit Preenchimento Estético',
      procedureReference: 'Harmonização Facial · Sala 01',
      locationId: 'loc-cons1',
      origin: 'Baixa por Kit',
      status: 'concluido',
      items: [
        {
          supplyId: 'ins-001',
          supplyName: 'Ácido Hialurônico 1ml',
          lotId: 'lot-ah92',
          lotNumber: 'LOT-AH92',
          quantity: 1,
          unitCost: 320,
          previousBalance: 5,
          newBalance: 4,
        },
        {
          supplyId: 'ins-003',
          supplyName: 'Agulha 30G 13mm',
          lotId: 'lot-ag14',
          lotNumber: 'LOT-AG14',
          quantity: 2,
          unitCost: 2.8,
          previousBalance: 20,
          newBalance: 18,
        },
        {
          supplyId: 'ins-006',
          supplyName: 'Gaze Estéril 7,5x7,5cm',
          lotId: 'lot-gz09',
          lotNumber: 'LOT-GZ09',
          quantity: 2,
          unitCost: 4.5,
          previousBalance: 40,
          newBalance: 38,
        },
        {
          supplyId: 'ins-004',
          supplyName: 'Luva Nitrílica M',
          lotId: 'lot-lv08',
          lotNumber: 'LOT-LV08',
          quantity: 1,
          unitCost: 1.9,
          previousBalance: 81,
          newBalance: 80,
        },
      ],
      totalValue: 336.5,
    },
    {
      id: 'mov-002',
      type: 'baixa_kit',
      timestamp: minusHoursIso(now, 26),
      userId: 'u-operacao',
      userName: 'Enfermagem · Operação',
      userRole: 'operacao',
      kitId: 'kit-restauracao',
      kitName: 'Kit Restauração Odontológica',
      procedureReference: 'Restauração Clínica · Cons. 02',
      locationId: 'loc-cons2',
      origin: 'Baixa por Kit',
      status: 'concluido',
      items: [
        {
          supplyId: 'ins-008',
          supplyName: 'Resina Composta A2',
          lotId: 'lot-rc04',
          lotNumber: 'LOT-RC04',
          quantity: 1,
          unitCost: 95,
          previousBalance: 6,
          newBalance: 5,
        },
        {
          supplyId: 'ins-007',
          supplyName: 'Anestésico Lidocaína 2%',
          lotId: 'lot-ld11',
          lotNumber: 'LOT-LD11',
          quantity: 1,
          unitCost: 12.5,
          previousBalance: 23,
          newBalance: 22,
        },
        {
          supplyId: 'ins-009',
          supplyName: 'Sugador Descartável',
          lotId: 'lot-sg30',
          lotNumber: 'LOT-SG30',
          quantity: 1,
          unitCost: 0.9,
          previousBalance: 43,
          newBalance: 42,
        },
        {
          supplyId: 'ins-004',
          supplyName: 'Luva Nitrílica M',
          lotId: 'lot-lv08',
          lotNumber: 'LOT-LV08',
          quantity: 1,
          unitCost: 1.9,
          previousBalance: 82,
          newBalance: 81,
        },
      ],
      totalValue: 110.3,
    },
    {
      id: 'mov-003',
      type: 'baixa_kit',
      timestamp: minusHoursIso(now, 5),
      userId: 'u-operacao',
      userName: 'Enfermagem · Operação',
      userRole: 'operacao',
      kitId: 'kit-curativo',
      kitName: 'Kit Curativo / Sutura Ambulatorial',
      procedureReference: 'Curativo Pós-Operatório · Sala 01',
      locationId: 'loc-proc1',
      origin: 'Baixa por Kit',
      status: 'concluido',
      items: [
        {
          supplyId: 'ins-010',
          supplyName: 'Fio Nylon 4-0',
          lotId: 'lot-fn15',
          lotNumber: 'LOT-FN15',
          quantity: 1,
          unitCost: 18,
          previousBalance: 17,
          newBalance: 16,
        },
        {
          supplyId: 'ins-011',
          supplyName: 'Clorexidina 2% 100ml',
          lotId: 'lot-cl07',
          lotNumber: 'LOT-CL07',
          quantity: 1,
          unitCost: 22,
          previousBalance: 6,
          newBalance: 5,
        },
        {
          supplyId: 'ins-012',
          supplyName: 'Campo Estéril Fenestrado',
          lotId: 'lot-ce12',
          lotNumber: 'LOT-CE12',
          quantity: 1,
          unitCost: 14,
          previousBalance: 19,
          newBalance: 18,
        },
        {
          supplyId: 'ins-006',
          supplyName: 'Gaze Estéril 7,5x7,5cm',
          lotId: 'lot-gz09',
          lotNumber: 'LOT-GZ09',
          quantity: 2,
          unitCost: 4.5,
          previousBalance: 42,
          newBalance: 40,
        },
        {
          supplyId: 'ins-004',
          supplyName: 'Luva Nitrílica M',
          lotId: 'lot-lv08',
          lotNumber: 'LOT-LV08',
          quantity: 1,
          unitCost: 1.9,
          previousBalance: 83,
          newBalance: 82,
        },
      ],
      totalValue: 64.9,
    },
  ];

  const receipts: StockReceipt[] = [
    {
      id: 'rec-001',
      code: 'REC-001',
      supplierId: 'sup-bahia',
      supplierName: 'BahiaMed Insumos Hospitalares',
      supplyId: 'ins-003',
      supplyName: 'Agulha 30G 13mm',
      lotId: 'lot-ag99',
      lotNumber: 'LOT-AG99',
      expiryDate: addDaysIso(now, 300),
      locationId: 'loc-central',
      invoiceNumber: 'NF-4821',
      receivedAt: minusHoursIso(now, 3),
      receivedBy: 'Enfermagem · Operação',
      requestedQuantity: 20,
      receivedQuantity: 18,
      damagedQuantity: 0,
      unitCost: 2.65,
      condition: 'parcial',
      divergenceSummary: 'Faltam 2 unidades em relação ao pedido da NF-4821.',
      status: 'pendente_conferencia',
      notes: 'Caixa externa íntegra; aguardando confirmação de saldo residual com BahiaMed.',
    },
  ];

  const quarantine: QuarantineEntry[] = [
    {
      id: 'quar-001',
      supplyId: 'ins-006',
      supplyName: 'Gaze Estéril 7,5x7,5cm',
      lotId: 'lot-gz09',
      lotNumber: 'LOT-GZ09',
      expiryDate: addDaysIso(now, 110),
      quantity: 1,
      unitCost: 4.5,
      locationId: 'loc-cons1',
      reason: 'Sobra de kit com dúvida de integridade do lacre externo (RN24).',
      originMovementId: 'mov-001',
      originLabel: 'Kit Preenchimento Estético · Consultório 01',
      isReturn: true,
      conditionAssessment: 'Lacre secundário amassado; requer inspeção visual.',
      reportedBy: 'Enfermagem · Operação',
      reportedAt: minusHoursIso(now, 4),
      status: 'pendente_avaliacao',
    },
  ];

  const quotations: Quotation[] = [
    {
      id: 'cot-084',
      code: 'COT-084',
      supplyId: 'ins-001',
      supplyName: 'Ácido Hialurônico 1ml',
      requestedQuantity: 12,
      deadlineHours: 48,
      createdAt: minusHoursIso(now, 14),
      createdBy: 'Administração TI',
      proposals: [
        {
          id: 'prop-1',
          supplierId: 'sup-odonto',
          supplierName: 'Salvador Dental & Estética',
          offeredQuantity: 12,
          unitPrice: 287.5,
          additionalCosts: 0,
          totalValue: 3450,
          leadTimeHours: 24,
          quoteValidUntil: addDaysIso(now, 7),
          paymentTerms: '28 dias · Boleto',
          receivedAt: minusHoursIso(now, 12),
          available: true,
          notes: 'Entrega expressa refrigerada em Salvador',
        },
        {
          id: 'prop-2',
          supplierId: 'sup-bahia',
          supplierName: 'BahiaMed Insumos Hospitalares',
          offeredQuantity: 12,
          unitPrice: 310,
          additionalCosts: 45,
          totalValue: 3720,
          leadTimeHours: 36,
          quoteValidUntil: addDaysIso(now, 10),
          paymentTerms: '30/60 dias',
          receivedAt: minusHoursIso(now, 10),
          available: true,
          notes: 'Lote com validade > 18 meses',
        },
        {
          id: 'prop-3',
          supplierId: 'sup-nordeste',
          supplierName: 'Distribuidora MedNorte',
          offeredQuantity: 12,
          unitPrice: 325,
          additionalCosts: 80,
          totalValue: 3900,
          leadTimeHours: 48,
          quoteValidUntil: addDaysIso(now, -1),
          paymentTerms: 'À vista',
          receivedAt: minusHoursIso(now, 30),
          available: true,
          notes: 'Proposta com validade vencida ontem',
        },
      ],
      selectedProposalId: 'prop-1',
      selectionJustification: 'Menor custo total e menor prazo de entrega refrigerada (24h).',
      totalValue: 3450,
      requiresManagerApproval: true,
      status: 'aguardando_aprovacao',
    },
    {
      id: 'cot-083',
      code: 'COT-083',
      supplyId: 'ins-005',
      supplyName: 'Luva Nitrílica P (Cx 100)',
      requestedQuantity: 20,
      deadlineHours: 48,
      createdAt: minusHoursIso(now, 72),
      createdBy: 'Gestão Clínica',
      proposals: [
        {
          id: 'prop-4',
          supplierId: 'sup-bahia',
          supplierName: 'BahiaMed Insumos Hospitalares',
          offeredQuantity: 20,
          unitPrice: 36,
          additionalCosts: 0,
          totalValue: 720,
          leadTimeHours: 24,
          quoteValidUntil: addDaysIso(now, 15),
          paymentTerms: '15 dias',
          receivedAt: minusHoursIso(now, 71),
          available: true,
        },
        {
          id: 'prop-5',
          supplierId: 'sup-nordeste',
          supplierName: 'Distribuidora MedNorte',
          offeredQuantity: 20,
          unitPrice: 41,
          additionalCosts: 25,
          totalValue: 820,
          leadTimeHours: 48,
          quoteValidUntil: addDaysIso(now, 10),
          paymentTerms: '30 dias',
          receivedAt: minusHoursIso(now, 70),
          available: true,
        },
      ],
      selectedProposalId: 'prop-4',
      selectionJustification: 'Menor preço unitário e entrega imediata.',
      totalValue: 720,
      requiresManagerApproval: false,
      status: 'aprovada',
      approvedBy: 'Alçada Automática (≤ R$ 1.000)',
      approvedAt: minusHoursIso(now, 70),
    },
  ];

  const inventories: InventorySession[] = [
    {
      id: 'inv-02',
      code: 'INV-02',
      areaName: 'Consultório 02 (Odonto)',
      locationId: 'loc-cons2',
      createdAt: minusHoursIso(now, 6),
      countedBy: 'Enfermagem · Operação',
      lines: [
        {
          supplyId: 'ins-007',
          supplyName: 'Anestésico Lidocaína 2%',
          lotId: 'lot-ld11',
          lotNumber: 'LOT-LD11',
          locationId: 'loc-cons2',
          systemQuantity: 22,
          countedQuantity: 20,
          divergence: -2,
          unitCost: 12.5,
          divergenceValue: -25,
          itemCondition: 'ok',
        },
        {
          supplyId: 'ins-008',
          supplyName: 'Resina Composta A2',
          lotId: 'lot-rc04',
          lotNumber: 'LOT-RC04',
          locationId: 'loc-cons2',
          systemQuantity: 5,
          countedQuantity: 4,
          divergence: -1,
          unitCost: 95,
          divergenceValue: -95,
          itemCondition: 'ok',
        },
      ],
      totalDivergenceValue: -120,
      justification:
        'Divergência identificada na conferência vespertina após atendimento odontológico de encaixe sem baixa imediata.',
      status: 'aguardando_aprovacao',
    },
  ];

  const initialForecasts = computeConsumptionForecast(
    supplies,
    lots,
    movements,
    nowIso,
    DEFAULT_CONFIG,
    kits,
    suppliers,
  );
  const purchaseRecommendations = buildPurchaseRecommendations(initialForecasts, [], nowIso);

  const auditLogs: AuditLog[] = [
    {
      id: 'aud-001',
      timestamp: minusHoursIso(now, 14),
      userId: 'u-manutencao',
      userName: 'Administração TI',
      userRole: 'manutencao',
      action: 'COTACAO_ENVIADA_ALCADA',
      entityType: 'quotation',
      entityId: 'cot-084',
      summary:
        'Cotação COT-084 (R$ 3.450,00) encaminhada para aprovação formal do Gestor (RN13 > R$ 1.000,00).',
      afterValue: 'aguardando_aprovacao',
    },
    {
      id: 'aud-002',
      timestamp: minusHoursIso(now, 6),
      userId: 'u-operacao',
      userName: 'Enfermagem · Operação',
      userRole: 'operacao',
      action: 'INVENTARIO_SUBMETIDO',
      entityType: 'inventory',
      entityId: 'inv-02',
      summary:
        'Contagem física INV-02 submetida com divergência líquida de -R$ 120,00 para aprovação gerencial (RN25).',
      afterValue: 'aguardando_aprovacao',
    },
    {
      id: 'aud-003',
      timestamp: minusHoursIso(now, 5),
      userId: 'u-operacao',
      userName: 'Enfermagem · Operação',
      userRole: 'operacao',
      action: 'BAIXA_KIT_FEFO',
      entityType: 'movement',
      entityId: 'mov-003',
      summary:
        'Baixa por Kit Curativo / Sutura Ambulatorial via regra FEFO (LOT-CL07 priorizado).',
      afterValue: 'R$ 64,90',
    },
  ];

  return {
    clinicId: DEFAULT_CLINIC_ID,
    accessKeyHash: null,
    users,
    config: { ...DEFAULT_CONFIG },
    locations,
    suppliers,
    supplies,
    lots,
    kits,
    movements,
    receipts,
    quarantine,
    quotations,
    inventories,
    purchaseRecommendations,
    processedOfflineOpIds: [],
    syncLogs: [],
    auditLogs,
  };
}

function createCleanClientSeed(params: {
  clinicId: string;
  clinicName: string;
  clinicCity: string;
  clinicCnpj?: string;
  accessKeyHash: string;
  ownerName: string;
  ownerEmail: string;
  ownerPasswordHash: string;
  starterTemplate: 'em_branco' | 'modelo_clinico';
  createDemoRoles: boolean;
}): ClinicDatabase {
  const nowIso = new Date().toISOString();
  const baseSeed = createInitialSeed();

  const users: StoredUser[] = [
    {
      id: `u-admin-${Date.now()}`,
      name: params.ownerName.trim(),
      email: params.ownerEmail.trim().toLowerCase(),
      role: 'manutencao',
      title: 'Administrador da Clínica',
      active: true,
      passwordHash: params.ownerPasswordHash,
      lastLoginAt: nowIso,
    },
  ];

  if (params.createDemoRoles) {
    users.push(
      {
        id: `u-op-${Date.now() + 1}`,
        name: 'Enfermagem (Operação)',
        email: `operacao@${params.clinicId}.clinic`,
        role: 'operacao',
        title: 'Enfermagem · Operação Clínica',
        active: true,
        passwordHash: params.ownerPasswordHash,
      },
      {
        id: `u-gestor-${Date.now() + 2}`,
        name: 'Gestor Financeiro',
        email: `gestor@${params.clinicId}.clinic`,
        role: 'gestor',
        title: 'Gestor / Decisor',
        active: true,
        passwordHash: params.ownerPasswordHash,
      },
    );
  }

  const isModelo = params.starterTemplate === 'modelo_clinico';
  const locations: ClinicLocation[] = isModelo
    ? baseSeed.locations
    : [
        { id: 'loc-central', name: 'Almoxarifado Central', type: 'almoxarifado', active: true },
        { id: 'loc-proc1', name: 'Sala de Procedimentos 01', type: 'procedimentos', active: true },
      ];
  const suppliers: Supplier[] = isModelo
    ? baseSeed.suppliers
    : [
        {
          id: 'sup-padrao',
          name: 'Fornecedor Homologado Padrão',
          cnpj: '00.000.000/0001-00',
          contactEmail: 'compras@fornecedor.com.br',
          phone: '(00) 0000-0000',
          avgLeadTimeHours: 36,
        },
      ];
  const supplies = isModelo ? baseSeed.supplies : [];
  const lots = isModelo ? baseSeed.lots : [];
  const kits = isModelo ? baseSeed.kits : [];

  const config: SystemConfig = {
    ...DEFAULT_CONFIG,
    clinicName: params.clinicName.trim(),
    clinicCity: params.clinicCity.trim(),
    clinicCnpj: params.clinicCnpj?.trim(),
  };

  const purchaseRecommendations = isModelo
    ? buildPurchaseRecommendations(
        computeConsumptionForecast(supplies, lots, [], nowIso, config, kits, suppliers),
        [],
        nowIso,
      )
    : [];

  return {
    clinicId: params.clinicId,
    accessKeyHash: params.accessKeyHash,
    users,
    config,
    locations,
    suppliers,
    supplies,
    lots,
    kits,
    movements: [],
    receipts: [],
    quarantine: [],
    quotations: [],
    inventories: [],
    purchaseRecommendations,
    processedOfflineOpIds: [],
    syncLogs: [],
    auditLogs: [
      {
        id: `aud-init-${Date.now()}`,
        timestamp: nowIso,
        userId: users[0].id,
        userName: users[0].name,
        userRole: users[0].role,
        action: 'CLINICA_CRIADA_CHAVE',
        entityType: 'clinic',
        entityId: params.clinicId,
        summary: `Ambiente da clínica "${config.clinicName}" inicializado com chave de acesso própria (${params.starterTemplate}).`,
      },
    ],
  };
}

const dbCache = new Map<string, ClinicDatabase>();

function ensureDataDirs(): void {
  const dataRoot = getDataRoot();
  const clinicsDir = getClinicsDir();
  if (!fs.existsSync(dataRoot)) fs.mkdirSync(dataRoot, { recursive: true });
  if (!fs.existsSync(clinicsDir)) fs.mkdirSync(clinicsDir, { recursive: true });
}

export function clearStoreCache(): void {
  dbCache.clear();
}

export function listClinics(): ClinicWorkspaceSummary[] {
  ensureDataDirs();
  const registryFile = getRegistryFile();
  let list: ClinicWorkspaceSummary[] = [];
  if (fs.existsSync(registryFile)) {
    try {
      list = JSON.parse(fs.readFileSync(registryFile, 'utf8')) as ClinicWorkspaceSummary[];
    } catch {
      list = [];
    }
  }
  if (!list.some((c) => c.id === DEFAULT_CLINIC_ID)) {
    const demoSummary: ClinicWorkspaceSummary = {
      id: DEFAULT_CLINIC_ID,
      clinicName: DEFAULT_CONFIG.clinicName,
      clinicCity: DEFAULT_CONFIG.clinicCity,
      cnpj: DEFAULT_CONFIG.clinicCnpj,
      isDemo: true,
      createdAt: new Date().toISOString(),
    };
    list.unshift(demoSummary);
    saveRegistry(list);
  }
  return list;
}

function saveRegistry(list: ClinicWorkspaceSummary[]): void {
  ensureDataDirs();
  const registryFile = getRegistryFile();
  const tmp = `${registryFile}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(list, null, 2), 'utf8');
  fs.renameSync(tmp, registryFile);
}

function migrateLegacyFields(db: ClinicDatabase, clinicId: string): ClinicDatabase {
  const nowIso = new Date().toISOString();
  db.clinicId = db.clinicId || clinicId;
  db.receipts = Array.isArray(db.receipts) ? db.receipts : [];
  db.processedOfflineOpIds = Array.isArray(db.processedOfflineOpIds)
    ? db.processedOfflineOpIds
    : [];
  db.syncLogs = Array.isArray(db.syncLogs) ? db.syncLogs : [];
  db.purchaseRecommendations = Array.isArray(db.purchaseRecommendations)
    ? db.purchaseRecommendations
    : [];
  if (db.lots) {
    for (const lot of db.lots) {
      if (!lot.status) {
        lot.status = lot.inQuarantine ? 'em_quarentena' : 'disponivel';
      }
    }
  }
  if (db.purchaseRecommendations.length === 0 && db.supplies.length > 0) {
    const forecasts = computeConsumptionForecast(
      db.supplies,
      db.lots,
      db.movements,
      nowIso,
      db.config,
      db.kits,
      db.suppliers,
    );
    db.purchaseRecommendations = buildPurchaseRecommendations(forecasts, [], nowIso);
  }
  return db;
}

export function refreshDbRecommendations(db: ClinicDatabase): void {
  const nowIso = new Date().toISOString();
  const forecasts = computeConsumptionForecast(
    db.supplies,
    db.lots,
    db.movements,
    nowIso,
    db.config,
    db.kits,
    db.suppliers,
  );
  const keptResolved = db.purchaseRecommendations.filter(
    (r) => r.status === 'rejeitada' || r.status === 'convertida_cotacao',
  );
  const active = buildPurchaseRecommendations(forecasts, db.purchaseRecommendations, nowIso);
  db.purchaseRecommendations = [...active, ...keptResolved];
}

export function loadDb(clinicId = DEFAULT_CLINIC_ID): ClinicDatabase {
  const cached = dbCache.get(clinicId);
  if (cached) return cached;

  ensureDataDirs();
  listClinics(); // guarantees default clinic is registered
  const filePath = resolveClinicDbPath(clinicId);

  if (fs.existsSync(filePath)) {
    try {
      const raw = fs.readFileSync(filePath, 'utf8');
      const parsed = migrateLegacyFields(JSON.parse(raw) as ClinicDatabase, clinicId);
      dbCache.set(clinicId, parsed);
      return parsed;
    } catch {
      // Fallback below
    }
  }

  // Backward compatibility: migrate legacy single-file ddv-clinic.json if present
  const legacyFile = path.join(getDataRoot(), 'ddv-clinic.json');
  if (clinicId === DEFAULT_CLINIC_ID && fs.existsSync(legacyFile)) {
    try {
      const raw = fs.readFileSync(legacyFile, 'utf8');
      const parsed = migrateLegacyFields(JSON.parse(raw) as ClinicDatabase, clinicId);
      saveDb(parsed);
      return parsed;
    } catch {
      // Fallback to fresh seed
    }
  }

  if (clinicId === DEFAULT_CLINIC_ID) {
    const seed = createInitialSeed();
    saveDb(seed);
    return seed;
  }

  throw new Error(`Clínica "${clinicId}" não encontrada.`);
}

export function saveDb(db: ClinicDatabase): void {
  ensureDataDirs();
  const clinicId = db.clinicId || DEFAULT_CLINIC_ID;
  dbCache.set(clinicId, db);
  const filePath = resolveClinicDbPath(clinicId);
  const tmpFile = `${filePath}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmpFile, filePath);
}

export function isAccessKeyTaken(rawAccessKey: string): boolean {
  const normalized = normalizeAccessKey(rawAccessKey);
  if (!normalized) return false;
  for (const summary of listClinics()) {
    try {
      const db = loadDb(summary.id);
      if (
        db.accessKeyHash &&
        (verifyPassword(normalized, db.accessKeyHash) ||
          verifyPassword(rawAccessKey.trim(), db.accessKeyHash))
      ) {
        return true;
      }
    } catch {
      // Skip unreadable clinic record
    }
  }
  return false;
}

export function createClinicWorkspace(input: {
  clinicName: string;
  clinicCity: string;
  clinicCnpj?: string;
  accessKey: string;
  ownerName: string;
  ownerEmail: string;
  ownerPassword: string;
  starterTemplate: 'em_branco' | 'modelo_clinico';
  createDemoRoles?: boolean;
}): { summary: ClinicWorkspaceSummary; db: ClinicDatabase } {
  const baseSlug = sanitizeClinicSlug(input.clinicName) || `clinica-${Date.now()}`;
  const existing = listClinics();
  let slug = baseSlug;
  let suffix = 2;
  while (existing.some((c) => c.id === slug)) {
    slug = `${baseSlug.slice(0, 42)}-${suffix++}`;
  }

  const normalizedKey = normalizeAccessKey(input.accessKey);
  const db = createCleanClientSeed({
    clinicId: slug,
    clinicName: input.clinicName,
    clinicCity: input.clinicCity,
    clinicCnpj: input.clinicCnpj,
    accessKeyHash: hashPassword(normalizedKey),
    ownerName: input.ownerName,
    ownerEmail: input.ownerEmail,
    ownerPasswordHash: hashPassword(input.ownerPassword.trim()),
    starterTemplate: input.starterTemplate,
    createDemoRoles: input.createDemoRoles ?? true,
  });

  saveDb(db);

  const summary: ClinicWorkspaceSummary = {
    id: slug,
    clinicName: db.config.clinicName,
    clinicCity: db.config.clinicCity,
    cnpj: db.config.clinicCnpj,
    isDemo: false,
    createdAt: new Date().toISOString(),
  };
  saveRegistry([...existing, summary]);

  return { summary, db };
}

export function toPublicUser(u: StoredUser): PublicUser {
  const { passwordHash: _ignored, ...pub } = u;
  return pub;
}

export function appendAuditLog(
  db: ClinicDatabase,
  actor: { id: string; name: string; role: UserRole },
  action: string,
  entityType: string,
  entityId: string,
  summary: string,
  beforeValue?: string,
  afterValue?: string,
): void {
  db.auditLogs.unshift({
    id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    userId: actor.id,
    userName: actor.name,
    userRole: actor.role,
    action,
    entityType,
    entityId,
    summary,
    beforeValue,
    afterValue,
  });
}
