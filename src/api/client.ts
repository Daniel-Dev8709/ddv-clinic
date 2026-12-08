import type {
  AuditLog,
  ClinicBootstrapPayload,
  ClinicLocation,
  ClinicWorkspaceSummary,
  InventorySession,
  OfflineOperation,
  ProcedureKit,
  PublicUser,
  PurchaseRecommendation,
  QuarantineEntry,
  Quotation,
  ReceiptCondition,
  StockLot,
  StockMovement,
  StockReceipt,
  Supplier,
  Supply,
  SyncLogEntry,
  SystemConfig,
  UserRole,
} from '../shared/types';

export interface AuthStatusResponse {
  demoNeedsSetup: boolean;
  hasEnvAdminOverride: boolean;
}

export interface AuthSessionResponse {
  token: string;
  user: PublicUser;
  clinicId: string;
  clinic?: ClinicWorkspaceSummary;
}

async function requestJson<T>(
  url: string,
  options: RequestInit = {},
  token?: string | null,
): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(url, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Erro HTTP ${res.status}`);
  }
  return data as T;
}

export const api = {
  registerClinic: (payload: {
    clinicName: string;
    clinicCity: string;
    clinicCnpj?: string;
    accessKey: string;
    ownerName: string;
    ownerEmail: string;
    password: string;
    starterTemplate: 'em_branco' | 'modelo_clinico';
    createDemoRoles: boolean;
  }) =>
    requestJson<AuthSessionResponse>('/api/clinics/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  restoreClinic: (payload: {
    clinicId: string;
    clinicName: string;
    clinicCity: string;
    clinicCnpj?: string;
    accessKey: string;
    ownerName: string;
    ownerEmail: string;
    password: string;
    config?: Partial<SystemConfig>;
    supplies?: Supply[];
    lots?: StockLot[];
    kits?: ProcedureKit[];
    locations?: ClinicLocation[];
    suppliers?: Supplier[];
    movements?: StockMovement[];
    receipts?: StockReceipt[];
    quarantine?: QuarantineEntry[];
    quotations?: Quotation[];
    inventories?: InventorySession[];
    auditLogs?: AuditLog[];
  }) =>
    requestJson<AuthSessionResponse>('/api/clinics/restore', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getAuthStatus: () => requestJson<AuthStatusResponse>('/api/auth/status'),

  setupInitialAccess: (password: string, targetEmail: string, clinicId?: string) =>
    requestJson<AuthSessionResponse>('/api/auth/setup', {
      method: 'POST',
      body: JSON.stringify({ password, targetEmail, clinicId }),
    }),

  login: (payload: {
    password: string;
    accessKey?: string;
    profileRole?: UserRole;
    identifier?: string;
    clinicName?: string;
    clinicId?: string;
  }) =>
    requestJson<AuthSessionResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getBootstrap: (token: string) =>
    requestJson<ClinicBootstrapPayload>('/api/bootstrap', {}, token),

  dispenseKit: (
    token: string,
    payload: {
      kitId: string;
      locationId?: string;
      procedureReference?: string;
      overrides?: Array<{
        originalSupplyId: string;
        replacementSupplyId: string;
        quantity: number;
      }>;
      extraItems?: Array<{ supplyId: string; quantity: number }>;
      exceptionJustification?: string;
    },
  ) =>
    requestJson<{ movement: StockMovement; lots: StockLot[] }>(
      '/api/kits/dispense',
      { method: 'POST', body: JSON.stringify(payload) },
      token,
    ),

  addStockEntry: (
    token: string,
    payload: {
      supplyId: string;
      lotNumber: string;
      expiryDate: string;
      unitCost: number;
      requestedQuantity: number;
      receivedQuantity: number;
      damagedQuantity?: number;
      condition?: ReceiptCondition;
      supplierId: string;
      locationId: string;
      invoiceNumber?: string;
      receivedAt?: string;
      pendingInspection?: boolean;
      notes?: string;
    },
  ) =>
    requestJson<{
      lot: StockLot;
      receipt: StockReceipt;
      movement: StockMovement;
      lots: StockLot[];
      receipts: StockReceipt[];
    }>('/api/stock/entry', { method: 'POST', body: JSON.stringify(payload) }, token),

  validateReceipt: (
    token: string,
    receiptId: string,
    payload: {
      action: 'aprovar' | 'bloquear' | 'rejeitar';
      note?: string;
      releaseQuantity?: number;
    },
  ) =>
    requestJson<{ receipt: StockReceipt; lots: StockLot[]; receipts: StockReceipt[] }>(
      `/api/stock/receipts/${receiptId}/validate`,
      { method: 'POST', body: JSON.stringify(payload) },
      token,
    ),

  discardStock: (
    token: string,
    payload: {
      lotId: string;
      quantity: number;
      lossReason: 'vencimento' | 'dano_fisico' | 'contaminacao';
      justification: string;
    },
  ) =>
    requestJson<{ movement: StockMovement; lots: StockLot[] }>(
      '/api/stock/discard',
      { method: 'POST', body: JSON.stringify(payload) },
      token,
    ),

  returnToQuarantineOrStock: (
    token: string,
    payload: {
      lotId: string;
      quantity: number;
      initialStatus?: 'pendente_avaliacao' | 'em_quarentena' | 'bloqueado';
      integrityOk?: boolean;
      conditionAssessment?: string;
      reason: string;
      originMovementId?: string;
      originLabel?: string;
      notes?: string;
    },
  ) =>
    requestJson<{
      mode: string;
      entry: QuarantineEntry;
      lots: StockLot[];
      quarantine: QuarantineEntry[];
    }>('/api/quarantine/return', { method: 'POST', body: JSON.stringify(payload) }, token),

  resolveQuarantine: (
    token: string,
    id: string,
    action:
      | 'aprovar_reintegracao'
      | 'bloquear'
      | 'quarentenar'
      | 'rejeitar',
    note: string,
  ) =>
    requestJson<{ entry: QuarantineEntry; lots: StockLot[]; quarantine: QuarantineEntry[] }>(
      `/api/quarantine/${id}/resolve`,
      { method: 'POST', body: JSON.stringify({ action, note }) },
      token,
    ),

  submitInventory: (
    token: string,
    payload: {
      locationId: string;
      categoryFilter?: string;
      counts: Array<{
        lotId: string;
        countedQuantity: number;
        itemCondition?: 'ok' | 'vencido' | 'nao_localizado' | 'nao_cadastrado';
        notes?: string;
      }>;
      justification: string;
      unregisteredFindings?: string;
    },
  ) =>
    requestJson<{ session: InventorySession; inventories: InventorySession[] }>(
      '/api/inventories',
      { method: 'POST', body: JSON.stringify(payload) },
      token,
    ),

  decideInventory: (
    token: string,
    id: string,
    decision: 'aprovado' | 'rejeitado',
    reviewNote: string,
  ) =>
    requestJson<{
      session: InventorySession;
      inventories: InventorySession[];
      lots: StockLot[];
      auditLogs: AuditLog[];
    }>(
      `/api/inventories/${id}/decide`,
      { method: 'POST', body: JSON.stringify({ decision, reviewNote }) },
      token,
    ),

  decideRecommendation: (
    token: string,
    id: string,
    payload: {
      decision: 'aprovada' | 'rejeitada' | 'converter_cotacao';
      approvedQuantity?: number;
      reviewNote?: string;
    },
  ) =>
    requestJson<{
      recommendation: PurchaseRecommendation;
      quotation?: Quotation;
      purchaseRecommendations: PurchaseRecommendation[];
      quotations: Quotation[];
    }>(`/api/recommendations/${id}/decide`, { method: 'POST', body: JSON.stringify(payload) }, token),

  createQuotation: (
    token: string,
    payload: {
      supplyId: string;
      requestedQuantity: number;
      proposals: Array<{
        supplierId: string;
        offeredQuantity?: number;
        unitPrice: number;
        additionalCosts?: number;
        leadTimeHours: number;
        quoteValidUntil?: string;
        paymentTerms?: string;
        available?: boolean;
        notes?: string;
      }>;
      selectedIndex: number;
      selectionJustification?: string;
    },
  ) =>
    requestJson<{ quotation: Quotation; quotations: Quotation[] }>(
      '/api/quotations',
      { method: 'POST', body: JSON.stringify(payload) },
      token,
    ),

  decideQuotation: (
    token: string,
    id: string,
    decision: 'aprovada' | 'rejeitada',
    note: string,
    selectedProposalId?: string,
  ) =>
    requestJson<{ quotation: Quotation; quotations: Quotation[]; auditLogs: AuditLog[] }>(
      `/api/quotations/${id}/decide`,
      { method: 'POST', body: JSON.stringify({ decision, note, selectedProposalId }) },
      token,
    ),

  receiveQuotation: (
    token: string,
    id: string,
    payload: { lotNumber: string; expiryDate: string; locationId: string; invoiceNumber?: string },
  ) =>
    requestJson<{
      quotation: Quotation;
      lot: StockLot;
      lots: StockLot[];
      quotations: Quotation[];
    }>(`/api/quotations/${id}/receive`, { method: 'POST', body: JSON.stringify(payload) }, token),

  syncOfflineBatch: (token: string, operations: OfflineOperation[]) =>
    requestJson<{
      results: Array<{
        clientOperationId: string;
        status: 'synced' | 'already_synced' | 'conflict' | 'rejected';
        message: string;
        conflictDetails?: string;
      }>;
      syncLogs: SyncLogEntry[];
      lots: StockLot[];
      movements: StockMovement[];
      inventories: InventorySession[];
      quarantine: QuarantineEntry[];
    }>('/api/sync/batch', { method: 'POST', body: JSON.stringify({ operations }) }, token),

  createUser: (
    token: string,
    payload: {
      name: string;
      email: string;
      role: UserRole;
      title: string;
      password: string;
    },
  ) =>
    requestJson<{ user: PublicUser; users: PublicUser[] }>(
      '/api/users',
      { method: 'POST', body: JSON.stringify(payload) },
      token,
    ),

  updateUser: (
    token: string,
    id: string,
    payload: { active?: boolean; role?: UserRole; title?: string; newPassword?: string },
  ) =>
    requestJson<{ user: PublicUser; users: PublicUser[] }>(
      `/api/users/${id}`,
      { method: 'PATCH', body: JSON.stringify(payload) },
      token,
    ),

  createSupply: (
    token: string,
    payload: {
      code: string;
      name: string;
      category: string;
      unit: string;
      minStock: number;
      dailyAvgProvisional: number;
    },
  ) =>
    requestJson<{ supply: Supply; supplies: Supply[] }>(
      '/api/supplies',
      { method: 'POST', body: JSON.stringify(payload) },
      token,
    ),

  deleteSupply: (token: string, supplyId: string) =>
    requestJson<{ removedId: string; supplies: Supply[]; lots: StockLot[] }>(
      `/api/supplies/${encodeURIComponent(supplyId)}`,
      { method: 'DELETE' },
      token,
    ),

  createSupplier: (
    token: string,
    payload: {
      name: string;
      cnpj?: string;
      contactEmail?: string;
      phone?: string;
      avgLeadTimeHours?: number;
    },
  ) =>
    requestJson<{ supplier: Supplier; suppliers: Supplier[] }>(
      '/api/suppliers',
      { method: 'POST', body: JSON.stringify(payload) },
      token,
    ),

  createKit: (
    token: string,
    payload: {
      name: string;
      category: string;
      description: string;
      items: Array<{ supplyId: string; quantity: number; allowedReplacementSupplyIds?: string[] }>;
    },
  ) =>
    requestJson<{ kit: ProcedureKit; kits: ProcedureKit[] }>(
      '/api/kits',
      { method: 'POST', body: JSON.stringify(payload) },
      token,
    ),

  toggleKitActive: (token: string, kitId: string, active: boolean) =>
    requestJson<{ kit: ProcedureKit; kits: ProcedureKit[] }>(
      `/api/kits/${kitId}`,
      { method: 'PATCH', body: JSON.stringify({ active }) },
      token,
    ),

  deleteKit: (token: string, kitId: string) =>
    requestJson<{ removedId: string; kits: ProcedureKit[] }>(
      `/api/kits/${encodeURIComponent(kitId)}`,
      { method: 'DELETE' },
      token,
    ),

  createLocation: (
    token: string,
    payload: { name: string; type: 'almoxarifado' | 'consultorio' | 'procedimentos' },
  ) =>
    requestJson<{ location: ClinicLocation; locations: ClinicLocation[] }>(
      '/api/locations',
      { method: 'POST', body: JSON.stringify(payload) },
      token,
    ),

  importCsv: (token: string, csvText: string) =>
    requestJson<{
      importedCount: number;
      errors: Array<{ lineNumber: number; message: string }>;
      supplies: Supply[];
      lots: StockLot[];
    }>('/api/import/csv', { method: 'POST', body: JSON.stringify({ csvText }) }, token),

  updateConfig: (token: string, payload: Partial<SystemConfig>) =>
    requestJson<{ config: SystemConfig; auditLogs: AuditLog[] }>(
      '/api/config',
      { method: 'PATCH', body: JSON.stringify(payload) },
      token,
    ),
};
