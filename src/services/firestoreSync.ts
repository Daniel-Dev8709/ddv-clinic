import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  AuditLog,
  ClinicBootstrapPayload,
  ClinicLocation,
  InventorySession,
  ProcedureKit,
  QuarantineEntry,
  Quotation,
  StockLot,
  StockMovement,
  StockReceipt,
  Supplier,
  Supply,
  SystemConfig,
} from '../shared/types';

export interface CloudClinicSummary {
  clinicId: string;
  clinicName: string;
  clinicCity: string;
  clinicCnpj?: string;
  accessKeyHandle: string;
}

export interface CloudClinicHydrationPayload {
  clinicId: string;
  clinicName: string;
  clinicCity: string;
  clinicCnpj?: string;
  accessKeyHandle: string;
  config: Partial<SystemConfig>;
  supplies: Supply[];
  lots: StockLot[];
  kits: ProcedureKit[];
  locations: ClinicLocation[];
  suppliers: Supplier[];
  movements: StockMovement[];
  receipts: StockReceipt[];
  quarantine: QuarantineEntry[];
  quotations: Quotation[];
  inventories: InventorySession[];
  auditLogs: AuditLog[];
}

function clampStr(val: unknown, max: number, fallback = '', min = 0): string {
  const raw = typeof val === 'string' ? val.trim() : '';
  const chosen = raw.length >= min ? raw : fallback;
  return chosen.slice(0, max);
}

function safeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 80) || 'item';
}

function cleanHandle(raw: string): string {
  return raw
    .trim()
    .replace(/^@+/, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, '-')
    .replace(/[^A-Za-z0-9._-]/g, '')
    .toUpperCase()
    .slice(0, 32);
}

function stripUndefined<T>(obj: T): T {
  if (Array.isArray(obj)) {
    return obj.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (obj && typeof obj === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefined(v);
      }
    }
    return out as T;
  }
  return obj;
}

// Track synced document hashes per clinic in memory to avoid redundant Firestore writes (quota efficiency)
const syncedClinicFingerprints = new Map<string, Map<string, string>>();

function getClinicCache(clinicId: string): Map<string, string> {
  let cache = syncedClinicFingerprints.get(clinicId);
  if (!cache) {
    cache = new Map<string, string>();
    syncedClinicFingerprints.set(clinicId, cache);
  }
  return cache;
}

export async function syncUserProfile(user: User, lastClinicId?: string): Promise<void> {
  const uid = user.uid;
  const publicPath = `users/${uid}`;
  const privatePath = `users/${uid}/private/info`;
  const displayName = clampStr(user.displayName || user.email?.split('@')[0], 100, 'Usuário');
  const email = clampStr(user.email, 180, 'usuario@clinica.local');

  try {
    const pubRef = doc(db, 'users', uid);
    const pubSnap = await getDoc(pubRef);
    if (!pubSnap.exists()) {
      await setDoc(pubRef, {
        uid,
        displayName,
        ...(lastClinicId ? { lastClinicId: safeId(lastClinicId) } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (lastClinicId) {
      await updateDoc(pubRef, {
        displayName,
        lastClinicId: safeId(lastClinicId),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, publicPath);
  }

  try {
    const privRef = doc(db, 'users', uid, 'private', 'info');
    const privSnap = await getDoc(privRef);
    if (!privSnap.exists()) {
      await setDoc(privRef, {
        ownerId: uid,
        email,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (privSnap.data().email !== email) {
      await updateDoc(privRef, {
        email,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, privatePath);
  }
}

export async function listOwnedCloudClinics(uid: string): Promise<CloudClinicSummary[]> {
  const path = 'clinics';
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(12));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        clinicId: String(data.clinicId || d.id),
        clinicName: String(data.clinicName || d.id),
        clinicCity: String(data.clinicCity || ''),
        clinicCnpj: data.clinicCnpj ? String(data.clinicCnpj) : undefined,
        accessKeyHandle: String(data.accessKeyHandle || ''),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function pushClinicWorkspaceToCloud(params: {
  uid: string;
  accessKeyHandle: string;
  data: ClinicBootstrapPayload;
  force?: boolean;
}): Promise<{ writtenCount: number }> {
  const { uid, data, force } = params;
  const clinicId = safeId(data.clinicId);
  const handle = cleanHandle(params.accessKeyHandle || clinicId);
  if (handle.length < 4) return { writtenCount: 0 };

  const cache = getClinicCache(clinicId);
  if (force) cache.clear();

  let writtenCount = 0;

  // Step 1: Ensure parent clinic document & atomic global accessKey reservation exist
  const clinicRef = doc(db, 'clinics', clinicId);
  const clinicConfig = stripUndefined({ ...data.config });
  const masterSig = JSON.stringify({
    name: data.config.clinicName,
    city: data.config.clinicCity,
    cnpj: data.config.clinicCnpj || '',
    config: clinicConfig,
  });

  const safeClinicName = clampStr(data.config.clinicName, 140, 'Minha Clínica', 3);
  const safeClinicCity = clampStr(data.config.clinicCity, 120, 'Brasil', 2);
  const safeClinicCnpj = data.config.clinicCnpj
    ? clampStr(data.config.clinicCnpj, 24)
    : '';

  try {
    const clinicSnap = await getDoc(clinicRef);
    if (!clinicSnap.exists()) {
      const keyRef = doc(db, 'accessKeys', handle);
      let shouldReserveKey = false;
      try {
        const keySnap = await getDoc(keyRef);
        shouldReserveKey = !keySnap.exists();
      } catch {
        // Handle already reserved by another account; skip re-creating accessKey doc
        shouldReserveKey = false;
      }

      const initBatch = writeBatch(db);
      initBatch.set(clinicRef, {
        clinicId,
        ownerId: uid,
        clinicName: safeClinicName,
        clinicCity: safeClinicCity,
        ...(safeClinicCnpj ? { clinicCnpj: safeClinicCnpj } : {}),
        accessKeyHandle: handle,
        config: clinicConfig,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      if (shouldReserveKey) {
        initBatch.set(keyRef, {
          handle,
          clinicId,
          ownerId: uid,
          createdAt: serverTimestamp(),
        });
      }
      await initBatch.commit();
      cache.set('__master__', masterSig);
      writtenCount += shouldReserveKey ? 2 : 1;
    } else if (
      clinicSnap.data().ownerId === uid &&
      cache.get('__master__') !== masterSig
    ) {
      await updateDoc(clinicRef, {
        clinicName: safeClinicName,
        clinicCity: safeClinicCity,
        ...(safeClinicCnpj ? { clinicCnpj: safeClinicCnpj } : {}),
        config: clinicConfig,
        updatedAt: serverTimestamp(),
      });
      cache.set('__master__', masterSig);
      writtenCount += 1;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `clinics/${clinicId}`);
  }

  // Helper to commit writes in chunks <= 400 ops
  type PendingOp = () => Promise<void>;
  const pendingWrites: Array<{
    sub: string;
    id: string;
    sig: string;
    createData: Record<string, unknown>;
    updateData?: Record<string, unknown>;
    immutable?: boolean;
  }> = [];

  // Supplies
  for (const s of data.supplies) {
    const id = safeId(s.id);
    const core = {
      code: clampStr(s.code, 40, id, 1),
      name: clampStr(s.name, 140, 'Insumo', 2),
      category: clampStr(s.category, 80, 'Geral', 1),
      unit: clampStr(s.unit, 32, 'un', 1),
      minStock: Math.max(0, Number(s.minStock) || 0),
      dailyAvgProvisional: Math.max(0, Number(s.dailyAvgProvisional) || 0),
      active: true,
    };
    const sig = JSON.stringify(core);
    if (cache.get(`supplies/${id}`) !== sig) {
      pendingWrites.push({
        sub: 'supplies',
        id,
        sig,
        createData: {
          id,
          clinicId,
          ownerId: uid,
          ...core,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        updateData: { ...core, updatedAt: serverTimestamp() },
      });
    }
  }

  // Lots
  for (const l of data.lots) {
    const id = safeId(l.id);
    const status =
      l.status === 'pendente_conferencia' ||
      l.status === 'bloqueado' ||
      l.status === 'em_quarentena'
        ? l.status
        : 'disponivel';
    const core = {
      lotNumber: clampStr(l.lotNumber, 64, 'LOTE'),
      expiryDate: clampStr(l.expiryDate, 20, '2099-12-31'),
      quantity: Math.max(0, Number(l.quantity) || 0),
      unitCost: Math.max(0, Number(l.unitCost) || 0),
      supplierId: clampStr(l.supplierId, 80, ''),
      locationId: clampStr(l.locationId, 80, ''),
      status,
    };
    const sig = JSON.stringify({ supplyId: safeId(l.supplyId), ...core });
    if (cache.get(`lots/${id}`) !== sig) {
      pendingWrites.push({
        sub: 'lots',
        id,
        sig,
        createData: {
          id,
          clinicId,
          ownerId: uid,
          supplyId: safeId(l.supplyId),
          ...core,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        updateData: { ...core, updatedAt: serverTimestamp() },
      });
    }
  }

  // Kits
  for (const k of data.kits) {
    const id = safeId(k.id);
    const core = {
      name: clampStr(k.name, 140, 'Kit', 2),
      category: clampStr(k.category, 80, 'Procedimento', 1),
      description: clampStr(k.description, 400, ''),
      items: stripUndefined((k.items || []).slice(0, 50)),
      active: k.active !== false,
    };
    const sig = JSON.stringify(core);
    if (cache.get(`kits/${id}`) !== sig) {
      pendingWrites.push({
        sub: 'kits',
        id,
        sig,
        createData: {
          id,
          clinicId,
          ownerId: uid,
          ...core,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        updateData: { ...core, updatedAt: serverTimestamp() },
      });
    }
  }

  // Locations
  for (const loc of data.locations) {
    const id = safeId(loc.id);
    const core = {
      name: clampStr(loc.name, 100, 'Sala', 2),
      ...(loc.type ? { type: clampStr(loc.type, 40) } : {}),
    };
    const sig = JSON.stringify(core);
    if (cache.get(`locations/${id}`) !== sig) {
      pendingWrites.push({
        sub: 'locations',
        id,
        sig,
        createData: {
          id,
          clinicId,
          ownerId: uid,
          ...core,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        updateData: { ...core, updatedAt: serverTimestamp() },
      });
    }
  }

  // Suppliers
  for (const sup of data.suppliers) {
    const id = safeId(sup.id);
    const core = {
      name: clampStr(sup.name, 140, 'Fornecedor', 2),
      ...(typeof sup.avgLeadTimeHours === 'number'
        ? { leadTimeHours: Math.max(0, sup.avgLeadTimeHours) }
        : {}),
    };
    const sig = JSON.stringify(core);
    if (cache.get(`suppliers/${id}`) !== sig) {
      pendingWrites.push({
        sub: 'suppliers',
        id,
        sig,
        createData: {
          id,
          clinicId,
          ownerId: uid,
          ...core,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        updateData: { ...core, updatedAt: serverTimestamp() },
      });
    }
  }

  // Immutable movements (bounded recent 100)
  for (const mov of data.movements.slice(0, 100)) {
    const id = safeId(mov.id);
    const key = `movements/${id}`;
    if (!cache.has(key)) {
      pendingWrites.push({
        sub: 'movements',
        id,
        sig: '1',
        immutable: true,
        createData: {
          id,
          clinicId,
          ownerId: uid,
          type: clampStr(mov.type, 40, 'baixa_kit'),
          timestamp: clampStr(mov.timestamp, 40, new Date().toISOString()),
          userName: clampStr(mov.userName, 100, 'Equipe'),
          userRole:
            mov.userRole === 'gestor' || mov.userRole === 'operacao' ? mov.userRole : 'manutencao',
          payload: stripUndefined({ ...mov }),
          createdAt: serverTimestamp(),
        },
      });
    }
  }

  // Operational collections (receipts, quarantine, quotations, inventories)
  const opSets: Array<{ sub: string; rows: Array<{ id: string; status?: string }> }> = [
    { sub: 'receipts', rows: (data.receipts || []).slice(0, 100) },
    { sub: 'quarantine', rows: (data.quarantine || []).slice(0, 100) },
    { sub: 'quotations', rows: (data.quotations || []).slice(0, 100) },
    { sub: 'inventories', rows: (data.inventories || []).slice(0, 100) },
  ];

  for (const set of opSets) {
    for (const row of set.rows) {
      const id = safeId(row.id);
      const status = clampStr(row.status, 60, 'pendente');
      const payload = stripUndefined({ ...row });
      const sig = JSON.stringify({ status, payload });
      if (cache.get(`${set.sub}/${id}`) !== sig) {
        pendingWrites.push({
          sub: set.sub,
          id,
          sig,
          createData: {
            id,
            clinicId,
            ownerId: uid,
            status,
            payload,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
          updateData: { status, payload, updatedAt: serverTimestamp() },
        });
      }
    }
  }

  // Immutable auditLogs (bounded recent 100)
  for (const log of (data.auditLogs || []).slice(0, 100)) {
    const id = safeId(log.id);
    const key = `auditLogs/${id}`;
    if (!cache.has(key)) {
      pendingWrites.push({
        sub: 'auditLogs',
        id,
        sig: '1',
        immutable: true,
        createData: {
          id,
          clinicId,
          ownerId: uid,
          timestamp: clampStr(log.timestamp, 40, new Date().toISOString()),
          userName: clampStr(log.userName, 100, 'Sistema'),
          userRole:
            log.userRole === 'gestor' || log.userRole === 'operacao' ? log.userRole : 'manutencao',
          action: clampStr(log.action, 80, 'ACAO'),
          entityType: clampStr(log.entityType, 60, 'clinica'),
          entityId: clampStr(log.entityId, 100, clinicId),
          summary: clampStr(log.summary, 500, 'Registro de auditoria'),
          createdAt: serverTimestamp(),
        },
      });
    }
  }

  // Apply pending upserts safely respecting create vs update rules
  const tasks: PendingOp[] = pendingWrites.map((item) => async () => {
    const path = `clinics/${clinicId}/${item.sub}/${item.id}`;
    const ref = doc(db, 'clinics', clinicId, item.sub, item.id);
    try {
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        await setDoc(ref, item.createData);
        writtenCount += 1;
      } else if (!item.immutable && item.updateData) {
        await updateDoc(ref, item.updateData);
        writtenCount += 1;
      }
      cache.set(`${item.sub}/${item.id}`, item.sig);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  });

  // Execute in parallel batches of 10 to stay fast and responsive
  for (let i = 0; i < tasks.length; i += 10) {
    await Promise.all(tasks.slice(i, i + 10).map((fn) => fn()));
  }

  // Remove deleted supplies & kits from cloud if previously synced in this session
  const activeSupplyKeys = new Set(data.supplies.map((s) => `supplies/${safeId(s.id)}`));
  const activeKitKeys = new Set(data.kits.map((k) => `kits/${safeId(k.id)}`));
  for (const cachedKey of Array.from(cache.keys())) {
    if (cachedKey.startsWith('supplies/') && !activeSupplyKeys.has(cachedKey)) {
      const id = cachedKey.slice('supplies/'.length);
      try {
        await deleteDoc(doc(db, 'clinics', clinicId, 'supplies', id));
        cache.delete(cachedKey);
        writtenCount += 1;
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, `clinics/${clinicId}/${cachedKey}`);
      }
    }
    if (cachedKey.startsWith('kits/') && !activeKitKeys.has(cachedKey)) {
      const id = cachedKey.slice('kits/'.length);
      try {
        await deleteDoc(doc(db, 'clinics', clinicId, 'kits', id));
        cache.delete(cachedKey);
        writtenCount += 1;
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, `clinics/${clinicId}/${cachedKey}`);
      }
    }
  }

  return { writtenCount };
}

export async function loadClinicWorkspaceFromCloud(
  uid: string,
  clinicId: string,
): Promise<CloudClinicHydrationPayload | null> {
  const safeClinicId = safeId(clinicId);
  const clinicPath = `clinics/${safeClinicId}`;

  try {
    const clinicSnap = await getDoc(doc(db, 'clinics', safeClinicId));
    if (!clinicSnap.exists()) return null;
    const cData = clinicSnap.data();

    const readSub = async (sub: string, maxRows = 200) => {
      const q = query(
        collection(db, 'clinics', safeClinicId, sub),
        where('ownerId', '==', uid),
        limit(maxRows),
      );
      const snap = await getDocs(q);
      return snap.docs.map((d) => d.data());
    };

    const [
      suppliesRaw,
      lotsRaw,
      kitsRaw,
      locationsRaw,
      suppliersRaw,
      movementsRaw,
      receiptsRaw,
      quarantineRaw,
      quotationsRaw,
      inventoriesRaw,
      auditLogsRaw,
    ] = await Promise.all([
      readSub('supplies', 300),
      readSub('lots', 400),
      readSub('kits', 200),
      readSub('locations', 100),
      readSub('suppliers', 100),
      readSub('movements', 200),
      readSub('receipts', 200),
      readSub('quarantine', 200),
      readSub('quotations', 200),
      readSub('inventories', 200),
      readSub('auditLogs', 200),
    ]);

    return {
      clinicId: String(cData.clinicId || safeClinicId),
      clinicName: String(cData.clinicName || 'Minha Clínica'),
      clinicCity: String(cData.clinicCity || ''),
      clinicCnpj: cData.clinicCnpj ? String(cData.clinicCnpj) : undefined,
      accessKeyHandle: String(cData.accessKeyHandle || safeClinicId.toUpperCase()),
      config: (cData.config || {}) as Partial<SystemConfig>,
      supplies: suppliesRaw.map((s) => ({
        id: String(s.id),
        code: String(s.code),
        name: String(s.name),
        category: String(s.category),
        unit: String(s.unit),
        minStock: Number(s.minStock) || 0,
        dailyAvgProvisional: Number(s.dailyAvgProvisional) || 0,
        createdAt: new Date().toISOString(),
      })) as Supply[],
      lots: lotsRaw.map((l) => ({
        id: String(l.id),
        supplyId: String(l.supplyId),
        lotNumber: String(l.lotNumber),
        expiryDate: String(l.expiryDate),
        quantity: Number(l.quantity) || 0,
        unitCost: Number(l.unitCost) || 0,
        supplierId: String(l.supplierId || ''),
        locationId: String(l.locationId || ''),
        status: l.status as StockLot['status'],
      })) as StockLot[],
      kits: kitsRaw.map((k) => ({
        id: String(k.id),
        name: String(k.name),
        category: String(k.category),
        description: String(k.description || ''),
        items: Array.isArray(k.items) ? k.items : [],
        active: k.active !== false,
      })) as ProcedureKit[],
      locations: locationsRaw.map((loc) => ({
        id: String(loc.id),
        name: String(loc.name),
        type: loc.type ? String(loc.type) : 'sala',
      })) as ClinicLocation[],
      suppliers: suppliersRaw.map((sup) => ({
        id: String(sup.id),
        name: String(sup.name),
        cnpj: '',
        contactEmail: '',
        phone: '',
        avgLeadTimeHours: Number(sup.leadTimeHours) || 24,
      })) as Supplier[],
      movements: movementsRaw.map((m) => (m.payload || m) as StockMovement),
      receipts: receiptsRaw.map((r) => (r.payload || r) as StockReceipt),
      quarantine: quarantineRaw.map((q) => (q.payload || q) as QuarantineEntry),
      quotations: quotationsRaw.map((q) => (q.payload || q) as Quotation),
      inventories: inventoriesRaw.map((i) => (i.payload || i) as InventorySession),
      auditLogs: auditLogsRaw.map((a) => ({
        id: String(a.id),
        timestamp: String(a.timestamp),
        userId: 'cloud',
        userName: String(a.userName),
        userRole: a.userRole as AuditLog['userRole'],
        action: String(a.action),
        entityType: String(a.entityType),
        entityId: String(a.entityId),
        summary: String(a.summary),
      })) as AuditLog[],
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, clinicPath);
  }
}
