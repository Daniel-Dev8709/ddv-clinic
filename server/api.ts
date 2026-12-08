import express, { type NextFunction, type Request, type Response } from 'express';
import {
  classifyExpiryRisk,
  compareQuotationProposals,
  evaluateQuotationThreshold,
  parseAndValidateCsvImport,
  selectFefoLots,
  validateE03Substitution,
} from '../src/shared/clinicRules.ts';
import type {
  ClinicBootstrapPayload,
  InventoryCountLine,
  MovementItemDetail,
  OfflineOperation,
  PublicUser,
  QuarantineEntry,
  Quotation,
  ReceiptCondition,
  ReturnWorkflowStatus,
  StockLot,
  StockReceipt,
  SupplierProposal,
  UserRole,
} from '../src/shared/types.ts';
import {
  createSessionToken,
  hashPassword,
  isValidAccessKeyHandle,
  normalizeAccessKey,
  verifyPassword,
  verifySessionToken,
} from './auth.ts';
import {
  appendAuditLog,
  type ClinicDatabase,
  createClinicWorkspace,
  DEFAULT_CLINIC_ID,
  isAccessKeyTaken,
  listClinics,
  loadDb,
  refreshDbRecommendations,
  saveDb,
  toPublicUser,
} from './store.ts';

interface AuthenticatedRequest extends Request {
  authUser?: PublicUser;
  clinicId?: string;
}

function getEnvAdminOverride(): string | null {
  const val = process.env.CLINIC_ADMIN_PASSCODE;
  return val && val.trim().length > 0 ? val.trim() : null;
}

function isSetupNeeded(clinicId = DEFAULT_CLINIC_ID): boolean {
  const db = loadDb(clinicId);
  return db.users.every((u) => !u.passwordHash);
}

function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Sessão não autenticada. Faça login para continuar.' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  const payload = verifySessionToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Sessão expirada ou inválida. Faça login novamente.' });
    return;
  }
  try {
    const db = loadDb(payload.clinicId);
    const user = db.users.find((u) => u.id === payload.userId);
    if (!user || !user.active) {
      res.status(401).json({ error: 'Usuário inativo ou não encontrado.' });
      return;
    }
    req.authUser = toPublicUser(user);
    req.clinicId = db.clinicId;
    next();
  } catch {
    res.status(401).json({ error: 'Clínica da sessão não encontrada.' });
  }
}

function requireRole(...allowedRoles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Não autenticado.' });
      return;
    }
    if (!allowedRoles.includes(req.authUser.role)) {
      res.status(403).json({
        error: 'Acesso negado: seu perfil não possui permissão para esta operação.',
      });
      return;
    }
    next();
  };
}

// --- REUSABLE DOMAIN EXECUTORS (used by both live routes & RF13 offline sync) ---

export function executeKitDispense(
  db: ClinicDatabase,
  actor: PublicUser,
  body: {
    kitId?: string;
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
  originLabel = 'Baixa por Kit',
):
  | { ok: true; movement: ClinicDatabase['movements'][number] }
  | { ok: false; status: number; error: string; errorCode?: string } {
  const { kitId, locationId, procedureReference, overrides, extraItems, exceptionJustification } =
    body;

  const kit = db.kits.find((k) => k.id === kitId && k.active);
  if (!kit) {
    return { ok: false, status: 404, error: 'Kit de procedimento não encontrado ou inativo.' };
  }

  const hasE03Changes =
    (Array.isArray(overrides) && overrides.length > 0) ||
    (Array.isArray(extraItems) && extraItems.length > 0);

  if (hasE03Changes && (!exceptionJustification || exceptionJustification.trim().length < 5)) {
    return {
      ok: false,
      status: 400,
      error:
        'Exceção E03 exige justificativa descritiva (mínimo 5 caracteres) para alteração pontual no kit.',
    };
  }

  const nowIso = new Date().toISOString();
  const overrideMap = new Map((overrides || []).map((o) => [o.originalSupplyId, o]));

  interface PlannedConsumption {
    supplyId: string;
    quantity: number;
    isExceptionE03: boolean;
    exceptionType?: 'adicionado' | 'substituido';
    replacedSupplyName?: string;
  }

  const planned: PlannedConsumption[] = [];

  for (const item of kit.items) {
    const sub = overrideMap.get(item.supplyId);
    if (sub) {
      const origSupply = db.supplies.find((s) => s.id === item.supplyId);
      const repSupply = db.supplies.find((s) => s.id === sub.replacementSupplyId);
      if (!origSupply || !repSupply) {
        return { ok: false, status: 400, error: 'Insumo de substituição E03 inválido.' };
      }
      const subCheck = validateE03Substitution(origSupply, repSupply, item);
      if (!subCheck.authorized) {
        return {
          ok: false,
          status: 400,
          error: subCheck.reason || 'Substituição E03 não autorizada.',
          errorCode: 'E03_SUBSTITUICAO_NAO_AUTORIZADA',
        };
      }
      planned.push({
        supplyId: sub.replacementSupplyId,
        quantity: Math.max(1, Number(sub.quantity) || item.quantity),
        isExceptionE03: true,
        exceptionType: 'substituido',
        replacedSupplyName: origSupply.name,
      });
    } else {
      planned.push({
        supplyId: item.supplyId,
        quantity: item.quantity,
        isExceptionE03: false,
      });
    }
  }

  for (const extra of extraItems || []) {
    if (extra.quantity > 0) {
      planned.push({
        supplyId: extra.supplyId,
        quantity: Number(extra.quantity),
        isExceptionE03: true,
        exceptionType: 'adicionado',
      });
    }
  }

  const resolvedAllocations: Array<{
    plan: PlannedConsumption;
    supplyName: string;
    allocations: ReturnType<typeof selectFefoLots>['allocations'];
  }> = [];

  // Prevent over-allocating same lot across duplicate lines
  const virtualLots: StockLot[] = db.lots.map((l) => ({ ...l }));

  for (const plan of planned) {
    const supply = db.supplies.find((s) => s.id === plan.supplyId);
    if (!supply) {
      return { ok: false, status: 400, error: `Insumo ${plan.supplyId} não encontrado no catálogo.` };
    }
    const fefo = selectFefoLots(
      virtualLots,
      plan.supplyId,
      plan.quantity,
      nowIso,
      locationId,
      db.config,
    );
    if (fefo.errorCode !== 'OK') {
      return {
        ok: false,
        status: 409,
        error: `${supply.name}: ${fefo.errorMessage}`,
        errorCode: fefo.errorCode,
      };
    }
    for (const alloc of fefo.allocations) {
      const vLot = virtualLots.find((l) => l.id === alloc.lot.id);
      if (vLot) vLot.quantity -= alloc.takeQuantity;
    }
    resolvedAllocations.push({
      plan,
      supplyName: supply.name,
      allocations: fefo.allocations,
    });
  }

  const movementItems: MovementItemDetail[] = [];
  let totalValue = 0;

  for (const entry of resolvedAllocations) {
    for (const alloc of entry.allocations) {
      const lotRef = db.lots.find((l) => l.id === alloc.lot.id)!;
      const prevBal = lotRef.quantity;
      lotRef.quantity -= alloc.takeQuantity;
      const lineCost = alloc.takeQuantity * lotRef.unitCost;
      totalValue += lineCost;
      movementItems.push({
        supplyId: entry.plan.supplyId,
        supplyName: entry.supplyName,
        lotId: lotRef.id,
        lotNumber: lotRef.lotNumber,
        quantity: alloc.takeQuantity,
        unitCost: lotRef.unitCost,
        previousBalance: prevBal,
        newBalance: lotRef.quantity,
        isExceptionE03: entry.plan.isExceptionE03,
        exceptionType: entry.plan.exceptionType,
        replacedSupplyName: entry.plan.replacedSupplyName,
      });
    }
  }

  const movementId = `mov-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
  const movement: ClinicDatabase['movements'][number] = {
    id: movementId,
    type: 'baixa_kit',
    timestamp: nowIso,
    userId: actor.id,
    userName: actor.name,
    userRole: actor.role,
    kitId: kit.id,
    kitName: kit.name,
    procedureReference: procedureReference?.trim() || `${kit.category} · Padrão`,
    locationId: locationId || db.locations[0]?.id || 'loc-central',
    origin: originLabel,
    status: 'concluido',
    items: movementItems,
    totalValue: Math.round(totalValue * 100) / 100,
    justification: hasE03Changes ? exceptionJustification?.trim() : undefined,
  };

  db.movements.unshift(movement);
  appendAuditLog(
    db,
    actor,
    hasE03Changes ? 'BAIXA_KIT_EXCECAO_E03' : 'BAIXA_KIT_FEFO',
    'movement',
    movementId,
    `${originLabel} — ${kit.name} (${movementItems.length} lote(s) FEFO, total R$ ${movement.totalValue.toFixed(2)}).${hasE03Changes ? ` Exceção E03: ${exceptionJustification?.trim()}` : ''}`,
  );
  refreshDbRecommendations(db);

  return { ok: true, movement };
}

export function executeReturnRegistration(
  db: ClinicDatabase,
  actor: PublicUser,
  body: {
    lotId?: string;
    quantity?: number;
    initialStatus?: 'pendente_avaliacao' | 'em_quarentena' | 'bloqueado';
    integrityOk?: boolean;
    conditionAssessment?: string;
    reason?: string;
    originMovementId?: string;
    originLabel?: string;
    notes?: string;
  },
):
  | { ok: true; entry: QuarantineEntry }
  | { ok: false; status: number; error: string } {
  const {
    lotId,
    quantity,
    initialStatus,
    integrityOk,
    conditionAssessment,
    reason,
    originMovementId,
    originLabel,
    notes,
  } = body;

  const lot = db.lots.find((l) => l.id === lotId);
  if (!lot) {
    return { ok: false, status: 404, error: 'Lote de origem não encontrado.' };
  }
  const qtyNum = Number(quantity);
  if (!Number.isFinite(qtyNum) || qtyNum <= 0) {
    return { ok: false, status: 400, error: 'Quantidade devolvida deve ser maior que zero.' };
  }
  if (!reason || reason.trim().length < 5) {
    return {
      ok: false,
      status: 400,
      error: 'Informe o motivo detalhado da devolução (mínimo 5 caracteres).',
    };
  }

  const supply = db.supplies.find((s) => s.id === lot.supplyId);
  const nowIso = new Date().toISOString();
  const risk = classifyExpiryRisk(lot.expiryDate, nowIso, db.config);

  // §1.3 strict rule: NEVER return returned items directly into available stock.
  // Expired or questionable items enter em_quarentena / bloqueado; intact returns enter pendente_avaliacao.
  let assignedStatus: ReturnWorkflowStatus = 'pendente_avaliacao';
  if (risk.level === 'vencido' || initialStatus === 'bloqueado') {
    assignedStatus = 'bloqueado';
  } else if (initialStatus === 'em_quarentena' || integrityOk === false) {
    assignedStatus = 'em_quarentena';
  }

  const entry: QuarantineEntry = {
    id: `dev-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    supplyId: lot.supplyId,
    supplyName: supply?.name || lot.supplyId,
    lotId: lot.id,
    lotNumber: lot.lotNumber,
    expiryDate: lot.expiryDate,
    quantity: qtyNum,
    unitCost: lot.unitCost,
    locationId: lot.locationId,
    reason: reason.trim(),
    originMovementId,
    originLabel: originLabel?.trim() || 'Devolução pós-procedimento / kit',
    isReturn: true,
    conditionAssessment:
      conditionAssessment?.trim() ||
      (assignedStatus === 'pendente_avaliacao'
        ? 'Embalagem aparentemente íntegra — aguardando validação para reintegração.'
        : 'Avaliação sanitária restritiva — em quarentena/bloqueio.'),
    notes: notes?.trim(),
    reportedBy: actor.name,
    reportedAt: nowIso,
    status: assignedStatus,
  };
  db.quarantine.unshift(entry);

  db.movements.unshift({
    id: `mov-${Date.now()}-dev`,
    type: 'quarentena_entrada',
    timestamp: nowIso,
    userId: actor.id,
    userName: actor.name,
    userRole: actor.role,
    locationId: lot.locationId,
    origin: 'Devolução de Sobra (Sem retorno automático)',
    status: 'pendente_validacao',
    items: [
      {
        supplyId: lot.supplyId,
        supplyName: supply?.name || lot.supplyId,
        lotId: lot.id,
        lotNumber: lot.lotNumber,
        quantity: qtyNum,
        unitCost: lot.unitCost,
        previousBalance: lot.quantity,
        newBalance: lot.quantity, // Stock does NOT increment until evaluated/approved!
      },
    ],
    totalValue: Math.round(qtyNum * lot.unitCost * 100) / 100,
    justification: reason.trim(),
  });

  appendAuditLog(
    db,
    actor,
    'DEVOLUCAO_REGISTRADA_RN24',
    'quarantine',
    entry.id,
    `Devolução de ${qtyNum} un. de ${entry.supplyName} (${entry.lotNumber}) registrada em "${assignedStatus}" sem retorno automático ao saldo disponível.`,
    String(lot.quantity),
    String(lot.quantity),
  );

  return { ok: true, entry };
}

export function executeInventorySubmission(
  db: ClinicDatabase,
  actor: PublicUser,
  body: {
    locationId?: string;
    categoryFilter?: string;
    counts?: Array<{
      lotId: string;
      countedQuantity: number;
      itemCondition?: 'ok' | 'vencido' | 'nao_localizado' | 'nao_cadastrado';
      notes?: string;
    }>;
    justification?: string;
    unregisteredFindings?: string;
  },
):
  | { ok: true; session: ClinicDatabase['inventories'][number] }
  | { ok: false; status: number; error: string } {
  const { locationId, categoryFilter, counts, justification, unregisteredFindings } = body;
  const loc = db.locations.find((l) => l.id === locationId);
  if (!loc) {
    return { ok: false, status: 400, error: 'Selecione um local de estoque válido.' };
  }
  if (!Array.isArray(counts) || counts.length === 0) {
    return { ok: false, status: 400, error: 'Informe a contagem de pelo menos um lote.' };
  }

  const lines: InventoryCountLine[] = [];
  let totalDivergenceValue = 0;

  for (const c of counts) {
    const lot = db.lots.find((l) => l.id === c.lotId);
    if (!lot) continue;
    const supply = db.supplies.find((s) => s.id === lot.supplyId);
    const counted = Math.max(0, Number(c.countedQuantity));
    const divergence = counted - lot.quantity;
    const divVal = Math.round(divergence * lot.unitCost * 100) / 100;
    totalDivergenceValue += divVal;
    lines.push({
      supplyId: lot.supplyId,
      supplyName: supply?.name || lot.supplyId,
      lotId: lot.id,
      lotNumber: lot.lotNumber,
      locationId: lot.locationId,
      systemQuantity: lot.quantity,
      countedQuantity: counted,
      divergence,
      unitCost: lot.unitCost,
      divergenceValue: divVal,
      itemCondition: c.itemCondition || 'ok',
      notes: c.notes?.trim(),
    });
  }

  if (lines.length === 0) {
    return { ok: false, status: 400, error: 'Nenhum lote válido encontrado para conferência.' };
  }

  const hasDivergence = lines.some((l) => l.divergence !== 0) || Boolean(unregisteredFindings?.trim());
  if (hasDivergence && (!justification || justification.trim().length < 5)) {
    return {
      ok: false,
      status: 400,
      error:
        'RN25: Divergências físicas exigem justificativa textual obrigatória antes de enviar para aprovação.',
    };
  }

  const codeNum = db.inventories.length + 1;
  const session: ClinicDatabase['inventories'][number] = {
    id: `inv-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    code: `INV-${String(codeNum).padStart(2, '0')}`,
    areaName: categoryFilter && categoryFilter !== 'all' ? `${loc.name} · ${categoryFilter}` : loc.name,
    locationId: loc.id,
    categoryFilter: categoryFilter || 'all',
    createdAt: new Date().toISOString(),
    countedBy: actor.name,
    lines,
    totalDivergenceValue: Math.round(totalDivergenceValue * 100) / 100,
    justification: justification?.trim() || 'Conferência sem divergências.',
    unregisteredFindings: unregisteredFindings?.trim() || undefined,
    status: hasDivergence ? 'aguardando_aprovacao' : 'aprovado',
    reviewedBy: hasDivergence ? undefined : 'Sem divergência (Auto)',
    reviewedAt: hasDivergence ? undefined : new Date().toISOString(),
  };

  db.inventories.unshift(session);
  appendAuditLog(
    db,
    actor,
    'INVENTARIO_SUBMETIDO',
    'inventory',
    session.id,
    `Sessão ${session.code} (${session.areaName}) registrada por ${actor.name}. Impacto: R$ ${session.totalDivergenceValue.toFixed(2)}.`,
    undefined,
    session.status,
  );

  return { ok: true, session };
}

export function createApiApp(): express.Express {
  const app = express();
  app.use(express.json({ limit: '3mb' }));

  // --- MULTI-CLINIC ONBOARDING & AUTH ---
  // Protected: never expose other registered clinics to unauthenticated users
  app.get('/api/clinics', requireAuth, (req: AuthenticatedRequest, res) => {
    const own = listClinics().filter((c) => c.id === req.clinicId);
    res.json({ clinics: own });
  });

  app.post('/api/clinics/register', (req, res) => {
    const {
      clinicName,
      clinicCity,
      clinicCnpj,
      accessKey,
      ownerName,
      ownerEmail,
      password,
      starterTemplate,
      createDemoRoles,
    } = req.body as {
      clinicName?: string;
      clinicCity?: string;
      clinicCnpj?: string;
      accessKey?: string;
      ownerName?: string;
      ownerEmail?: string;
      password?: string;
      starterTemplate?: 'em_branco' | 'modelo_clinico';
      createDemoRoles?: boolean;
    };

    if (!clinicName || clinicName.trim().length < 3) {
      res.status(400).json({ error: 'Informe o nome da clínica (mínimo 3 caracteres).' });
      return;
    }
    if (!clinicCity || clinicCity.trim().length < 2) {
      res.status(400).json({ error: 'Informe a cidade / unidade da clínica.' });
      return;
    }
    const normalizedKey = typeof accessKey === 'string' ? normalizeAccessKey(accessKey) : '';
    if (!isValidAccessKeyHandle(normalizedKey)) {
      res.status(400).json({
        error:
          'Crie uma chave de acesso única com 4 a 32 caracteres (apenas letras, números, hífen, ponto ou underline).',
      });
      return;
    }
    if (isAccessKeyTaken(normalizedKey)) {
      res.status(409).json({
        error:
          'Esta chave de acesso já está em uso por outra clínica. Escolha outra chave exclusiva.',
      });
      return;
    }
    if (!ownerName || !ownerEmail || !password || password.trim().length < 4) {
      res.status(400).json({
        error: 'Informe nome do responsável, e-mail e senha de acesso (mínimo 4 caracteres).',
      });
      return;
    }

    const template = starterTemplate === 'em_branco' ? 'em_branco' : 'modelo_clinico';
    const { summary, db } = createClinicWorkspace({
      clinicName,
      clinicCity,
      clinicCnpj,
      accessKey: normalizedKey,
      ownerName,
      ownerEmail,
      ownerPassword: password,
      starterTemplate: template,
      createDemoRoles: createDemoRoles !== false,
    });

    const owner = db.users[0];
    const token = createSessionToken(owner.id, owner.role, db.clinicId);
    res.json({
      clinic: summary,
      token,
      user: toPublicUser(owner),
      clinicId: db.clinicId,
    });
  });

  app.post('/api/clinics/restore', (req, res) => {
    const body = req.body as {
      clinicId?: string;
      clinicName?: string;
      clinicCity?: string;
      clinicCnpj?: string;
      accessKey?: string;
      ownerName?: string;
      ownerEmail?: string;
      password?: string;
      config?: Partial<ClinicDatabase['config']>;
      supplies?: ClinicDatabase['supplies'];
      lots?: ClinicDatabase['lots'];
      kits?: ClinicDatabase['kits'];
      locations?: ClinicDatabase['locations'];
      suppliers?: ClinicDatabase['suppliers'];
      movements?: ClinicDatabase['movements'];
      receipts?: ClinicDatabase['receipts'];
      quarantine?: ClinicDatabase['quarantine'];
      quotations?: ClinicDatabase['quotations'];
      inventories?: ClinicDatabase['inventories'];
      auditLogs?: ClinicDatabase['auditLogs'];
    };

    const normalizedKey =
      typeof body.accessKey === 'string' ? normalizeAccessKey(body.accessKey) : '';
    if (!body.clinicName || body.clinicName.trim().length < 2) {
      res.status(400).json({ error: 'Nome da clínica inválido na restauração.' });
      return;
    }
    if (!isValidAccessKeyHandle(normalizedKey)) {
      res.status(400).json({ error: 'Chave de acesso inválida na restauração.' });
      return;
    }
    if (!body.ownerName || !body.ownerEmail || !body.password || body.password.trim().length < 4) {
      res.status(400).json({ error: 'Defina uma senha de sessão com pelo menos 4 caracteres.' });
      return;
    }

    // If this clinic is already loaded in runtime storage and key matches, issue session cleanly after verifying password
    const existingClinic = listClinics().find((c) => {
      if (body.clinicId && c.id === body.clinicId) return true;
      try {
        const loaded = loadDb(c.id);
        return Boolean(loaded.accessKeyHash && verifyPassword(normalizedKey, loaded.accessKeyHash));
      } catch {
        return false;
      }
    });

    if (existingClinic) {
      const db = loadDb(existingClinic.id);
      if (db.accessKeyHash && !verifyPassword(normalizedKey, db.accessKeyHash)) {
        res.status(401).json({ error: 'Chave de acesso divergente para esta clínica.' });
        return;
      }
      const owner = db.users[0];
      if (!owner) {
        res.status(404).json({ error: 'Responsável da clínica não encontrado.' });
        return;
      }
      if (!owner.passwordHash || !verifyPassword(body.password.trim(), owner.passwordHash)) {
        res.status(401).json({ error: 'Senha incorreta para abrir esta clínica.' });
        return;
      }
      const token = createSessionToken(owner.id, owner.role, db.clinicId);
      res.json({
        clinic: existingClinic,
        token,
        user: toPublicUser(owner),
        clinicId: db.clinicId,
      });
      return;
    }

    // Cold-start hydration from user's verified Firestore cloud backup
    const { summary, db } = createClinicWorkspace({
      clinicName: body.clinicName.trim().slice(0, 140),
      clinicCity: (body.clinicCity || 'Brasil').trim().slice(0, 120),
      clinicCnpj: body.clinicCnpj?.trim().slice(0, 24),
      accessKey: normalizedKey,
      ownerName: body.ownerName.trim().slice(0, 100),
      ownerEmail: body.ownerEmail.trim().slice(0, 180),
      ownerPassword: body.password.trim(),
      starterTemplate: 'em_branco',
      createDemoRoles: true,
    });

    if (body.config && typeof body.config === 'object') {
      db.config = {
        ...db.config,
        ...body.config,
        clinicName: db.config.clinicName,
        clinicCity: db.config.clinicCity,
      };
    }
    if (Array.isArray(body.supplies)) db.supplies = body.supplies.slice(0, 300);
    if (Array.isArray(body.lots)) db.lots = body.lots.slice(0, 400);
    if (Array.isArray(body.kits)) db.kits = body.kits.slice(0, 200);
    if (Array.isArray(body.locations) && body.locations.length > 0) {
      db.locations = body.locations.slice(0, 100);
    }
    if (Array.isArray(body.suppliers) && body.suppliers.length > 0) {
      db.suppliers = body.suppliers.slice(0, 100);
    }
    if (Array.isArray(body.movements)) db.movements = body.movements.slice(0, 200);
    if (Array.isArray(body.receipts)) db.receipts = body.receipts.slice(0, 200);
    if (Array.isArray(body.quarantine)) db.quarantine = body.quarantine.slice(0, 200);
    if (Array.isArray(body.quotations)) db.quotations = body.quotations.slice(0, 200);
    if (Array.isArray(body.inventories)) db.inventories = body.inventories.slice(0, 200);
    if (Array.isArray(body.auditLogs)) db.auditLogs = body.auditLogs.slice(0, 200);

    refreshDbRecommendations(db);
    saveDb(db);

    const owner = db.users[0];
    const token = createSessionToken(owner.id, owner.role, db.clinicId);
    res.json({
      clinic: summary,
      token,
      user: toPublicUser(owner),
      clinicId: db.clinicId,
    });
  });

  app.get('/api/auth/status', (_req, res) => {
    res.json({
      demoNeedsSetup: isSetupNeeded(DEFAULT_CLINIC_ID),
      hasEnvAdminOverride: Boolean(getEnvAdminOverride()),
    });
  });

  app.post('/api/auth/setup', (req, res) => {
    const { clinicId, password, targetEmail } = req.body as {
      clinicId?: string;
      password?: unknown;
      targetEmail?: unknown;
    };

    const targetClinic = clinicId?.trim() || DEFAULT_CLINIC_ID;
    let db: ClinicDatabase;
    try {
      db = loadDb(targetClinic);
    } catch {
      res.status(404).json({ error: 'Clínica não encontrada.' });
      return;
    }

    if (!isSetupNeeded(targetClinic)) {
      res.status(403).json({ error: 'A configuração inicial já foi concluída. Utilize o login.' });
      return;
    }

    if (typeof password !== 'string' || password.trim().length < 4) {
      res.status(400).json({ error: 'Defina uma senha com pelo menos 4 caracteres.' });
      return;
    }

    const cleanPassword = password.trim();
    const hashed = hashPassword(cleanPassword);

    for (const u of db.users) {
      u.passwordHash = hashed;
    }

    const target =
      db.users.find((u) => u.email === targetEmail || u.role === targetEmail) || db.users[0];
    target.lastLoginAt = new Date().toISOString();

    appendAuditLog(
      db,
      { id: target.id, name: target.name, role: target.role },
      'SETUP_INICIAL_ACESSO',
      'auth',
      target.id,
      `Ativação inicial dos perfis RBAC da clínica realizada por ${target.name}.`,
    );
    saveDb(db);

    const token = createSessionToken(target.id, target.role, db.clinicId);
    res.json({ token, user: toPublicUser(target), clinicId: db.clinicId });
  });

  const normalizeLookup = (val: string): string =>
    val
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim();

  const resolveRoleAlias = (needle: string): UserRole | null => {
    if (needle === 'enfermeira' || needle === 'enfermagem' || needle === 'operacao') {
      return 'operacao';
    }
    if (needle === 'gestor' || needle === 'gestao' || needle === 'diretoria') {
      return 'gestor';
    }
    if (
      needle === 'manutencao' ||
      needle === 'admin' ||
      needle === 'administrador' ||
      needle === 'ti'
    ) {
      return 'manutencao';
    }
    return null;
  };

  const matchesClinicAccessKey = (rawKey: string, storedHash: string): boolean => {
    const normalized = normalizeAccessKey(rawKey);
    return (
      (normalized.length > 0 && verifyPassword(normalized, storedHash)) ||
      verifyPassword(rawKey.trim(), storedHash)
    );
  };

  app.post('/api/auth/login', (req, res) => {
    const { clinicId, clinicName, accessKey, identifier, profileRole, password } = req.body as {
      clinicId?: unknown;
      clinicName?: unknown;
      accessKey?: unknown;
      identifier?: unknown;
      profileRole?: unknown;
      password?: unknown;
    };

    const genericAuthError = 'Chave de acesso, perfil ou senha inválidos.';

    if (typeof password !== 'string' || !password) {
      res.status(400).json({ error: 'Informe sua chave de acesso e a senha.' });
      return;
    }

    const rawClinicId = typeof clinicId === 'string' ? clinicId.trim() : '';
    const rawClinicName = typeof clinicName === 'string' ? clinicName.trim() : '';
    const rawAccessKey = typeof accessKey === 'string' ? accessKey.trim() : '';
    const rawIdentifier = typeof identifier === 'string' ? identifier.trim() : '';
    const requestedRole: UserRole | null =
      profileRole === 'operacao' || profileRole === 'gestor' || profileRole === 'manutencao'
        ? profileRole
        : null;

    if (!rawAccessKey && !rawClinicId && !rawClinicName) {
      res.status(400).json({ error: 'Informe a chave de acesso da sua clínica.' });
      return;
    }

    let candidates: ClinicDatabase[] = [];

    if (rawClinicId) {
      try {
        candidates = [loadDb(rawClinicId)];
      } catch {
        res.status(401).json({ error: genericAuthError });
        return;
      }
    } else if (rawClinicName) {
      const normalizedQuery = normalizeLookup(rawClinicName);
      const summaries = listClinics().filter(
        (c) =>
          normalizeLookup(c.clinicName) === normalizedQuery ||
          normalizeLookup(c.id) === normalizedQuery,
      );
      for (const s of summaries) {
        try {
          candidates.push(loadDb(s.id));
        } catch {
          // Skip unreadable clinic record
        }
      }
    } else if (rawAccessKey) {
      for (const s of listClinics()) {
        try {
          const loaded = loadDb(s.id);
          if (loaded.accessKeyHash && matchesClinicAccessKey(rawAccessKey, loaded.accessKeyHash)) {
            candidates.push(loaded);
          }
        } catch {
          // Skip unreadable clinic record
        }
      }
    }

    if (candidates.length === 0) {
      res.status(401).json({ error: genericAuthError });
      return;
    }

    // Enforce mandatory accessKey whenever the clinic defines one
    const authorizedClinics = candidates.filter((c) => {
      if (!c.accessKeyHash) return true;
      if (!rawAccessKey) return false;
      return matchesClinicAccessKey(rawAccessKey, c.accessKeyHash);
    });

    if (authorizedClinics.length === 0) {
      res.status(401).json({ error: genericAuthError });
      return;
    }

    const needle = rawIdentifier ? normalizeLookup(rawIdentifier) : '';
    const aliasRole = needle ? resolveRoleAlias(needle) : null;
    const envAdminPass = getEnvAdminOverride();

    const verifyUserPassword = (user: ClinicDatabase['users'][number]): boolean => {
      if (user.role === 'manutencao' && envAdminPass) {
        return (
          password === envAdminPass ||
          (user.passwordHash ? verifyPassword(password, user.passwordHash) : false)
        );
      }
      return user.passwordHash ? verifyPassword(password, user.passwordHash) : false;
    };

    let matchedDb: ClinicDatabase | null = null;
    let matchedUser: ClinicDatabase['users'][number] | null = null;

    for (const db of authorizedClinics) {
      let pool: ClinicDatabase['users'];

      if (needle) {
        pool = db.users.filter(
          (u) =>
            normalizeLookup(u.email) === needle ||
            normalizeLookup(u.id) === needle ||
            normalizeLookup(u.role) === needle ||
            normalizeLookup(u.name) === needle ||
            (aliasRole !== null && u.role === aliasRole),
        );
      } else if (requestedRole) {
        pool = db.users.filter((u) => u.role === requestedRole);
      } else {
        // Direct gamer-handle login (accessKey + password): match first active account (owner first)
        pool = db.users;
      }

      if (pool.length === 0) continue;

      for (const user of pool) {
        if (!user.active) {
          if (needle) {
            res.status(403).json({ error: 'Conta desativada pela administração da clínica.' });
            return;
          }
          continue;
        }
        if (verifyUserPassword(user)) {
          matchedDb = db;
          matchedUser = user;
          break;
        }
      }

      if (matchedDb && matchedUser) break;
    }

    if (!matchedDb || !matchedUser) {
      res.status(401).json({ error: genericAuthError });
      return;
    }

    matchedUser.lastLoginAt = new Date().toISOString();
    appendAuditLog(
      matchedDb,
      { id: matchedUser.id, name: matchedUser.name, role: matchedUser.role },
      'LOGIN_REALIZADO',
      'auth',
      matchedUser.id,
      `Sessão iniciada como ${matchedUser.name} (${matchedUser.role}).`,
    );
    saveDb(matchedDb);

    const token = createSessionToken(matchedUser.id, matchedUser.role, matchedDb.clinicId);
    res.json({ token, user: toPublicUser(matchedUser), clinicId: matchedDb.clinicId });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: req.authUser, clinicId: req.clinicId });
  });

  // --- BOOTSTRAP ---
  app.get('/api/bootstrap', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = loadDb(req.clinicId!);
    refreshDbRecommendations(db);
    const role = req.authUser!.role;
    const payload: ClinicBootstrapPayload = {
      clinicId: db.clinicId,
      user: req.authUser!,
      config: db.config,
      locations: db.locations,
      suppliers: db.suppliers,
      supplies: db.supplies,
      lots: db.lots,
      kits: db.kits,
      movements: db.movements,
      receipts: db.receipts,
      quarantine: db.quarantine,
      quotations: role === 'operacao' ? [] : db.quotations,
      inventories: db.inventories,
      purchaseRecommendations: role === 'operacao' ? [] : db.purchaseRecommendations,
      syncLogs: db.syncLogs,
      auditLogs: role === 'operacao' ? [] : db.auditLogs,
      users: role === 'manutencao' ? db.users.map(toPublicUser) : undefined,
    };
    res.json(payload);
  });

  // --- OPERATIONAL: KIT DISPENSE (Processo 1.2 + FEFO + E01/E02/E03/E04) ---
  app.post(
    '/api/kits/dispense',
    requireAuth,
    requireRole('operacao', 'manutencao'),
    (req: AuthenticatedRequest, res) => {
      const db = loadDb(req.clinicId!);
      const result = executeKitDispense(db, req.authUser!, req.body, 'Baixa por Kit');
      if (!result.ok) {
        res.status(result.status).json({ error: result.error, errorCode: result.errorCode });
        return;
      }
      saveDb(db);
      res.json({ movement: result.movement, lots: db.lots });
    },
  );

  // --- OPERATIONAL: STOCK ENTRY & RECEIPT VALIDATION (Processo 1.1) ---
  app.post(
    '/api/stock/entry',
    requireAuth,
    requireRole('operacao', 'manutencao'),
    (req: AuthenticatedRequest, res) => {
      const {
        supplyId,
        lotNumber,
        expiryDate,
        unitCost,
        quantity,
        requestedQuantity,
        receivedQuantity,
        damagedQuantity,
        condition,
        supplierId,
        locationId,
        invoiceNumber,
        receivedAt,
        pendingInspection,
        notes,
      } = req.body as {
        supplyId?: string;
        lotNumber?: string;
        expiryDate?: string;
        unitCost?: number;
        quantity?: number;
        requestedQuantity?: number;
        receivedQuantity?: number;
        damagedQuantity?: number;
        condition?: ReceiptCondition;
        supplierId?: string;
        locationId?: string;
        invoiceNumber?: string;
        receivedAt?: string;
        pendingInspection?: boolean;
        notes?: string;
      };

      const db = loadDb(req.clinicId!);
      const supply = db.supplies.find((s) => s.id === supplyId);
      if (!supply) {
        res.status(400).json({ error: 'Selecione um insumo válido.' });
        return;
      }
      const reqQty = Number(requestedQuantity ?? quantity);
      const recQty = Number(receivedQuantity ?? quantity);
      const dmgQty = Math.max(0, Number(damagedQuantity ?? 0));
      const costNum = Number(unitCost);
      const recCondition: ReceiptCondition = condition || 'integra';

      if (!Number.isFinite(recQty) || recQty <= 0) {
        res.status(400).json({ error: 'A quantidade recebida deve ser maior que zero.' });
        return;
      }
      if (!Number.isFinite(reqQty) || reqQty <= 0) {
        res.status(400).json({ error: 'A quantidade solicitada deve ser maior que zero.' });
        return;
      }
      if (dmgQty > recQty) {
        res
          .status(400)
          .json({ error: 'Quantidade avariada não pode ser maior que a quantidade recebida.' });
        return;
      }
      if (!Number.isFinite(costNum) || costNum <= 0) {
        res.status(400).json({ error: 'O custo unitário deve ser maior que zero.' });
        return;
      }
      if (recCondition !== 'lote_sem_identificacao' && (!lotNumber || lotNumber.trim().length < 2)) {
        res.status(400).json({ error: 'Informe o número do lote ou marque como Lote sem identificação.' });
        return;
      }
      if (!expiryDate || !/^\d{4}-\d{2}-\d{2}$/.test(expiryDate)) {
        res.status(400).json({ error: 'Informe uma data de validade válida (YYYY-MM-DD).' });
        return;
      }

      const nowIso = new Date().toISOString();
      const risk = classifyExpiryRisk(expiryDate, nowIso, db.config);
      if (risk.level === 'vencido') {
        res.status(400).json({
          error: 'Bloqueio E02: Não é permitido dar entrada em lote já vencido ou com validade inadequada.',
          errorCode: 'E02_ITEM_VENCIDO',
        });
        return;
      }

      const cleanLot =
        recCondition === 'lote_sem_identificacao' && (!lotNumber || !lotNumber.trim())
          ? `SEM-ID-${Date.now().toString().slice(-4)}`
          : lotNumber!.trim().toUpperCase();

      const targetLoc = locationId || db.locations[0]?.id || 'loc-central';
      const targetSupId = supplierId || db.suppliers[0]?.id || 'sup-padrao';
      const supplierObj = db.suppliers.find((s) => s.id === targetSupId);

      const hasQtyDivergence = recQty !== reqQty;
      const hasAnomaly =
        Boolean(pendingInspection) ||
        recCondition !== 'integra' ||
        hasQtyDivergence ||
        dmgQty > 0;

      const divergenceParts: string[] = [];
      if (hasQtyDivergence) {
        divergenceParts.push(`Solicitado ${reqQty}, recebido ${recQty}`);
      }
      if (dmgQty > 0) {
        divergenceParts.push(`${dmgQty} un. danificadas/inadequadas`);
      }
      if (recCondition === 'nao_solicitado') {
        divergenceParts.push('Produto não solicitado no pedido original');
      }
      if (recCondition === 'lote_sem_identificacao') {
        divergenceParts.push('Lote recebido sem identificação legível');
      }

      const lotStatus: StockLot['status'] = !hasAnomaly
        ? 'disponivel'
        : recCondition === 'danificada' || recCondition === 'lote_sem_identificacao'
          ? 'bloqueado'
          : 'pendente_conferencia';

      const receiptStatus: StockReceipt['status'] = !hasAnomaly
        ? 'validada'
        : lotStatus === 'bloqueado'
          ? 'bloqueada'
          : 'pendente_conferencia';

      let lot: StockLot | undefined;
      let prevBal = 0;

      if (!hasAnomaly) {
        lot = db.lots.find(
          (l) =>
            l.supplyId === supply.id &&
            l.lotNumber.toUpperCase() === cleanLot &&
            l.locationId === targetLoc &&
            !l.inQuarantine &&
            (l.status || 'disponivel') === 'disponivel',
        );
      }

      if (lot) {
        prevBal = lot.quantity;
        lot.quantity += recQty;
        lot.unitCost = costNum;
        lot.expiryDate = expiryDate;
        lot.invoiceNumber = invoiceNumber?.trim() || lot.invoiceNumber;
      } else {
        lot = {
          id: `lot-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          supplyId: supply.id,
          lotNumber: cleanLot,
          expiryDate,
          quantity: recQty,
          unitCost: costNum,
          supplierId: targetSupId,
          locationId: targetLoc,
          inQuarantine: false,
          status: lotStatus,
          blockedReason: hasAnomaly
            ? divergenceParts.join(' · ') || 'Aguardando conferência física de recebimento.'
            : undefined,
          invoiceNumber: invoiceNumber?.trim(),
          createdAt: nowIso,
        };
        db.lots.push(lot);
      }

      const recCode = `REC-${String(db.receipts.length + 1).padStart(3, '0')}`;
      const receipt: StockReceipt = {
        id: `rec-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        code: recCode,
        supplierId: targetSupId,
        supplierName: supplierObj?.name || 'Fornecedor',
        supplyId: supply.id,
        supplyName: supply.name,
        lotId: lot.id,
        lotNumber: lot.lotNumber,
        expiryDate,
        locationId: targetLoc,
        invoiceNumber: invoiceNumber?.trim(),
        receivedAt: receivedAt || nowIso,
        receivedBy: req.authUser!.name,
        requestedQuantity: reqQty,
        receivedQuantity: recQty,
        damagedQuantity: dmgQty,
        unitCost: costNum,
        condition: hasQtyDivergence && recCondition === 'integra' ? 'parcial' : recCondition,
        divergenceSummary: divergenceParts.join(' · ') || undefined,
        status: receiptStatus,
        notes: notes?.trim(),
        validatedBy: hasAnomaly ? undefined : req.authUser!.name,
        validatedAt: hasAnomaly ? undefined : nowIso,
      };
      db.receipts.unshift(receipt);

      const movement = {
        id: `mov-${Date.now()}`,
        type: 'entrada' as const,
        timestamp: nowIso,
        userId: req.authUser!.id,
        userName: req.authUser!.name,
        userRole: req.authUser!.role,
        locationId: targetLoc,
        origin: invoiceNumber?.trim()
          ? `Recebimento ${receipt.code} · ${invoiceNumber.trim()}`
          : `Recebimento ${receipt.code}`,
        status: hasAnomaly ? ('pendente_validacao' as const) : ('concluido' as const),
        approvedBy: hasAnomaly ? undefined : req.authUser!.name,
        items: [
          {
            supplyId: supply.id,
            supplyName: supply.name,
            lotId: lot.id,
            lotNumber: lot.lotNumber,
            quantity: recQty,
            unitCost: costNum,
            previousBalance: prevBal,
            newBalance: lot.quantity,
          },
        ],
        totalValue: Math.round(recQty * costNum * 100) / 100,
        justification: hasAnomaly
          ? `Bloqueado para conferência (${receipt.divergenceSummary || recCondition})`
          : notes?.trim(),
      };
      db.movements.unshift(movement);

      appendAuditLog(
        db,
        req.authUser!,
        hasAnomaly ? 'ENTRADA_PENDENTE_CONFERENCIA' : 'ENTRADA_ESTOQUE_VALIDADA',
        'receipt',
        receipt.id,
        `${receipt.code}: ${recQty}/${reqQty} ${supply.unit} de ${supply.name} (Lote ${lot.lotNumber}, NF ${invoiceNumber || 'N/A'}) — Status: ${lotStatus}.`,
        String(prevBal),
        String(lot.quantity),
      );
      refreshDbRecommendations(db);
      saveDb(db);

      res.json({
        lot,
        receipt,
        movement,
        lots: db.lots,
        receipts: db.receipts,
      });
    },
  );

  app.post(
    '/api/stock/receipts/:id/validate',
    requireAuth,
    requireRole('operacao', 'gestor', 'manutencao'),
    (req: AuthenticatedRequest, res) => {
      const { action, note, releaseQuantity } = req.body as {
        action?: 'aprovar' | 'bloquear' | 'rejeitar';
        note?: string;
        releaseQuantity?: number;
      };
      const db = loadDb(req.clinicId!);
      const receipt = db.receipts.find((r) => r.id === req.params.id);
      if (
        !receipt ||
        (receipt.status !== 'pendente_conferencia' && receipt.status !== 'bloqueada')
      ) {
        res.status(404).json({ error: 'Recebimento pendente não encontrado ou já validado.' });
        return;
      }

      const lot = db.lots.find((l) => l.id === receipt.lotId);
      const nowIso = new Date().toISOString();

      if (action === 'aprovar') {
        if (!lot) {
          res.status(404).json({ error: 'Lote vinculado ao recebimento não encontrado.' });
          return;
        }
        const risk = classifyExpiryRisk(lot.expiryDate, nowIso, db.config);
        if (risk.level === 'vencido') {
          res.status(400).json({ error: 'Lote vencido não pode ser liberado para uso.' });
          return;
        }
        const usableQty =
          typeof releaseQuantity === 'number' && releaseQuantity > 0
            ? Math.min(lot.quantity, releaseQuantity)
            : Math.max(0, receipt.receivedQuantity - receipt.damagedQuantity);

        if (usableQty <= 0) {
          res.status(400).json({
            error: 'Não há unidades íntegras para liberar; utilize bloquear ou rejeitar.',
          });
          return;
        }

        const prevQty = lot.quantity;
        lot.quantity = usableQty;
        lot.status = 'disponivel';
        lot.blockedReason = undefined;
        receipt.status = 'validada';
        receipt.validatedBy = req.authUser!.name;
        receipt.validatedAt = nowIso;
        receipt.validationNote =
          note?.trim() || `Conferência validada (${usableQty} un. liberadas para FEFO).`;

        db.movements.unshift({
          id: `mov-${Date.now()}-val`,
          type: 'entrada',
          timestamp: nowIso,
          userId: req.authUser!.id,
          userName: req.authUser!.name,
          userRole: req.authUser!.role,
          locationId: lot.locationId,
          origin: `Validação ${receipt.code}`,
          status: 'concluido',
          approvedBy: req.authUser!.name,
          items: [
            {
              supplyId: receipt.supplyId,
              supplyName: receipt.supplyName,
              lotId: lot.id,
              lotNumber: lot.lotNumber,
              quantity: usableQty,
              unitCost: lot.unitCost,
              previousBalance: 0,
              newBalance: usableQty,
            },
          ],
          totalValue: Math.round(usableQty * lot.unitCost * 100) / 100,
          justification: receipt.validationNote,
        });

        appendAuditLog(
          db,
          req.authUser!,
          'RECEBIMENTO_VALIDADO_ESTOQUE',
          'receipt',
          receipt.id,
          `${receipt.code} validado por ${req.authUser!.name}: ${usableQty} un. liberadas (Lote ${lot.lotNumber}).`,
          `${prevQty} (bloqueado)`,
          `${usableQty} (disponivel)`,
        );
      } else if (action === 'bloquear') {
        if (lot) {
          lot.status = 'bloqueado';
          lot.blockedReason = note?.trim() || 'Bloqueado na conferência de recebimento.';
        }
        receipt.status = 'bloqueada';
        receipt.validatedBy = req.authUser!.name;
        receipt.validatedAt = nowIso;
        receipt.validationNote = note?.trim() || 'Mantido bloqueado para tratativa com fornecedor.';
        appendAuditLog(
          db,
          req.authUser!,
          'RECEBIMENTO_BLOQUEADO',
          'receipt',
          receipt.id,
          `${receipt.code} mantido bloqueado por ${req.authUser!.name}.`,
        );
      } else if (action === 'rejeitar') {
        if (lot) {
          lot.quantity = 0;
          lot.status = 'bloqueado';
          lot.blockedReason = note?.trim() || 'Devolvido/rejeitado ao fornecedor.';
        }
        receipt.status = 'rejeitada';
        receipt.validatedBy = req.authUser!.name;
        receipt.validatedAt = nowIso;
        receipt.validationNote = note?.trim() || 'Recebimento recusado integralmente.';
        appendAuditLog(
          db,
          req.authUser!,
          'RECEBIMENTO_REJEITADO',
          'receipt',
          receipt.id,
          `${receipt.code} recusado por ${req.authUser!.name}. Motivo: ${receipt.validationNote}`,
        );
      } else {
        res.status(400).json({ error: 'Ação de validação inválida.' });
        return;
      }

      refreshDbRecommendations(db);
      saveDb(db);
      res.json({ receipt, lots: db.lots, receipts: db.receipts });
    },
  );

  // --- OPERATIONAL: LOSS / DISCARD ---
  app.post(
    '/api/stock/discard',
    requireAuth,
    requireRole('operacao', 'manutencao'),
    (req: AuthenticatedRequest, res) => {
      const { lotId, quantity, lossReason, justification } = req.body as {
        lotId?: string;
        quantity?: number;
        lossReason?: 'vencimento' | 'dano_fisico' | 'contaminacao';
        justification?: string;
      };

      const db = loadDb(req.clinicId!);
      const lot = db.lots.find((l) => l.id === lotId);
      if (!lot) {
        res.status(404).json({ error: 'Lote não encontrado.' });
        return;
      }
      const qtyNum = Number(quantity);
      if (!Number.isFinite(qtyNum) || qtyNum <= 0 || qtyNum > lot.quantity) {
        res.status(400).json({ error: `Quantidade de descarte inválida (disponível: ${lot.quantity}).` });
        return;
      }
      if (!lossReason || !['vencimento', 'dano_fisico', 'contaminacao'].includes(lossReason)) {
        res.status(400).json({ error: 'Informe o motivo obrigatório de descarte.' });
        return;
      }
      if (!justification || justification.trim().length < 5) {
        res.status(400).json({ error: 'Informe uma observação justificativa (mínimo 5 caracteres).' });
        return;
      }

      const supply = db.supplies.find((s) => s.id === lot.supplyId);
      const beforeQty = lot.quantity;
      lot.quantity -= qtyNum;
      const nowIso = new Date().toISOString();

      const movement = {
        id: `mov-${Date.now()}`,
        type: 'descarte_perda' as const,
        timestamp: nowIso,
        userId: req.authUser!.id,
        userName: req.authUser!.name,
        userRole: req.authUser!.role,
        locationId: lot.locationId,
        origin: 'Descarte Sanitário',
        status: 'concluido' as const,
        items: [
          {
            supplyId: lot.supplyId,
            supplyName: supply?.name || lot.supplyId,
            lotId: lot.id,
            lotNumber: lot.lotNumber,
            quantity: qtyNum,
            unitCost: lot.unitCost,
            previousBalance: beforeQty,
            newBalance: lot.quantity,
          },
        ],
        totalValue: Math.round(qtyNum * lot.unitCost * 100) / 100,
        lossReason,
        justification: justification.trim(),
      };
      db.movements.unshift(movement);

      appendAuditLog(
        db,
        req.authUser!,
        'DESCARTE_PERDA',
        'lot',
        lot.id,
        `Descarte de ${qtyNum} un. de ${supply?.name || lot.supplyId} (${lot.lotNumber}) — Motivo: ${lossReason}.`,
        String(beforeQty),
        String(lot.quantity),
      );
      refreshDbRecommendations(db);
      saveDb(db);

      res.json({ movement, lots: db.lots });
    },
  );

  // --- OPERATIONAL: RETURN & QUARANTINE WORKFLOW (Processo 1.3 / RN24) ---
  app.post(
    '/api/quarantine/return',
    requireAuth,
    requireRole('operacao', 'manutencao'),
    (req: AuthenticatedRequest, res) => {
      const db = loadDb(req.clinicId!);
      const result = executeReturnRegistration(db, req.authUser!, req.body);
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      saveDb(db);
      res.json({
        mode: result.entry.status,
        entry: result.entry,
        lots: db.lots,
        quarantine: db.quarantine,
      });
    },
  );

  app.post(
    '/api/quarantine/:id/resolve',
    requireAuth,
    requireRole('operacao', 'manutencao', 'gestor'),
    (req: AuthenticatedRequest, res) => {
      const { action, note } = req.body as {
        action?:
          | 'aprovar_reintegracao'
          | 'reintegrar'
          | 'bloquear'
          | 'quarentenar'
          | 'rejeitar'
          | 'descartar';
        note?: string;
      };
      const db = loadDb(req.clinicId!);
      const entry = db.quarantine.find((q) => q.id === req.params.id);
      const pendingStatuses: ReturnWorkflowStatus[] = [
        'pendente_avaliacao',
        'em_quarentena',
        'bloqueado',
      ];
      if (!entry || !pendingStatuses.includes(entry.status)) {
        res.status(404).json({ error: 'Registro de devolução/quarentena não encontrado ou já finalizado.' });
        return;
      }

      const nowIso = new Date().toISOString();
      if (action === 'aprovar_reintegracao' || action === 'reintegrar') {
        const risk = classifyExpiryRisk(entry.expiryDate, nowIso, db.config);
        if (risk.level === 'vencido') {
          res.status(400).json({ error: 'Bloqueio E02: Lote vencido não pode ser reintegrado ao estoque.' });
          return;
        }
        const lot = db.lots.find((l) => l.id === entry.lotId);
        const prevQty = lot ? lot.quantity : 0;
        if (lot) {
          lot.quantity += entry.quantity;
          if (lot.status === 'bloqueado') lot.status = 'disponivel';
          lot.inQuarantine = false;
        }
        entry.status = 'aprovado_reintegracao';
        entry.resolvedBy = req.authUser!.name;
        entry.resolvedAt = nowIso;
        entry.resolutionNote = note?.trim() || 'Inspeção sanitária aprovada para reintegração.';
        db.movements.unshift({
          id: `mov-${Date.now()}`,
          type: 'devolucao_estoque',
          timestamp: nowIso,
          userId: req.authUser!.id,
          userName: req.authUser!.name,
          userRole: req.authUser!.role,
          locationId: entry.locationId,
          origin: 'Avaliação de Devolução Aprovada',
          status: 'concluido',
          approvedBy: req.authUser!.name,
          items: [
            {
              supplyId: entry.supplyId,
              supplyName: entry.supplyName,
              lotId: entry.lotId,
              lotNumber: entry.lotNumber,
              quantity: entry.quantity,
              unitCost: entry.unitCost,
              previousBalance: prevQty,
              newBalance: lot ? lot.quantity : prevQty + entry.quantity,
            },
          ],
          totalValue: Math.round(entry.quantity * entry.unitCost * 100) / 100,
          justification: entry.resolutionNote,
        });
        appendAuditLog(
          db,
          req.authUser!,
          'DEVOLUCAO_APROVADA_REINTEGRACAO',
          'quarantine',
          entry.id,
          `Item ${entry.supplyName} (${entry.lotNumber}) aprovado na avaliação e reintegrado (+${entry.quantity} un.).`,
          String(prevQty),
          String(lot ? lot.quantity : prevQty + entry.quantity),
        );
      } else if (action === 'bloquear') {
        entry.status = 'bloqueado';
        entry.resolvedBy = req.authUser!.name;
        entry.resolvedAt = nowIso;
        entry.resolutionNote = note?.trim() || 'Devolução bloqueada para análise técnica.';
        appendAuditLog(
          db,
          req.authUser!,
          'DEVOLUCAO_BLOQUEADA',
          'quarantine',
          entry.id,
          `Devolução de ${entry.supplyName} (${entry.lotNumber}) marcada como bloqueada.`,
        );
      } else if (action === 'quarentenar') {
        entry.status = 'em_quarentena';
        entry.resolvedBy = req.authUser!.name;
        entry.resolvedAt = nowIso;
        entry.resolutionNote = note?.trim() || 'Mantido em quarentena sanitária.';
        appendAuditLog(
          db,
          req.authUser!,
          'DEVOLUCAO_EM_QUARENTENA',
          'quarantine',
          entry.id,
          `Devolução de ${entry.supplyName} (${entry.lotNumber}) movida para quarentena.`,
        );
      } else if (action === 'rejeitar' || action === 'descartar') {
        entry.status = 'rejeitado_reutilizacao';
        entry.resolvedBy = req.authUser!.name;
        entry.resolvedAt = nowIso;
        entry.resolutionNote = note?.trim() || 'Rejeitado para reutilização; descartado.';
        db.movements.unshift({
          id: `mov-${Date.now()}`,
          type: 'descarte_perda',
          timestamp: nowIso,
          userId: req.authUser!.id,
          userName: req.authUser!.name,
          userRole: req.authUser!.role,
          locationId: entry.locationId,
          origin: 'Rejeição de Devolução / Quarentena',
          status: 'concluido',
          approvedBy: req.authUser!.name,
          items: [
            {
              supplyId: entry.supplyId,
              supplyName: entry.supplyName,
              lotId: entry.lotId,
              lotNumber: entry.lotNumber,
              quantity: entry.quantity,
              unitCost: entry.unitCost,
            },
          ],
          totalValue: Math.round(entry.quantity * entry.unitCost * 100) / 100,
          lossReason: 'contaminacao',
          justification: entry.resolutionNote,
        });
        appendAuditLog(
          db,
          req.authUser!,
          'DEVOLUCAO_REJEITADA_REUTILIZACAO',
          'quarantine',
          entry.id,
          `Devolução de ${entry.supplyName} (${entry.lotNumber}) rejeitada para reutilização.`,
        );
      } else {
        res.status(400).json({ error: 'Ação inválida.' });
        return;
      }

      refreshDbRecommendations(db);
      saveDb(db);
      res.json({ entry, lots: db.lots, quarantine: db.quarantine });
    },
  );

  // --- INVENTORY & ADJUSTMENTS (Processo 1.4 / RN25) ---
  app.post(
    '/api/inventories',
    requireAuth,
    requireRole('operacao', 'manutencao'),
    (req: AuthenticatedRequest, res) => {
      const db = loadDb(req.clinicId!);
      const result = executeInventorySubmission(db, req.authUser!, req.body);
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      saveDb(db);
      res.json({ session: result.session, inventories: db.inventories });
    },
  );

  app.post(
    '/api/inventories/:id/decide',
    requireAuth,
    requireRole('gestor', 'manutencao'),
    (req: AuthenticatedRequest, res) => {
      const { decision, reviewNote } = req.body as {
        decision?: 'aprovado' | 'rejeitado';
        reviewNote?: string;
      };

      const db = loadDb(req.clinicId!);
      const session = db.inventories.find((i) => i.id === req.params.id);
      if (!session || session.status !== 'aguardando_aprovacao') {
        res.status(404).json({ error: 'Sessão de inventário não encontrada ou já decidida.' });
        return;
      }
      if (decision !== 'aprovado' && decision !== 'rejeitado') {
        res.status(400).json({ error: 'Decisão inválida.' });
        return;
      }

      const nowIso = new Date().toISOString();
      session.status = decision;
      session.reviewedBy = req.authUser!.name;
      session.reviewedAt = nowIso;
      session.reviewNote = reviewNote?.trim();

      if (decision === 'aprovado') {
        const adjItems: MovementItemDetail[] = [];
        for (const line of session.lines) {
          if (line.divergence === 0) continue;
          const lot = db.lots.find((l) => l.id === line.lotId);
          if (lot) {
            const prev = lot.quantity;
            lot.quantity = line.countedQuantity;
            adjItems.push({
              supplyId: line.supplyId,
              supplyName: line.supplyName,
              lotId: line.lotId,
              lotNumber: line.lotNumber,
              quantity: Math.abs(line.divergence),
              unitCost: line.unitCost,
              previousBalance: prev,
              newBalance: lot.quantity,
            });
            appendAuditLog(
              db,
              req.authUser!,
              'AJUSTE_INVENTARIO_APROVADO',
              'lot',
              lot.id,
              `Ajuste aprovado (${session.code}): ${line.supplyName} (${line.lotNumber}). Contador: ${session.countedBy}.`,
              String(prev),
              String(lot.quantity),
            );
          }
        }
        if (adjItems.length > 0) {
          db.movements.unshift({
            id: `mov-${Date.now()}`,
            type: 'ajuste_inventario',
            timestamp: nowIso,
            userId: req.authUser!.id,
            userName: req.authUser!.name,
            userRole: req.authUser!.role,
            locationId: session.locationId,
            origin: `Inventário ${session.code}`,
            status: 'concluido',
            approvedBy: req.authUser!.name,
            items: adjItems,
            totalValue: Math.abs(session.totalDivergenceValue),
            justification: `${session.code}: ${session.justification}`,
          });
        }
      } else {
        appendAuditLog(
          db,
          req.authUser!,
          'AJUSTE_INVENTARIO_REJEITADO',
          'inventory',
          session.id,
          `Ajuste ${session.code} rejeitado por ${req.authUser!.name}. Motivo: ${reviewNote || 'Recontagem solicitada'}.`,
          'aguardando_aprovacao',
          'rejeitado',
        );
      }

      refreshDbRecommendations(db);
      saveDb(db);
      res.json({ session, inventories: db.inventories, lots: db.lots, auditLogs: db.auditLogs });
    },
  );

  // --- INTELLIGENT PURCHASE FORECAST RECOMMENDATIONS (§5) ---
  app.post(
    '/api/recommendations/:id/decide',
    requireAuth,
    requireRole('gestor', 'manutencao'),
    (req: AuthenticatedRequest, res) => {
      const { decision, approvedQuantity, reviewNote } = req.body as {
        decision?: 'aprovada' | 'rejeitada' | 'converter_cotacao';
        approvedQuantity?: number;
        reviewNote?: string;
      };

      const db = loadDb(req.clinicId!);
      refreshDbRecommendations(db);
      const rec = db.purchaseRecommendations.find((r) => r.id === req.params.id);
      if (!rec) {
        res.status(404).json({ error: 'Recomendação de compra não encontrada.' });
        return;
      }
      if (!decision || !['aprovada', 'rejeitada', 'converter_cotacao'].includes(decision)) {
        res.status(400).json({ error: 'Decisão inválida.' });
        return;
      }

      const nowIso = new Date().toISOString();
      const qtyToBuy = Math.max(
        1,
        Number(approvedQuantity ?? rec.approvedQuantity ?? rec.suggestedQuantity),
      );
      rec.approvedQuantity = qtyToBuy;
      rec.reviewedBy = req.authUser!.name;
      rec.reviewedAt = nowIso;
      rec.reviewNote = reviewNote?.trim();

      let createdQuotation: Quotation | undefined;

      if (decision === 'converter_cotacao') {
        const supply = db.supplies.find((s) => s.id === rec.supplyId);
        const recentLot = db.lots.find((l) => l.supplyId === rec.supplyId);
        const basePrice = recentLot?.unitCost || 45;
        const s1 = db.suppliers[0];
        const s2 = db.suppliers[1] || s1;

        const prop1: SupplierProposal = {
          id: `prop-${Date.now()}-1`,
          supplierId: s1?.id || 'sup-1',
          supplierName: s1?.name || 'Fornecedor Homologado 1',
          offeredQuantity: qtyToBuy,
          unitPrice: Math.round(basePrice * 0.96 * 100) / 100,
          additionalCosts: 0,
          totalValue: Math.round(basePrice * 0.96 * qtyToBuy * 100) / 100,
          leadTimeHours: s1?.avgLeadTimeHours || 24,
          quoteValidUntil: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
          paymentTerms: '28 dias',
          receivedAt: nowIso,
          available: true,
          notes: 'Gerada via Previsão Inteligente de Compras',
        };
        const prop2: SupplierProposal = {
          id: `prop-${Date.now()}-2`,
          supplierId: s2?.id || 'sup-2',
          supplierName: s2?.name || 'Fornecedor Homologado 2',
          offeredQuantity: qtyToBuy,
          unitPrice: Math.round(basePrice * 1.04 * 100) / 100,
          additionalCosts: 25,
          totalValue: Math.round(basePrice * 1.04 * qtyToBuy * 100) / 100,
          leadTimeHours: s2?.avgLeadTimeHours || 48,
          quoteValidUntil: new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10),
          paymentTerms: '30/60 dias',
          receivedAt: nowIso,
          available: true,
          notes: 'Alternativa comparativa para alçada',
        };

        const thresholdCheck = evaluateQuotationThreshold(
          prop1.totalValue,
          db.config.approvalThreshold,
        );
        const nextNum = 85 + db.quotations.length;
        createdQuotation = {
          id: `cot-${Date.now()}`,
          code: `COT-${String(nextNum).padStart(3, '0')}`,
          supplyId: rec.supplyId,
          supplyName: supply?.name || rec.supplyName,
          requestedQuantity: qtyToBuy,
          deadlineHours: db.config.quotationSlaHours,
          createdAt: nowIso,
          createdBy: req.authUser!.name,
          proposals: [prop1, prop2],
          selectedProposalId: prop1.id,
          selectionJustification:
            reviewNote?.trim() || 'Convertida após revisão gerencial da previsão de compras.',
          sourceRecommendationId: rec.id,
          totalValue: prop1.totalValue,
          requiresManagerApproval: thresholdCheck.requiresManagerApproval,
          status: thresholdCheck.requiresManagerApproval ? 'aguardando_aprovacao' : 'aprovada',
          approvedBy: thresholdCheck.requiresManagerApproval
            ? undefined
            : `Alçada Automática (≤ R$ ${db.config.approvalThreshold})`,
          approvedAt: thresholdCheck.requiresManagerApproval ? undefined : nowIso,
        };
        db.quotations.unshift(createdQuotation);
        rec.status = 'convertida_cotacao';
        rec.quotationId = createdQuotation.id;
      } else {
        rec.status = decision;
      }

      appendAuditLog(
        db,
        req.authUser!,
        `RECOMENDACAO_COMPRA_${rec.status.toUpperCase()}`,
        'recommendation',
        rec.id,
        `Recomendação para ${rec.supplyName} (${qtyToBuy} ${rec.unit}): ${rec.status} por ${req.authUser!.name}.`,
        String(rec.suggestedQuantity),
        String(qtyToBuy),
      );
      saveDb(db);

      res.json({
        recommendation: rec,
        quotation: createdQuotation,
        purchaseRecommendations: db.purchaseRecommendations,
        quotations: db.quotations,
      });
    },
  );

  // --- QUOTATIONS & SIDE-BY-SIDE COMPARISON (§6 / RN13 / RN23) ---
  app.post(
    '/api/quotations',
    requireAuth,
    requireRole('gestor', 'manutencao'),
    (req: AuthenticatedRequest, res) => {
      const { supplyId, requestedQuantity, proposals, selectedIndex, selectionJustification } =
        req.body as {
          supplyId?: string;
          requestedQuantity?: number;
          proposals?: Array<{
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
          selectedIndex?: number;
          selectionJustification?: string;
        };

      const db = loadDb(req.clinicId!);
      const supply = db.supplies.find((s) => s.id === supplyId);
      if (!supply) {
        res.status(400).json({ error: 'Insumo inválido.' });
        return;
      }
      const qty = Number(requestedQuantity);
      if (!Number.isFinite(qty) || qty <= 0) {
        res.status(400).json({ error: 'Quantidade solicitada deve ser maior que zero.' });
        return;
      }
      if (!Array.isArray(proposals) || proposals.length === 0) {
        res.status(400).json({ error: 'Adicione pelo menos uma proposta de fornecedor.' });
        return;
      }

      const nowIso = new Date().toISOString();
      const builtProposals: SupplierProposal[] = proposals.map((p, idx) => {
        const sup = db.suppliers.find((s) => s.id === p.supplierId);
        const unitPrice = Math.max(0.01, Number(p.unitPrice));
        const additionalCosts = Math.max(0, Number(p.additionalCosts || 0));
        const offeredQty = Math.max(1, Number(p.offeredQuantity || qty));
        return {
          id: `prop-${Date.now()}-${idx}`,
          supplierId: p.supplierId,
          supplierName: sup?.name || 'Fornecedor',
          offeredQuantity: offeredQty,
          unitPrice,
          additionalCosts,
          totalValue: Math.round((unitPrice * qty + additionalCosts) * 100) / 100,
          leadTimeHours: Number(p.leadTimeHours) || db.config.quotationSlaHours,
          quoteValidUntil: p.quoteValidUntil,
          paymentTerms: p.paymentTerms?.trim() || '28 dias',
          receivedAt: nowIso,
          available: p.available !== false,
          notes: p.notes?.trim(),
        };
      });

      const winIdx = Math.min(Math.max(0, Number(selectedIndex) || 0), builtProposals.length - 1);
      const winner = builtProposals[winIdx];
      const comparison = compareQuotationProposals(builtProposals, nowIso);
      const isLowest = comparison.cheapestProposalId === winner.id;

      if (!isLowest && (!selectionJustification || selectionJustification.trim().length < 5)) {
        res.status(400).json({
          error:
            'Justificativa obrigatória ao selecionar uma proposta que não é a de menor valor total.',
        });
        return;
      }

      const thresholdCheck = evaluateQuotationThreshold(
        winner.totalValue,
        db.config.approvalThreshold,
      );

      const nextNum = 85 + db.quotations.length;
      const quotation: Quotation = {
        id: `cot-${Date.now()}`,
        code: `COT-${String(nextNum).padStart(3, '0')}`,
        supplyId: supply.id,
        supplyName: supply.name,
        requestedQuantity: qty,
        deadlineHours: db.config.quotationSlaHours,
        createdAt: nowIso,
        createdBy: req.authUser!.name,
        proposals: builtProposals,
        selectedProposalId: winner.id,
        selectionJustification:
          selectionJustification?.trim() ||
          (isLowest ? 'Menor custo total entre propostas válidas.' : undefined),
        totalValue: winner.totalValue,
        requiresManagerApproval: thresholdCheck.requiresManagerApproval,
        status: thresholdCheck.requiresManagerApproval ? 'aguardando_aprovacao' : 'aprovada',
        approvedBy: thresholdCheck.requiresManagerApproval
          ? undefined
          : `Alçada Automática (≤ R$ ${db.config.approvalThreshold})`,
        approvedAt: thresholdCheck.requiresManagerApproval ? undefined : nowIso,
      };

      db.quotations.unshift(quotation);
      appendAuditLog(
        db,
        req.authUser!,
        'COTACAO_CRIADA',
        'quotation',
        quotation.id,
        `Cotação ${quotation.code} criada (${supply.name}, R$ ${quotation.totalValue.toFixed(2)}). ${thresholdCheck.requiresManagerApproval ? 'Encaminhada para alçada do Gestor (RN13).' : 'Aprovada dentro da alçada.'}`,
        undefined,
        quotation.status,
      );
      saveDb(db);

      res.json({ quotation, quotations: db.quotations });
    },
  );

  app.post(
    '/api/quotations/:id/decide',
    requireAuth,
    requireRole('gestor', 'manutencao'),
    (req: AuthenticatedRequest, res) => {
      const { decision, note, selectedProposalId } = req.body as {
        decision?: 'aprovada' | 'rejeitada';
        note?: string;
        selectedProposalId?: string;
      };

      const db = loadDb(req.clinicId!);
      const quotation = db.quotations.find((q) => q.id === req.params.id);
      if (!quotation || quotation.status !== 'aguardando_aprovacao') {
        res.status(404).json({ error: 'Cotação não encontrada ou já decidida.' });
        return;
      }
      if (decision !== 'aprovada' && decision !== 'rejeitada') {
        res.status(400).json({ error: 'Decisão inválida.' });
        return;
      }

      if (selectedProposalId) {
        const chosen = quotation.proposals.find((p) => p.id === selectedProposalId);
        if (chosen) {
          quotation.selectedProposalId = chosen.id;
          quotation.totalValue = chosen.totalValue;
          if (note?.trim()) {
            quotation.selectionJustification = note.trim();
          }
        }
      }

      quotation.status = decision;
      quotation.approvedBy = req.authUser!.name;
      quotation.approvedAt = new Date().toISOString();
      quotation.decisionNote = note?.trim();

      appendAuditLog(
        db,
        req.authUser!,
        decision === 'aprovada' ? 'COTACAO_APROVADA_RN13' : 'COTACAO_REJEITADA_RN13',
        'quotation',
        quotation.id,
        `Cotação ${quotation.code} (R$ ${quotation.totalValue.toFixed(2)}) ${decision} por ${req.authUser!.name}.`,
        'aguardando_aprovacao',
        decision,
      );
      saveDb(db);

      res.json({ quotation, quotations: db.quotations, auditLogs: db.auditLogs });
    },
  );

  app.post(
    '/api/quotations/:id/receive',
    requireAuth,
    requireRole('gestor', 'manutencao', 'operacao'),
    (req: AuthenticatedRequest, res) => {
      const { lotNumber, expiryDate, locationId, invoiceNumber } = req.body as {
        lotNumber?: string;
        expiryDate?: string;
        locationId?: string;
        invoiceNumber?: string;
      };
      const db = loadDb(req.clinicId!);
      const quotation = db.quotations.find((q) => q.id === req.params.id);
      if (!quotation || quotation.status !== 'aprovada') {
        res.status(404).json({ error: 'Apenas cotações aprovadas podem ser recebidas no estoque.' });
        return;
      }
      if (!lotNumber || !expiryDate || !/^\d{4}-\d{2}-\d{2}$/.test(expiryDate)) {
        res.status(400).json({ error: 'Informe lote e validade (YYYY-MM-DD) para recebimento.' });
        return;
      }

      const nowIso = new Date().toISOString();
      if (classifyExpiryRisk(expiryDate, nowIso, db.config).level === 'vencido') {
        res.status(400).json({ error: 'Bloqueio E02: Lote vencido não pode ser recebido.' });
        return;
      }

      const winner =
        quotation.proposals.find((p) => p.id === quotation.selectedProposalId) ||
        quotation.proposals[0];
      const newLot: StockLot = {
        id: `lot-${Date.now()}`,
        supplyId: quotation.supplyId,
        lotNumber: lotNumber.trim().toUpperCase(),
        expiryDate,
        quantity: quotation.requestedQuantity,
        unitCost: winner?.unitPrice || quotation.totalValue / quotation.requestedQuantity,
        supplierId: winner?.supplierId || db.suppliers[0]?.id || 'sup-padrao',
        locationId: locationId || db.locations[0]?.id || 'loc-central',
        inQuarantine: false,
        status: 'disponivel',
        invoiceNumber: invoiceNumber?.trim(),
        createdAt: nowIso,
      };
      db.lots.push(newLot);
      quotation.status = 'recebida';

      db.receipts.unshift({
        id: `rec-${Date.now()}`,
        code: `REC-${String(db.receipts.length + 1).padStart(3, '0')}`,
        supplierId: newLot.supplierId,
        supplierName: winner?.supplierName || 'Fornecedor',
        supplyId: quotation.supplyId,
        supplyName: quotation.supplyName,
        lotId: newLot.id,
        lotNumber: newLot.lotNumber,
        expiryDate,
        locationId: newLot.locationId,
        invoiceNumber: invoiceNumber?.trim() || quotation.code,
        receivedAt: nowIso,
        receivedBy: req.authUser!.name,
        requestedQuantity: quotation.requestedQuantity,
        receivedQuantity: quotation.requestedQuantity,
        damagedQuantity: 0,
        unitCost: newLot.unitCost,
        condition: 'integra',
        status: 'validada',
        validatedBy: req.authUser!.name,
        validatedAt: nowIso,
      });

      db.movements.unshift({
        id: `mov-${Date.now()}`,
        type: 'entrada',
        timestamp: nowIso,
        userId: req.authUser!.id,
        userName: req.authUser!.name,
        userRole: req.authUser!.role,
        locationId: newLot.locationId,
        origin: `Ordem ${quotation.code}`,
        status: 'concluido',
        approvedBy: req.authUser!.name,
        items: [
          {
            supplyId: newLot.supplyId,
            supplyName: quotation.supplyName,
            lotId: newLot.id,
            lotNumber: newLot.lotNumber,
            quantity: newLot.quantity,
            unitCost: newLot.unitCost,
            previousBalance: 0,
            newBalance: newLot.quantity,
          },
        ],
        totalValue: quotation.totalValue,
        justification: `Recebimento da ordem ${quotation.code}`,
      });

      appendAuditLog(
        db,
        req.authUser!,
        'COTACAO_RECEBIDA_ESTOQUE',
        'quotation',
        quotation.id,
        `Recebimento da ${quotation.code}: +${newLot.quantity} un. de ${quotation.supplyName} (Lote ${newLot.lotNumber}).`,
        'aprovada',
        'recebida',
      );
      refreshDbRecommendations(db);
      saveDb(db);

      res.json({ quotation, lot: newLot, lots: db.lots, quotations: db.quotations });
    },
  );

  // --- OFFLINE SYNC BATCH (RF13 — §7) ---
  app.post('/api/sync/batch', requireAuth, (req: AuthenticatedRequest, res) => {
    const { operations } = req.body as { operations?: OfflineOperation[] };
    if (!Array.isArray(operations) || operations.length === 0) {
      res.status(400).json({ error: 'Envie ao menos uma operação offline para sincronização.' });
      return;
    }

    const db = loadDb(req.clinicId!);
    const ordered = [...operations].sort((a, b) => a.createdAt.localeCompare(b.createdAt));

    const results: Array<{
      clientOperationId: string;
      status: 'synced' | 'already_synced' | 'conflict' | 'rejected';
      message: string;
      conflictDetails?: string;
    }> = [];

    for (const op of ordered) {
      if (!op.clientOperationId || typeof op.clientOperationId !== 'string') {
        results.push({
          clientOperationId: op.clientOperationId || 'desconhecido',
          status: 'rejected',
          message: 'Identificador único da operação offline ausente.',
        });
        continue;
      }

      if (db.processedOfflineOpIds.includes(op.clientOperationId)) {
        const msg = 'Operação já processada anteriormente; duplicidade bloqueada por idempotência (RF13).';
        db.syncLogs.unshift({
          id: `sync-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          clientOperationId: op.clientOperationId,
          type: op.type,
          timestamp: new Date().toISOString(),
          userId: req.authUser!.id,
          userName: req.authUser!.name,
          outcome: 'duplicidade_bloqueada',
          summary: `${op.label}: ${msg}`,
        });
        results.push({
          clientOperationId: op.clientOperationId,
          status: 'already_synced',
          message: msg,
        });
        continue;
      }

      if (op.type === 'baixa_kit') {
        const exec = executeKitDispense(
          db,
          req.authUser!,
          op.payload as Parameters<typeof executeKitDispense>[2],
          `Sincronização Offline (${op.clientOperationId.slice(-6)})`,
        );
        if (exec.ok) {
          db.processedOfflineOpIds.push(op.clientOperationId);
          db.syncLogs.unshift({
            id: `sync-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            clientOperationId: op.clientOperationId,
            type: op.type,
            timestamp: new Date().toISOString(),
            userId: req.authUser!.id,
            userName: req.authUser!.name,
            outcome: 'sincronizado',
            summary: `${op.label} sincronizada com sucesso após validação no servidor.`,
          });
          results.push({
            clientOperationId: op.clientOperationId,
            status: 'synced',
            message: 'Baixa por kit validada e sincronizada.',
          });
        } else {
          const isStockConflict = exec.status === 409;
          db.syncLogs.unshift({
            id: `sync-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            clientOperationId: op.clientOperationId,
            type: op.type,
            timestamp: new Date().toISOString(),
            userId: req.authUser!.id,
            userName: req.authUser!.name,
            outcome: isStockConflict ? 'conflito_estoque' : 'rejeitado',
            summary: `${op.label}: ${exec.error}`,
          });
          appendAuditLog(
            db,
            req.authUser!,
            'SYNC_OFFLINE_CONFLITO',
            'sync',
            op.clientOperationId,
            `Operação offline "${op.label}" retida por divergência no servidor: ${exec.error}`,
          );
          results.push({
            clientOperationId: op.clientOperationId,
            status: isStockConflict ? 'conflict' : 'rejected',
            message: exec.error,
            conflictDetails: `Regra do servidor impediu baixa insegura (${exec.errorCode || 'VALIDACAO'}).`,
          });
        }
      } else if (op.type === 'devolucao_sobra') {
        const exec = executeReturnRegistration(
          db,
          req.authUser!,
          op.payload as Parameters<typeof executeReturnRegistration>[2],
        );
        if (exec.ok) {
          db.processedOfflineOpIds.push(op.clientOperationId);
          db.syncLogs.unshift({
            id: `sync-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            clientOperationId: op.clientOperationId,
            type: op.type,
            timestamp: new Date().toISOString(),
            userId: req.authUser!.id,
            userName: req.authUser!.name,
            outcome: 'sincronizado',
            summary: `${op.label} sincronizada (pendente de avaliação).`,
          });
          results.push({
            clientOperationId: op.clientOperationId,
            status: 'synced',
            message: 'Devolução sincronizada na fila de avaliação.',
          });
        } else {
          results.push({
            clientOperationId: op.clientOperationId,
            status: 'rejected',
            message: exec.error,
          });
        }
      } else if (op.type === 'contagem_inventario') {
        const exec = executeInventorySubmission(
          db,
          req.authUser!,
          op.payload as Parameters<typeof executeInventorySubmission>[2],
        );
        if (exec.ok) {
          db.processedOfflineOpIds.push(op.clientOperationId);
          db.syncLogs.unshift({
            id: `sync-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            clientOperationId: op.clientOperationId,
            type: op.type,
            timestamp: new Date().toISOString(),
            userId: req.authUser!.id,
            userName: req.authUser!.name,
            outcome: 'sincronizado',
            summary: `${op.label} (${exec.session.code}) sincronizada com o servidor.`,
          });
          results.push({
            clientOperationId: op.clientOperationId,
            status: 'synced',
            message: `Contagem ${exec.session.code} sincronizada.`,
          });
        } else {
          results.push({
            clientOperationId: op.clientOperationId,
            status: 'conflict',
            message: exec.error,
          });
        }
      } else {
        results.push({
          clientOperationId: op.clientOperationId,
          status: 'rejected',
          message: 'Tipo de operação offline desconhecido.',
        });
      }
    }

    saveDb(db);
    res.json({
      results,
      syncLogs: db.syncLogs,
      lots: db.lots,
      movements: db.movements,
      inventories: db.inventories,
      quarantine: db.quarantine,
    });
  });

  // --- ADMIN / MANUTENÇÃO ROUTES ---
  app.post(
    '/api/users',
    requireAuth,
    requireRole('manutencao'),
    (req: AuthenticatedRequest, res) => {
      const { name, email, role, title, password } = req.body as {
        name?: string;
        email?: string;
        role?: UserRole;
        title?: string;
        password?: string;
      };
      if (!name || !email || !role || !password || password.trim().length < 4) {
        res.status(400).json({ error: 'Preencha nome, e-mail, perfil e senha (mín. 4 caracteres).' });
        return;
      }
      if (!['operacao', 'gestor', 'manutencao'].includes(role)) {
        res.status(400).json({ error: 'Perfil RBAC inválido.' });
        return;
      }

      const db = loadDb(req.clinicId!);
      if (db.users.some((u) => u.email.toLowerCase() === email.trim().toLowerCase())) {
        res.status(409).json({ error: 'Já existe um usuário cadastrado com este e-mail.' });
        return;
      }

      const newUser = {
        id: `u-${Date.now()}`,
        name: name.trim(),
        email: email.trim().toLowerCase(),
        role,
        title: title?.trim() || role,
        active: true,
        passwordHash: hashPassword(password.trim()),
      };
      db.users.push(newUser);
      appendAuditLog(
        db,
        req.authUser!,
        'USUARIO_CRIADO',
        'user',
        newUser.id,
        `Novo usuário criado: ${newUser.name} (${newUser.role}).`,
      );
      saveDb(db);

      res.json({ user: toPublicUser(newUser), users: db.users.map(toPublicUser) });
    },
  );

  app.patch(
    '/api/users/:id',
    requireAuth,
    requireRole('manutencao'),
    (req: AuthenticatedRequest, res) => {
      const { active, role, title, newPassword } = req.body as {
        active?: boolean;
        role?: UserRole;
        title?: string;
        newPassword?: string;
      };
      const db = loadDb(req.clinicId!);
      const target = db.users.find((u) => u.id === req.params.id);
      if (!target) {
        res.status(404).json({ error: 'Usuário não encontrado.' });
        return;
      }

      if (typeof active === 'boolean') {
        if (target.id === req.authUser!.id && !active) {
          res.status(400).json({ error: 'Não é possível desativar o próprio usuário logado.' });
          return;
        }
        target.active = active;
      }
      if (role && ['operacao', 'gestor', 'manutencao'].includes(role)) {
        target.role = role;
      }
      if (typeof title === 'string' && title.trim()) {
        target.title = title.trim();
      }
      if (typeof newPassword === 'string' && newPassword.trim().length >= 4) {
        target.passwordHash = hashPassword(newPassword.trim());
      }

      appendAuditLog(
        db,
        req.authUser!,
        'USUARIO_ATUALIZADO',
        'user',
        target.id,
        `Cadastro de ${target.name} atualizado pela Manutenção (ativo: ${target.active}, perfil: ${target.role}).`,
      );
      saveDb(db);

      res.json({ user: toPublicUser(target), users: db.users.map(toPublicUser) });
    },
  );

  app.post(
    '/api/supplies',
    requireAuth,
    requireRole('manutencao'),
    (req: AuthenticatedRequest, res) => {
      const { code, name, category, unit, minStock, dailyAvgProvisional } = req.body as {
        code?: string;
        name?: string;
        category?: string;
        unit?: string;
        minStock?: number;
        dailyAvgProvisional?: number;
      };
      if (!code || !name || !unit) {
        res.status(400).json({ error: 'Código, nome e unidade são obrigatórios.' });
        return;
      }
      const db = loadDb(req.clinicId!);
      if (db.supplies.some((s) => s.code.toLowerCase() === code.trim().toLowerCase())) {
        res.status(409).json({ error: 'Já existe um insumo com este código.' });
        return;
      }
      const supply = {
        id: `ins-${Date.now()}`,
        code: code.trim().toUpperCase(),
        name: name.trim(),
        category: category?.trim() || 'Geral',
        unit: unit.trim(),
        minStock: Math.max(0, Number(minStock) || 0),
        dailyAvgProvisional: Math.max(0.1, Number(dailyAvgProvisional) || 1),
        createdAt: new Date().toISOString(),
      };
      db.supplies.push(supply);
      appendAuditLog(
        db,
        req.authUser!,
        'INSUMO_CADASTRADO',
        'supply',
        supply.id,
        `Insumo cadastrado: ${supply.code} — ${supply.name} (mín. ${supply.minStock} ${supply.unit}).`,
      );
      refreshDbRecommendations(db);
      saveDb(db);
      res.json({ supply, supplies: db.supplies });
    },
  );

  app.delete(
    '/api/supplies/:id',
    requireAuth,
    requireRole('manutencao'),
    (req: AuthenticatedRequest, res) => {
      const db = loadDb(req.clinicId!);
      const supply = db.supplies.find((s) => s.id === req.params.id);
      if (!supply) {
        res.status(404).json({ error: 'Insumo não encontrado no catálogo.' });
        return;
      }

      const activeStockQty = db.lots
        .filter((l) => l.supplyId === supply.id && l.quantity > 0)
        .reduce((sum, l) => sum + l.quantity, 0);
      if (activeStockQty > 0) {
        res.status(409).json({
          error: `Não é possível remover "${supply.name}" porque ainda existem ${activeStockQty} ${supply.unit} em estoque. Realize a baixa ou descarte antes de excluir.`,
        });
        return;
      }

      const activeQuarantine = db.quarantine.filter(
        (q) =>
          q.supplyId === supply.id &&
          (q.status === 'pendente_avaliacao' || q.status === 'em_quarentena'),
      );
      if (activeQuarantine.length > 0) {
        res.status(409).json({
          error: `Não é possível remover "${supply.name}" enquanto houver devolução ou item pendente em quarentena.`,
        });
        return;
      }

      const linkedKits = db.kits.filter((k) =>
        k.items.some(
          (it) =>
            it.supplyId === supply.id || it.allowedReplacementSupplyIds?.includes(supply.id),
        ),
      );
      if (linkedKits.length > 0) {
        res.status(409).json({
          error: `Não é possível remover "${supply.name}" porque ele está vinculado ao(s) kit(s): ${linkedKits.map((k) => k.name).join(', ')}. Remova o kit primeiro.`,
        });
        return;
      }

      const openQuotes = db.quotations.filter(
        (q) =>
          q.supplyId === supply.id &&
          (q.status === 'aguardando_aprovacao' || q.status === 'aprovada'),
      );
      if (openQuotes.length > 0) {
        res.status(409).json({
          error: `Não é possível remover "${supply.name}" porque há cotação em andamento (${openQuotes.map((q) => q.code).join(', ')}).`,
        });
        return;
      }

      db.supplies = db.supplies.filter((s) => s.id !== supply.id);
      db.lots = db.lots.filter((l) => l.supplyId !== supply.id);
      db.purchaseRecommendations = db.purchaseRecommendations.filter(
        (r) => r.supplyId !== supply.id,
      );

      appendAuditLog(
        db,
        req.authUser!,
        'INSUMO_REMOVIDO',
        'supply',
        supply.id,
        `Insumo removido do catálogo: ${supply.code} — ${supply.name}.`,
        `${supply.code} · ${supply.name}`,
        undefined,
      );
      refreshDbRecommendations(db);
      saveDb(db);

      res.json({
        removedId: supply.id,
        supplies: db.supplies,
        lots: db.lots,
        purchaseRecommendations: db.purchaseRecommendations,
      });
    },
  );

  app.post(
    '/api/suppliers',
    requireAuth,
    requireRole('manutencao', 'gestor'),
    (req: AuthenticatedRequest, res) => {
      const { name, cnpj, contactEmail, phone, avgLeadTimeHours } = req.body as {
        name?: string;
        cnpj?: string;
        contactEmail?: string;
        phone?: string;
        avgLeadTimeHours?: number;
      };
      if (!name || name.trim().length < 2) {
        res.status(400).json({ error: 'Informe a razão social/nome do fornecedor.' });
        return;
      }
      const db = loadDb(req.clinicId!);
      const supplier = {
        id: `sup-${Date.now()}`,
        name: name.trim(),
        cnpj: cnpj?.trim() || 'Não informado',
        contactEmail: contactEmail?.trim() || 'compras@fornecedor.com.br',
        phone: phone?.trim() || '(00) 0000-0000',
        avgLeadTimeHours: Math.max(1, Number(avgLeadTimeHours) || 36),
      };
      db.suppliers.push(supplier);
      appendAuditLog(
        db,
        req.authUser!,
        'FORNECEDOR_CADASTRADO',
        'supplier',
        supplier.id,
        `Fornecedor cadastrado: ${supplier.name} (lead time médio ${supplier.avgLeadTimeHours}h).`,
      );
      saveDb(db);
      res.json({ supplier, suppliers: db.suppliers });
    },
  );

  app.post(
    '/api/kits',
    requireAuth,
    requireRole('manutencao'),
    (req: AuthenticatedRequest, res) => {
      const { name, category, description, items } = req.body as {
        name?: string;
        category?: string;
        description?: string;
        items?: Array<{ supplyId: string; quantity: number; allowedReplacementSupplyIds?: string[] }>;
      };
      if (!name || !Array.isArray(items) || items.length === 0) {
        res.status(400).json({ error: 'Informe nome e ao menos um insumo para o kit.' });
        return;
      }
      const db = loadDb(req.clinicId!);
      const unknownItem = items.find((i) => !db.supplies.some((s) => s.id === i.supplyId));
      if (unknownItem) {
        res.status(400).json({ error: 'Um ou mais insumos informados no kit não existem no catálogo.' });
        return;
      }
      const kit = {
        id: `kit-${Date.now()}`,
        name: name.trim(),
        category: category?.trim() || 'Procedimentos',
        description: description?.trim() || `${items.length} itens configurados`,
        items: items.map((i) => ({
          supplyId: i.supplyId,
          quantity: Math.max(1, Number(i.quantity)),
          allowedReplacementSupplyIds: i.allowedReplacementSupplyIds,
        })),
        active: true,
      };
      db.kits.push(kit);
      appendAuditLog(
        db,
        req.authUser!,
        'KIT_CRIADO',
        'kit',
        kit.id,
        `Novo kit cadastrado: ${kit.name} (${kit.items.length} insumos).`,
      );
      refreshDbRecommendations(db);
      saveDb(db);
      res.json({ kit, kits: db.kits });
    },
  );

  app.patch(
    '/api/kits/:id',
    requireAuth,
    requireRole('manutencao'),
    (req: AuthenticatedRequest, res) => {
      const { active } = req.body as { active?: boolean };
      const db = loadDb(req.clinicId!);
      const kit = db.kits.find((k) => k.id === req.params.id);
      if (!kit) {
        res.status(404).json({ error: 'Kit não encontrado.' });
        return;
      }
      if (typeof active === 'boolean') {
        kit.active = active;
      }
      appendAuditLog(
        db,
        req.authUser!,
        'KIT_ATUALIZADO',
        'kit',
        kit.id,
        `Kit ${kit.name} ${kit.active ? 'ativado' : 'inativado'} por ${req.authUser!.name}.`,
      );
      saveDb(db);
      res.json({ kit, kits: db.kits });
    },
  );

  app.delete(
    '/api/kits/:id',
    requireAuth,
    requireRole('manutencao'),
    (req: AuthenticatedRequest, res) => {
      const db = loadDb(req.clinicId!);
      const kit = db.kits.find((k) => k.id === req.params.id);
      if (!kit) {
        res.status(404).json({ error: 'Kit não encontrado.' });
        return;
      }
      db.kits = db.kits.filter((k) => k.id !== kit.id);
      appendAuditLog(
        db,
        req.authUser!,
        'KIT_REMOVIDO',
        'kit',
        kit.id,
        `Kit de procedimentos removido: ${kit.name}.`,
        kit.name,
        undefined,
      );
      refreshDbRecommendations(db);
      saveDb(db);
      res.json({ removedId: kit.id, kits: db.kits });
    },
  );

  app.post(
    '/api/locations',
    requireAuth,
    requireRole('manutencao'),
    (req: AuthenticatedRequest, res) => {
      const { name, type } = req.body as {
        name?: string;
        type?: 'almoxarifado' | 'consultorio' | 'procedimentos';
      };
      if (!name || !type) {
        res.status(400).json({ error: 'Informe nome e tipo do local de estoque.' });
        return;
      }
      const db = loadDb(req.clinicId!);
      const loc = {
        id: `loc-${Date.now()}`,
        name: name.trim(),
        type,
        active: true,
      };
      db.locations.push(loc);
      appendAuditLog(
        db,
        req.authUser!,
        'LOCAL_CADASTRADO',
        'location',
        loc.id,
        `Novo local de estoque cadastrado: ${loc.name} (${loc.type}).`,
      );
      saveDb(db);
      res.json({ location: loc, locations: db.locations });
    },
  );

  app.post(
    '/api/import/csv',
    requireAuth,
    requireRole('manutencao'),
    (req: AuthenticatedRequest, res) => {
      const { csvText } = req.body as { csvText?: string };
      if (!csvText || typeof csvText !== 'string') {
        res.status(400).json({ error: 'Envie o conteúdo CSV para importação.' });
        return;
      }
      const parsed = parseAndValidateCsvImport(csvText);
      if (parsed.errors.length > 0 && parsed.validRows.length === 0) {
        res.status(400).json({ error: 'Nenhuma linha válida encontrada.', details: parsed.errors });
        return;
      }

      const db = loadDb(req.clinicId!);
      const nowIso = new Date().toISOString();
      let importedLots = 0;

      for (const row of parsed.validRows) {
        let supply = db.supplies.find((s) => s.code.toLowerCase() === row.code.toLowerCase());
        if (!supply) {
          supply = {
            id: `ins-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            code: row.code.toUpperCase(),
            name: row.name,
            category: row.category,
            unit: row.unit,
            minStock: row.minStock,
            dailyAvgProvisional: 1,
            createdAt: nowIso,
          };
          db.supplies.push(supply);
        }

        let loc = db.locations.find((l) => l.name.toLowerCase() === row.locationName.toLowerCase());
        if (!loc) loc = db.locations[0];

        let sup = db.suppliers.find((s) => s.name.toLowerCase() === row.supplierName.toLowerCase());
        if (!sup) sup = db.suppliers[0];

        const newLot: StockLot = {
          id: `lot-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          supplyId: supply.id,
          lotNumber: row.lotNumber.toUpperCase(),
          expiryDate: row.expiryDate,
          quantity: row.quantity,
          unitCost: row.unitCost,
          supplierId: sup.id,
          locationId: loc.id,
          inQuarantine: false,
          status: 'disponivel',
          createdAt: nowIso,
        };
        db.lots.push(newLot);
        importedLots += 1;
      }

      appendAuditLog(
        db,
        req.authUser!,
        'IMPORTACAO_CSV_MASSIVA',
        'import',
        `csv-${Date.now()}`,
        `Importação CSV concluída: ${importedLots} lote(s) importado(s), ${parsed.errors.length} linha(s) ignorada(s).`,
      );
      refreshDbRecommendations(db);
      saveDb(db);

      res.json({
        importedCount: importedLots,
        errors: parsed.errors,
        supplies: db.supplies,
        lots: db.lots,
      });
    },
  );

  app.patch(
    '/api/config',
    requireAuth,
    requireRole('manutencao', 'gestor'),
    (req: AuthenticatedRequest, res) => {
      const {
        clinicName,
        clinicCity,
        approvalThreshold,
        warningDays,
        criticalDays,
        quotationSlaHours,
      } = req.body as {
        clinicName?: string;
        clinicCity?: string;
        approvalThreshold?: number;
        warningDays?: number;
        criticalDays?: number;
        quotationSlaHours?: number;
      };
      const db = loadDb(req.clinicId!);
      const nextCrit =
        typeof criticalDays === 'number' && criticalDays > 0
          ? criticalDays
          : db.config.criticalDays;
      const nextWarn =
        typeof warningDays === 'number' && warningDays > 0 ? warningDays : db.config.warningDays;

      if (nextCrit >= nextWarn) {
        res.status(400).json({
          error:
            'Faixas de validade inválidas: o limite Crítico (dias) deve ser estritamente menor que o limite Atenção.',
        });
        return;
      }

      const before = JSON.stringify(db.config);
      if (typeof clinicName === 'string' && clinicName.trim()) {
        db.config.clinicName = clinicName.trim();
      }
      if (typeof clinicCity === 'string' && clinicCity.trim()) {
        db.config.clinicCity = clinicCity.trim();
      }
      if (typeof approvalThreshold === 'number' && approvalThreshold >= 0) {
        db.config.approvalThreshold = approvalThreshold;
      }
      db.config.warningDays = nextWarn;
      db.config.criticalDays = nextCrit;
      if (typeof quotationSlaHours === 'number' && quotationSlaHours > 0) {
        db.config.quotationSlaHours = quotationSlaHours;
      }

      appendAuditLog(
        db,
        req.authUser!,
        'PARAMETROS_ATUALIZADOS',
        'config',
        'system',
        `Parâmetros de governança atualizados por ${req.authUser!.name}.`,
        before,
        JSON.stringify(db.config),
      );
      saveDb(db);
      res.json({ config: db.config, auditLogs: db.auditLogs });
    },
  );

  return app;
}
