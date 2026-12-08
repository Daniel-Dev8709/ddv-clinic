import type { OfflineOperation, OfflineOperationType } from '../shared/types';

function getStorageKey(clinicId: string): string {
  return `ddv_clinic_offline_queue_${clinicId}`;
}

export function generateClientOperationId(prefix = 'op'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function loadOfflineQueue(clinicId: string): OfflineOperation[] {
  try {
    const raw = window.localStorage.getItem(getStorageKey(clinicId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as OfflineOperation[]) : [];
  } catch {
    return [];
  }
}

export function saveOfflineQueue(clinicId: string, ops: OfflineOperation[]): void {
  try {
    window.localStorage.setItem(getStorageKey(clinicId), JSON.stringify(ops));
  } catch {
    // Ignore quota errors cleanly
  }
}

export function enqueueOfflineOperation(params: {
  clinicId: string;
  type: OfflineOperationType;
  label: string;
  userId: string;
  userName: string;
  payload: Record<string, unknown>;
  clientOperationId?: string;
}): { queue: OfflineOperation[]; operation: OfflineOperation } {
  const existing = loadOfflineQueue(params.clinicId);
  const operation: OfflineOperation = {
    clientOperationId: params.clientOperationId || generateClientOperationId(params.type),
    clinicId: params.clinicId,
    type: params.type,
    label: params.label,
    createdAt: new Date().toISOString(),
    userId: params.userId,
    userName: params.userName,
    payload: params.payload,
    syncStatus: 'aguardando_sincronizacao',
  };
  const next = [operation, ...existing];
  saveOfflineQueue(params.clinicId, next);
  return { queue: next, operation };
}

export function updateOfflineQueueStatus(
  clinicId: string,
  updates: Array<{
    clientOperationId: string;
    syncStatus: OfflineOperation['syncStatus'];
    serverMessage?: string;
    conflictDetails?: string;
  }>,
): OfflineOperation[] {
  const current = loadOfflineQueue(clinicId);
  const map = new Map(updates.map((u) => [u.clientOperationId, u]));
  const next = current.map((op) => {
    const u = map.get(op.clientOperationId);
    if (!u) return op;
    return {
      ...op,
      syncStatus: u.syncStatus,
      serverMessage: u.serverMessage,
      conflictDetails: u.conflictDetails,
      syncedAt: u.syncStatus === 'sincronizado' ? new Date().toISOString() : op.syncedAt,
    };
  });
  saveOfflineQueue(clinicId, next);
  return next;
}

export function removeOfflineOperation(
  clinicId: string,
  clientOperationId: string,
): OfflineOperation[] {
  const next = loadOfflineQueue(clinicId).filter(
    (op) => op.clientOperationId !== clientOperationId,
  );
  saveOfflineQueue(clinicId, next);
  return next;
}

export function clearSyncedOfflineOperations(clinicId: string): OfflineOperation[] {
  const next = loadOfflineQueue(clinicId).filter((op) => op.syncStatus !== 'sincronizado');
  saveOfflineQueue(clinicId, next);
  return next;
}
