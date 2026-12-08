export type UserRole = 'operacao' | 'gestor' | 'manutencao';

export type ExpiryRiskLevel = 'normal' | 'atencao' | 'critico' | 'vencido';

export type LotStatus =
  | 'disponivel'
  | 'pendente_conferencia'
  | 'bloqueado'
  | 'em_quarentena';

export interface ClinicWorkspaceSummary {
  id: string;
  clinicName: string;
  clinicCity: string;
  cnpj?: string;
  isDemo: boolean;
  createdAt: string;
}

export interface PublicUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  title: string;
  active: boolean;
  lastLoginAt?: string;
}

export interface ClinicLocation {
  id: string;
  name: string;
  type: 'almoxarifado' | 'consultorio' | 'procedimentos';
  active: boolean;
}

export interface Supplier {
  id: string;
  name: string;
  cnpj: string;
  contactEmail: string;
  phone: string;
  avgLeadTimeHours: number;
}

export interface Supply {
  id: string;
  code: string;
  name: string;
  category: string;
  unit: string;
  minStock: number;
  dailyAvgProvisional: number;
  createdAt: string;
}

export interface StockLot {
  id: string;
  supplyId: string;
  lotNumber: string;
  expiryDate: string; // YYYY-MM-DD
  quantity: number;
  unitCost: number;
  supplierId: string;
  locationId: string;
  inQuarantine: boolean;
  status?: LotStatus;
  blockedReason?: string;
  quarantineReason?: string;
  invoiceNumber?: string;
  createdAt: string;
}

export interface KitItem {
  supplyId: string;
  quantity: number;
  allowedReplacementSupplyIds?: string[];
}

export interface ProcedureKit {
  id: string;
  name: string;
  category: string;
  description: string;
  items: KitItem[];
  active: boolean;
}

export interface MovementItemDetail {
  supplyId: string;
  supplyName: string;
  lotId: string;
  lotNumber: string;
  quantity: number;
  unitCost: number;
  previousBalance?: number;
  newBalance?: number;
  isExceptionE03?: boolean;
  exceptionType?: 'adicionado' | 'substituido';
  replacedSupplyName?: string;
}

export type MovementType =
  | 'entrada'
  | 'baixa_kit'
  | 'baixa_avulsa'
  | 'devolucao_estoque'
  | 'quarentena_entrada'
  | 'quarentena_liberacao'
  | 'descarte_perda'
  | 'ajuste_inventario';

export interface StockMovement {
  id: string;
  type: MovementType;
  timestamp: string;
  userId: string;
  userName: string;
  userRole: UserRole;
  kitId?: string;
  kitName?: string;
  procedureReference?: string;
  locationId?: string;
  origin?: string;
  status?: 'concluido' | 'pendente_validacao' | 'bloqueado' | 'rejeitado';
  approvedBy?: string;
  items: MovementItemDetail[];
  totalValue: number;
  justification?: string;
  lossReason?: 'vencimento' | 'dano_fisico' | 'contaminacao';
}

export type ReceiptCondition =
  | 'integra'
  | 'parcial'
  | 'divergente'
  | 'danificada'
  | 'nao_solicitado'
  | 'lote_sem_identificacao';

export type ReceiptStatus =
  | 'pendente_conferencia'
  | 'validada'
  | 'bloqueada'
  | 'rejeitada';

export interface StockReceipt {
  id: string;
  code: string;
  supplierId: string;
  supplierName: string;
  supplyId: string;
  supplyName: string;
  lotId?: string;
  lotNumber: string;
  expiryDate: string;
  locationId: string;
  invoiceNumber?: string;
  receivedAt: string;
  receivedBy: string;
  requestedQuantity: number;
  receivedQuantity: number;
  damagedQuantity: number;
  unitCost: number;
  condition: ReceiptCondition;
  divergenceSummary?: string;
  status: ReceiptStatus;
  notes?: string;
  validatedBy?: string;
  validatedAt?: string;
  validationNote?: string;
}

export type ReturnWorkflowStatus =
  | 'pendente_avaliacao'
  | 'aprovado_reintegracao'
  | 'bloqueado'
  | 'em_quarentena'
  | 'rejeitado_reutilizacao'
  | 'reintegrado'
  | 'descartado';

export interface QuarantineEntry {
  id: string;
  supplyId: string;
  supplyName: string;
  lotId: string;
  lotNumber: string;
  expiryDate: string;
  quantity: number;
  unitCost: number;
  locationId: string;
  reason: string;
  originMovementId?: string;
  originLabel?: string;
  isReturn?: boolean;
  conditionAssessment?: string;
  notes?: string;
  reportedBy: string;
  reportedAt: string;
  status: ReturnWorkflowStatus;
  resolvedBy?: string;
  resolvedAt?: string;
  resolutionNote?: string;
}

export interface SupplierProposal {
  id: string;
  supplierId: string;
  supplierName: string;
  offeredQuantity?: number;
  unitPrice: number;
  additionalCosts?: number;
  totalValue: number;
  leadTimeHours: number;
  quoteValidUntil?: string;
  paymentTerms?: string;
  receivedAt?: string;
  available: boolean;
  notes?: string;
}

export type QuotationStatus =
  | 'em_cotacao'
  | 'aguardando_aprovacao'
  | 'aprovada'
  | 'rejeitada'
  | 'recebida';

export interface Quotation {
  id: string;
  code: string;
  supplyId: string;
  supplyName: string;
  requestedQuantity: number;
  deadlineHours: number;
  createdAt: string;
  createdBy: string;
  proposals: SupplierProposal[];
  selectedProposalId?: string;
  selectionJustification?: string;
  sourceRecommendationId?: string;
  totalValue: number;
  requiresManagerApproval: boolean;
  status: QuotationStatus;
  approvedBy?: string;
  approvedAt?: string;
  decisionNote?: string;
}

export interface InventoryCountLine {
  supplyId: string;
  supplyName: string;
  lotId: string;
  lotNumber: string;
  locationId: string;
  systemQuantity: number;
  countedQuantity: number;
  divergence: number;
  unitCost: number;
  divergenceValue: number;
  itemCondition?: 'ok' | 'vencido' | 'nao_localizado' | 'nao_cadastrado';
  notes?: string;
}

export type InventoryStatus = 'aguardando_aprovacao' | 'aprovado' | 'rejeitado';

export interface InventorySession {
  id: string;
  code: string;
  areaName: string;
  locationId: string;
  categoryFilter?: string;
  createdAt: string;
  countedBy: string;
  lines: InventoryCountLine[];
  totalDivergenceValue: number;
  justification: string;
  unregisteredFindings?: string;
  status: InventoryStatus;
  reviewedBy?: string;
  reviewedAt?: string;
  reviewNote?: string;
}

export type PurchaseRecommendationStatus =
  | 'pendente_revisao'
  | 'aprovada'
  | 'rejeitada'
  | 'convertida_cotacao';

export interface PurchaseRecommendation {
  id: string;
  supplyId: string;
  supplyCode: string;
  supplyName: string;
  unit: string;
  currentValidStock: number;
  minStock: number;
  dailyBurnRate: number;
  consumptionFrequencyDays: number;
  trend: 'crescente' | 'estavel' | 'decrescente' | 'insuficiente';
  confidence: 'insuficiente' | 'moderada' | 'alta';
  confidenceReason: string;
  daysUntilStockout: number | null;
  leadTimeHours: number;
  kitDemandCount: number;
  suggestedQuantity: number;
  approvedQuantity?: number;
  urgency: 'critico' | 'atencao' | 'normal';
  justificationSummary: string;
  status: PurchaseRecommendationStatus;
  reviewedBy?: string;
  reviewedAt?: string;
  reviewNote?: string;
  quotationId?: string;
  generatedAt: string;
}

export type OfflineOperationType =
  | 'baixa_kit'
  | 'devolucao_sobra'
  | 'contagem_inventario';

export type OfflineSyncStatus =
  | 'aguardando_sincronizacao'
  | 'sincronizando'
  | 'sincronizado'
  | 'conflito_revisao'
  | 'rejeitado';

export interface OfflineOperation {
  clientOperationId: string;
  clinicId: string;
  type: OfflineOperationType;
  label: string;
  createdAt: string;
  userId: string;
  userName: string;
  payload: Record<string, unknown>;
  syncStatus: OfflineSyncStatus;
  serverMessage?: string;
  conflictDetails?: string;
  syncedAt?: string;
}

export interface SyncLogEntry {
  id: string;
  clientOperationId: string;
  type: OfflineOperationType;
  timestamp: string;
  userId: string;
  userName: string;
  outcome: 'sincronizado' | 'duplicidade_bloqueada' | 'conflito_estoque' | 'rejeitado';
  summary: string;
}

export interface AuditLog {
  id: string;
  timestamp: string;
  userId: string;
  userName: string;
  userRole: UserRole;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  beforeValue?: string;
  afterValue?: string;
}

export interface SystemConfig {
  clinicName: string;
  clinicCity: string;
  clinicCnpj?: string;
  approvalThreshold: number; // RN13 default 1000
  warningDays: number; // Atenção default 30 (8..30)
  criticalDays: number; // Crítico default 7 (1..7)
  quotationSlaHours: number; // RN23 default 48
}

export interface BusinessRuleDef {
  code: string;
  title: string;
  description: string;
  condition: string;
  expectedBehavior: string;
  relatedFeatures: string[];
}

export interface FunctionalRequirementDef {
  code: string;
  title: string;
  category: string;
  description: string;
  status: 'implementado';
  relatedRules: string[];
}

export interface ClinicBootstrapPayload {
  clinicId: string;
  user: PublicUser;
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
  syncLogs: SyncLogEntry[];
  auditLogs: AuditLog[];
  users?: PublicUser[]; // Visible to manutencao
}
