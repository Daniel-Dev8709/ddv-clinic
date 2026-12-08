import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';

const TEMP_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ddv-clinic-test-'));
process.env.CLINIC_DATA_DIR = TEMP_DATA_DIR;

const { createApiApp } = await import('./api');
const { clearStoreCache } = await import('./store');

let server: Server;
let baseUrl = '';

async function apiFetch<T = Record<string, unknown>>(
  route: string,
  options: RequestInit & { token?: string } = {},
): Promise<{ status: number; data: T }> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (options.token) {
    headers.set('Authorization', `Bearer ${options.token}`);
  }
  const res = await fetch(`${baseUrl}${route}`, { ...options, headers });
  const data = (await res.json().catch(() => ({}))) as T;
  return { status: res.status, data };
}

async function setupDemoTokens() {
  const camilaSetup = await apiFetch<{ token: string }>('/api/auth/setup', {
    method: 'POST',
    body: JSON.stringify({
      clinicId: 'ddv-salvador',
      password: 'demo-pass',
      targetEmail: 'operacao@ddvclinic.com.br',
    }),
  });
  assert.equal(camilaSetup.status, 200);

  const robertoLogin = await apiFetch<{ token: string }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      clinicId: 'ddv-salvador',
      identifier: 'gestor@ddvclinic.com.br',
      password: 'demo-pass',
    }),
  });
  assert.equal(robertoLogin.status, 200);

  const adminLogin = await apiFetch<{ token: string }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      clinicId: 'ddv-salvador',
      identifier: 'manutencao@ddvclinic.com.br',
      password: 'demo-pass',
    }),
  });
  assert.equal(adminLogin.status, 200);

  return {
    camilaToken: camilaSetup.data.token,
    robertoToken: robertoLogin.data.token,
    adminToken: adminLogin.data.token,
  };
}

beforeEach(async () => {
  clearStoreCache();
  fs.rmSync(TEMP_DATA_DIR, { recursive: true, force: true });
  fs.mkdirSync(TEMP_DATA_DIR, { recursive: true });

  if (!server) {
    const app = createApiApp();
    server = await new Promise<Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = server.address();
    if (addr && typeof addr === 'object') {
      baseUrl = `http://127.0.0.1:${addr.port}`;
    }
  }
});

after(async () => {
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  fs.rmSync(TEMP_DATA_DIR, { recursive: true, force: true });
});

test('1.1 Stock Entry: validates normal, pending/divergent (blocked until validated), and expired rejection', async () => {
  const { camilaToken } = await setupDemoTokens();

  // Expired receipt is blocked (E02)
  const expiredEntry = await apiFetch<{ error: string }>('/api/stock/entry', {
    method: 'POST',
    token: camilaToken,
    body: JSON.stringify({
      supplyId: 'ins-004',
      lotNumber: 'LOT-EXP-99',
      expiryDate: '2020-01-01',
      unitCost: 15,
      requestedQuantity: 10,
      receivedQuantity: 10,
      supplierId: 'sup-bahia',
      locationId: 'loc-central',
    }),
  });
  assert.equal(expiredEntry.status, 400);

  // Divergent / pending inspection stays outside available FEFO stock until validated
  const pendingEntry = await apiFetch<{
    receipt: { id: string; status: string };
    lot: { id: string; status: string; quantity: number };
  }>('/api/stock/entry', {
    method: 'POST',
    token: camilaToken,
    body: JSON.stringify({
      supplyId: 'ins-004',
      lotNumber: 'LOT-DIV-55',
      expiryDate: '2028-05-01',
      unitCost: 18,
      requestedQuantity: 10,
      receivedQuantity: 8,
      damagedQuantity: 2,
      condition: 'divergente',
      invoiceNumber: 'NF-5501',
      supplierId: 'sup-bahia',
      locationId: 'loc-central',
      pendingInspection: true,
    }),
  });
  assert.equal(pendingEntry.status, 200);
  assert.equal(pendingEntry.data.receipt.status, 'pendente_conferencia');
  assert.equal(pendingEntry.data.lot.status, 'pendente_conferencia');

  // Validate receipt releasing usable 6 units
  const validated = await apiFetch<{
    receipt: { status: string };
    lots: Array<{ id: string; status: string; quantity: number }>;
  }>(`/api/stock/receipts/${pendingEntry.data.receipt.id}/validate`, {
    method: 'POST',
    token: camilaToken,
    body: JSON.stringify({
      action: 'aprovar',
      releaseQuantity: 6,
      note: '6 pares íntegros liberados após conferência.',
    }),
  });
  assert.equal(validated.status, 200);
  assert.equal(validated.data.receipt.status, 'validada');
  const updatedLot = validated.data.lots.find((l) => l.id === pendingEntry.data.lot.id)!;
  assert.equal(updatedLot.status, 'disponivel');
  assert.equal(updatedLot.quantity, 6);
});

test('1.2 Kit Dispense: FEFO ordering, E01/E02/E04 blocks, and E03 substitution rules', async () => {
  const { camilaToken } = await setupDemoTokens();

  // Normal dispense of kit-preenchimento with procedureReference (picks earliest lot lot-ah92 first)
  const okDispense = await apiFetch<{
    movement: {
      id: string;
      procedureReference: string;
      items: Array<{ lotNumber: string; previousBalance: number; newBalance: number }>;
    };
  }>('/api/kits/dispense', {
    method: 'POST',
    token: camilaToken,
    body: JSON.stringify({
      kitId: 'kit-preenchimento',
      locationId: 'loc-proc1',
      procedureReference: 'PROC-TEST-01',
    }),
  });
  assert.equal(okDispense.status, 200);
  assert.equal(okDispense.data.movement.procedureReference, 'PROC-TEST-01');
  assert.equal(okDispense.data.movement.items[0].lotNumber, 'LOT-AH92');
  assert.equal(okDispense.data.movement.items[0].previousBalance, 4);
  assert.equal(okDispense.data.movement.items[0].newBalance, 3);

  // E03 unauthorized substitution (incompatible category) must be blocked
  const badE03 = await apiFetch<{ error: string }>('/api/kits/dispense', {
    method: 'POST',
    token: camilaToken,
    body: JSON.stringify({
      kitId: 'kit-preenchimento',
      locationId: 'loc-proc1',
      overrides: [
        {
          originalSupplyId: 'ins-001',
          replacementSupplyId: 'ins-004',
          quantity: 1,
        },
      ],
      exceptionJustification: 'Teste categoria errada',
    }),
  });
  assert.equal(badE03.status, 400);
  assert.match(badE03.data.error, /E03/);

  // E03 authorized substitution (ins-001 -> ins-002 allowed on kit-preenchimento) succeeds with justification
  const okE03 = await apiFetch<{ movement: { id: string } }>('/api/kits/dispense', {
    method: 'POST',
    token: camilaToken,
    body: JSON.stringify({
      kitId: 'kit-preenchimento',
      locationId: 'loc-proc1',
      overrides: [
        {
          originalSupplyId: 'ins-001',
          replacementSupplyId: 'ins-002',
          quantity: 1,
        },
      ],
      exceptionJustification: 'Preferência clínica do protocolo',
    }),
  });
  assert.equal(okE03.status, 200);

  // Deplete ins-001 completely to trigger E01/E02
  for (let i = 0; i < 10; i++) {
    await apiFetch('/api/kits/dispense', {
      method: 'POST',
      token: camilaToken,
      body: JSON.stringify({
        kitId: 'kit-preenchimento',
        locationId: 'loc-proc1',
      }),
    });
  }
  const depleted = await apiFetch<{ error: string }>('/api/kits/dispense', {
    method: 'POST',
    token: camilaToken,
    body: JSON.stringify({
      kitId: 'kit-preenchimento',
      locationId: 'loc-proc1',
    }),
  });
  assert.equal(depleted.status, 409);
  assert.match(depleted.data.error, /E01|E02|E04/);
});

test('1.3 Return of Leftovers: never auto-reintegrates; 5-state evaluation workflow controls stock', async () => {
  const { camilaToken } = await setupDemoTokens();

  const beforeBoot = await apiFetch<{ lots: Array<{ id: string; quantity: number }> }>('/api/bootstrap', {
    token: camilaToken,
  });
  const lotBefore = beforeBoot.data.lots.find((l) => l.id === 'lot-ld11')!;

  // Step 1: Register return -> must NOT increase lot.quantity!
  const retRes = await apiFetch<{
    entry: { id: string; status: string };
    lots: Array<{ id: string; quantity: number }>;
  }>('/api/quarantine/return', {
    method: 'POST',
    token: camilaToken,
    body: JSON.stringify({
      lotId: 'lot-ld11',
      quantity: 2,
      initialStatus: 'pendente_avaliacao',
      conditionAssessment: 'Tubete lacrado, caixa intacta',
      reason: 'Sobra de procedimento odontológico',
    }),
  });
  assert.equal(retRes.status, 200);
  assert.equal(retRes.data.entry.status, 'pendente_avaliacao');
  assert.equal(retRes.data.lots.find((l) => l.id === 'lot-ld11')!.quantity, lotBefore.quantity);

  // Step 2: Approve reintegration -> NOW lot.quantity increments by 2
  const approveRes = await apiFetch<{
    entry: { status: string };
    lots: Array<{ id: string; quantity: number }>;
  }>(`/api/quarantine/${retRes.data.entry.id}/resolve`, {
    method: 'POST',
    token: camilaToken,
    body: JSON.stringify({
      action: 'aprovar_reintegracao',
      note: 'Lacre íntegro e temperatura conferida.',
    }),
  });
  assert.equal(approveRes.status, 200);
  assert.equal(approveRes.data.entry.status, 'aprovado_reintegracao');
  assert.equal(
    approveRes.data.lots.find((l) => l.id === 'lot-ld11')!.quantity,
    lotBefore.quantity + 2,
  );

  // Step 3: Register another return and move to bloqueado -> rejeitado_reutilizacao (stock unchanged)
  const ret2 = await apiFetch<{ entry: { id: string } }>('/api/quarantine/return', {
    method: 'POST',
    token: camilaToken,
    body: JSON.stringify({
      lotId: 'lot-ld11',
      quantity: 1,
      initialStatus: 'bloqueado',
      reason: 'Rótulo borrado',
    }),
  });
  assert.equal(ret2.status, 200);

  const rejectRes = await apiFetch<{
    entry: { status: string };
    lots: Array<{ id: string; quantity: number }>;
  }>(`/api/quarantine/${ret2.data.entry.id}/resolve`, {
    method: 'POST',
    token: camilaToken,
    body: JSON.stringify({ action: 'rejeitar', note: 'Descartado por falta de rastreabilidade.' }),
  });
  assert.equal(rejectRes.status, 200);
  assert.equal(rejectRes.data.entry.status, 'rejeitado_reutilizacao');
  assert.equal(
    rejectRes.data.lots.find((l) => l.id === 'lot-ld11')!.quantity,
    lotBefore.quantity + 2,
  );
});

test('1.4 & 5 & 6 Inventory approval, Purchase Recommendations conversion, and Quotation rules', async () => {
  const { camilaToken, robertoToken } = await setupDemoTokens();

  // Inventory with divergence without justification must fail
  const badInv = await apiFetch<{ error: string }>('/api/inventories', {
    method: 'POST',
    token: camilaToken,
    body: JSON.stringify({
      locationId: 'loc-central',
      counts: [{ lotId: 'lot-lv08', countedQuantity: 72, itemCondition: 'ok' }],
      justification: '',
    }),
  });
  assert.equal(badInv.status, 400);

  // Inventory with divergence + justification waits for manager approval
  const subInv = await apiFetch<{ session: { id: string; status: string } }>('/api/inventories', {
    method: 'POST',
    token: camilaToken,
    body: JSON.stringify({
      locationId: 'loc-central',
      counts: [{ lotId: 'lot-lv08', countedQuantity: 72, itemCondition: 'ok' }],
      justification: 'Caixas abertas para reposição emergencial.',
    }),
  });
  assert.equal(subInv.status, 200);
  assert.equal(subInv.data.session.status, 'aguardando_aprovacao');

  const decInv = await apiFetch<{
    session: { status: string };
    lots: Array<{ id: string; quantity: number }>;
  }>(`/api/inventories/${subInv.data.session.id}/decide`, {
    method: 'POST',
    token: robertoToken,
    body: JSON.stringify({ decision: 'aprovado', reviewNote: 'Confirmado.' }),
  });
  assert.equal(decInv.status, 200);
  assert.equal(decInv.data.session.status, 'aprovado');
  assert.equal(decInv.data.lots.find((l) => l.id === 'lot-lv08')!.quantity, 72);

  // Recommendation conversion to quotation
  const boot = await apiFetch<{
    purchaseRecommendations: Array<{ id: string; status: string }>;
  }>('/api/bootstrap', { token: robertoToken });
  const pendingRec = boot.data.purchaseRecommendations.find((r) => r.status === 'pendente_revisao');
  assert.ok(pendingRec);

  const convRes = await apiFetch<{
    recommendation: { status: string; approvedQuantity: number };
    quotation: { id: string; code: string };
  }>(`/api/recommendations/${pendingRec.id}/decide`, {
    method: 'POST',
    token: robertoToken,
    body: JSON.stringify({ decision: 'converter_cotacao', approvedQuantity: 25 }),
  });
  assert.equal(convRes.status, 200);
  assert.equal(convRes.data.recommendation.status, 'convertida_cotacao');
  assert.equal(convRes.data.recommendation.approvedQuantity, 25);
  assert.ok(convRes.data.quotation.code.startsWith('COT-'));

  // Non-cheapest quotation without justification must fail
  const badQuote = await apiFetch<{ error: string }>('/api/quotations', {
    method: 'POST',
    token: robertoToken,
    body: JSON.stringify({
      supplyId: 'ins-004',
      requestedQuantity: 10,
      proposals: [
        { supplierId: 'sup-bahia', unitPrice: 30, additionalCosts: 0, leadTimeHours: 48 },
        { supplierId: 'sup-nordeste', unitPrice: 40, additionalCosts: 0, leadTimeHours: 12 },
      ],
      selectedIndex: 1,
    }),
  });
  assert.equal(badQuote.status, 400);
});

test('7 Offline Mode Sync (RF13): syncs queued ops, deduplicates clientOperationId, and catches stock conflicts', async () => {
  const { camilaToken } = await setupDemoTokens();

  const beforeBoot = await apiFetch<{ lots: Array<{ id: string; quantity: number }> }>('/api/bootstrap', {
    token: camilaToken,
  });
  const lidocainaBefore = beforeBoot.data.lots.find((l) => l.id === 'lot-ld11')!.quantity;

  // Offline dispense + offline return
  const opId = 'op-offline-disp-001';
  const sync1 = await apiFetch<{
    results: Array<{ clientOperationId: string; status: string }>;
    lots: Array<{ id: string; quantity: number }>;
  }>('/api/sync/batch', {
    method: 'POST',
    token: camilaToken,
    body: JSON.stringify({
      operations: [
        {
          clientOperationId: opId,
          clinicId: 'ddv-salvador',
          type: 'baixa_kit',
          label: 'Kit Restauração Offline',
          createdAt: new Date().toISOString(),
          userId: 'u-camila',
          userName: 'Camila Silva',
          syncStatus: 'aguardando_sincronizacao',
          payload: { kitId: 'kit-restauracao', locationId: 'loc-cons2' },
        },
        {
          clientOperationId: 'op-offline-ret-002',
          clinicId: 'ddv-salvador',
          type: 'devolucao_sobra',
          label: 'Devolução Offline',
          createdAt: new Date().toISOString(),
          userId: 'u-camila',
          userName: 'Camila Silva',
          syncStatus: 'aguardando_sincronizacao',
          payload: {
            lotId: 'lot-ld11',
            quantity: 1,
            initialStatus: 'pendente_avaliacao',
            reason: 'Sobra offline aguardando conferência',
          },
        },
      ],
    }),
  });
  assert.equal(sync1.status, 200);
  assert.equal(sync1.data.results[0].status, 'synced');
  assert.equal(sync1.data.results[1].status, 'synced');
  const lidocainaAfterFirst = sync1.data.lots.find((l) => l.id === 'lot-ld11')!.quantity;
  assert.equal(lidocainaAfterFirst, lidocainaBefore - 1);

  // Re-sending same clientOperationId must be idempotent (already_synced, NO double deduction)
  const syncDup = await apiFetch<{
    results: Array<{ clientOperationId: string; status: string }>;
    lots: Array<{ id: string; quantity: number }>;
  }>('/api/sync/batch', {
    method: 'POST',
    token: camilaToken,
    body: JSON.stringify({
      operations: [
        {
          clientOperationId: opId,
          clinicId: 'ddv-salvador',
          type: 'baixa_kit',
          label: 'Kit Restauração Offline',
          createdAt: new Date().toISOString(),
          userId: 'u-camila',
          userName: 'Camila Silva',
          syncStatus: 'aguardando_sincronizacao',
          payload: { kitId: 'kit-restauracao', locationId: 'loc-cons2' },
        },
      ],
    }),
  });
  assert.equal(syncDup.status, 200);
  assert.equal(syncDup.data.results[0].status, 'already_synced');
  assert.equal(
    syncDup.data.lots.find((l) => l.id === 'lot-ld11')!.quantity,
    lidocainaAfterFirst,
  );

  // Conflict scenario: drain ácido hialurônico and try syncing an offline kit-preenchimento dispense
  for (let i = 0; i < 10; i++) {
    await apiFetch('/api/kits/dispense', {
      method: 'POST',
      token: camilaToken,
      body: JSON.stringify({ kitId: 'kit-preenchimento', locationId: 'loc-proc1' }),
    });
  }
  const conflictSync = await apiFetch<{
    results: Array<{ clientOperationId: string; status: string; message: string }>;
  }>('/api/sync/batch', {
    method: 'POST',
    token: camilaToken,
    body: JSON.stringify({
      operations: [
        {
          clientOperationId: 'op-offline-conflict-003',
          clinicId: 'ddv-salvador',
          type: 'baixa_kit',
          label: 'Kit Preenchimento Conflitante',
          createdAt: new Date().toISOString(),
          userId: 'u-camila',
          userName: 'Camila Silva',
          syncStatus: 'aguardando_sincronizacao',
          payload: { kitId: 'kit-preenchimento', locationId: 'loc-proc1' },
        },
      ],
    }),
  });
  assert.equal(conflictSync.status, 200);
  assert.equal(conflictSync.data.results[0].status, 'conflict');
  assert.match(conflictSync.data.results[0].message, /E01|E02|E04/);
});

test('8 Multi-Clinic End-Client Onboarding: new clinic registers with access key, builds supply/kit, and operates isolated from demo', async () => {
  const reg = await apiFetch<{
    clinic: { id: string; clinicName: string };
    token: string;
    clinicId: string;
  }>('/api/clinics/register', {
    method: 'POST',
    body: JSON.stringify({
      clinicName: 'Clínica OdontoVida Recife',
      clinicCity: 'Recife - PE',
      accessKey: 'VIDA2026',
      ownerName: 'Dra. Beatriz Lima',
      ownerEmail: 'beatriz@odontovida.com.br',
      password: 'senha-forte',
      starterTemplate: 'em_branco',
      createDemoRoles: true,
    }),
  });
  assert.equal(reg.status, 200);
  const { token, clinicId } = reg.data;

  // Check isolated empty workspace (0 supplies, 0 kits)
  const boot1 = await apiFetch<{ supplies: unknown[]; kits: unknown[] }>('/api/bootstrap', {
    token,
  });
  assert.equal(boot1.status, 200);
  assert.equal(boot1.data.supplies.length, 0);
  assert.equal(boot1.data.kits.length, 0);

  // Create supply, stock entry, and kit inside the new clinic
  const supRes = await apiFetch<{ supply: { id: string } }>('/api/supplies', {
    method: 'POST',
    token,
    body: JSON.stringify({
      code: 'OD-001',
      name: 'Resina Composta A2',
      category: 'Restauração',
      unit: 'seringa',
      minStock: 3,
      dailyAvgProvisional: 1,
    }),
  });
  assert.equal(supRes.status, 200);
  const supplyId = supRes.data.supply.id;

  const bootLoc = await apiFetch<{
    locations: Array<{ id: string }>;
    suppliers: Array<{ id: string }>;
  }>('/api/bootstrap', { token });

  const entryRes = await apiFetch('/api/stock/entry', {
    method: 'POST',
    token,
    body: JSON.stringify({
      supplyId,
      lotNumber: 'LOT-OD-10',
      expiryDate: '2028-09-10',
      unitCost: 95,
      requestedQuantity: 10,
      receivedQuantity: 10,
      supplierId: bootLoc.data.suppliers[0].id,
      locationId: bootLoc.data.locations[0].id,
    }),
  });
  assert.equal(entryRes.status, 200);

  const kitRes = await apiFetch<{ kit: { id: string } }>('/api/kits', {
    method: 'POST',
    token,
    body: JSON.stringify({
      name: 'Kit Restauração Estética',
      category: 'Dentística',
      description: 'Atendimento restaurador',
      items: [{ supplyId, quantity: 2 }],
    }),
  });
  assert.equal(kitRes.status, 200);

  const dispenseRes = await apiFetch('/api/kits/dispense', {
    method: 'POST',
    token,
    body: JSON.stringify({
      kitId: kitRes.data.kit.id,
      locationId: bootLoc.data.locations[0].id,
      procedureReference: 'CAD-001',
    }),
  });
  assert.equal(dispenseRes.status, 200);

  // Verify wrong access key is blocked when logging into this clinic
  const badKeyLogin = await apiFetch('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      clinicId,
      accessKey: 'CHAVE-ERRADA',
      identifier: 'beatriz@odontovida.com.br',
      password: 'senha-forte',
    }),
  });
  assert.equal(badKeyLogin.status, 401);

  // Verify unauthenticated callers cannot list registered clinics
  const anonClinics = await apiFetch('/api/clinics');
  assert.equal(anonClinics.status, 401);

  // Authenticated caller only sees their own clinic
  const ownClinics = await apiFetch<{ clinics: Array<{ id: string }> }>('/api/clinics', { token });
  assert.equal(ownClinics.status, 200);
  assert.equal(ownClinics.data.clinics.length, 1);
  assert.equal(ownClinics.data.clinics[0].id, clinicId);

  // Verify missing access key is blocked for private clinics
  const missingKeyLogin = await apiFetch('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      clinicName: 'Clínica OdontoVida Recife',
      identifier: 'Dra. Beatriz Lima',
      password: 'senha-forte',
    }),
  });
  assert.equal(missingKeyLogin.status, 401);

  // Verify private login by clinicName + accessKey + user name works
  const byNameLogin = await apiFetch<{ token: string; clinicId: string }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      clinicName: 'clinica odontovida recife',
      accessKey: 'VIDA2026',
      identifier: 'Dra. Beatriz Lima',
      password: 'senha-forte',
    }),
  });
  assert.equal(byNameLogin.status, 200);
  assert.equal(byNameLogin.data.clinicId, clinicId);

  // Verify role alias login ("Enfermeira") works with clinicName + accessKey
  const nurseAliasLogin = await apiFetch<{ user: { role: string } }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      clinicName: 'Clínica OdontoVida Recife',
      accessKey: 'VIDA2026',
      identifier: 'Enfermeira',
      password: 'senha-forte',
    }),
  });
  assert.equal(nurseAliasLogin.status, 200);
  assert.equal(nurseAliasLogin.data.user.role, 'operacao');

  const goodKeyLogin = await apiFetch('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      clinicId,
      accessKey: 'VIDA2026',
      identifier: 'beatriz@odontovida.com.br',
      password: 'senha-forte',
    }),
  });
  assert.equal(goodKeyLogin.status, 200);

  // Verify duplicate access key (case/prefix insensitive) is blocked like a unique player username
  const dupKeyReg = await apiFetch<{ error: string }>('/api/clinics/register', {
    method: 'POST',
    body: JSON.stringify({
      clinicName: 'Outra Clínica Teste',
      clinicCity: 'Fortaleza - CE',
      accessKey: '@vida2026',
      ownerName: 'Carlos Souza',
      ownerEmail: 'carlos@outra.com.br',
      password: 'senha-forte',
      starterTemplate: 'em_branco',
      createDemoRoles: false,
    }),
  });
  assert.equal(dupKeyReg.status, 409);

  // Direct handle login: accessKey + password only (no clinic selector, no clinic name, no email)
  const directHandleLogin = await apiFetch<{ clinicId: string; user: { role: string; name: string } }>(
    '/api/auth/login',
    {
      method: 'POST',
      body: JSON.stringify({
        accessKey: '@vida2026',
        password: 'senha-forte',
      }),
    },
  );
  assert.equal(directHandleLogin.status, 200);
  assert.equal(directHandleLogin.data.clinicId, clinicId);
  assert.equal(directHandleLogin.data.user.name, 'Dra. Beatriz Lima');

  // Direct handle login with 1-click profileRole selector ('operacao' / 'gestor')
  const roleOnlyLogin = await apiFetch<{ user: { role: string } }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      accessKey: 'vida2026',
      password: 'senha-forte',
      profileRole: 'operacao',
    }),
  });
  assert.equal(roleOnlyLogin.status, 200);
  assert.equal(roleOnlyLogin.data.user.role, 'operacao');
});

test('9 Catalog Management: deletes unused supplies and kits safely, while blocking deletion of items with active stock or kit links', async () => {
  const { adminToken } = await setupDemoTokens();

  // Cannot delete a seeded supply that still has active stock
  const blockedStock = await apiFetch<{ error: string }>('/api/supplies/ins-001', {
    method: 'DELETE',
    token: adminToken,
  });
  assert.equal(blockedStock.status, 409);
  assert.match(blockedStock.data.error, /em estoque/);

  // Create a fresh supply with 0 stock
  const createdSup = await apiFetch<{ supply: { id: string } }>('/api/supplies', {
    method: 'POST',
    token: adminToken,
    body: JSON.stringify({
      code: 'INS-TMP-99',
      name: 'Insumo Temporário Teste',
      category: 'Descartáveis',
      unit: 'un',
      minStock: 5,
      dailyAvgProvisional: 1,
    }),
  });
  assert.equal(createdSup.status, 200);
  const tmpSupplyId = createdSup.data.supply.id;

  // Link it to a new kit -> deleting the supply must be blocked until kit is removed
  const createdKit = await apiFetch<{ kit: { id: string } }>('/api/kits', {
    method: 'POST',
    token: adminToken,
    body: JSON.stringify({
      name: 'Kit Temporário Teste',
      category: 'Teste',
      description: 'Kit para validar remoção',
      items: [{ supplyId: tmpSupplyId, quantity: 1 }],
    }),
  });
  assert.equal(createdKit.status, 200);
  const tmpKitId = createdKit.data.kit.id;

  const blockedKit = await apiFetch<{ error: string }>(`/api/supplies/${tmpSupplyId}`, {
    method: 'DELETE',
    token: adminToken,
  });
  assert.equal(blockedKit.status, 409);
  assert.match(blockedKit.data.error, /Kit Temporário Teste/);

  // Delete the kit first, then delete the supply
  const delKit = await apiFetch<{ removedId: string; kits: Array<{ id: string }> }>(
    `/api/kits/${tmpKitId}`,
    {
      method: 'DELETE',
      token: adminToken,
    },
  );
  assert.equal(delKit.status, 200);
  assert.equal(delKit.data.removedId, tmpKitId);
  assert.equal(
    delKit.data.kits.some((k) => k.id === tmpKitId),
    false,
  );

  const delSup = await apiFetch<{ removedId: string; supplies: Array<{ id: string }> }>(
    `/api/supplies/${tmpSupplyId}`,
    {
      method: 'DELETE',
      token: adminToken,
    },
  );
  assert.equal(delSup.status, 200);
  assert.equal(delSup.data.removedId, tmpSupplyId);
  assert.equal(
    delSup.data.supplies.some((s) => s.id === tmpSupplyId),
    false,
  );
});

test('10 Cloud Restore: hydrates clinic workspace from Firestore backup payload cleanly and guards existing clinics by password', async () => {
  const restoreRes = await apiFetch<{
    token: string;
    clinicId: string;
    user: { name: string; role: string };
  }>('/api/clinics/restore', {
    method: 'POST',
    body: JSON.stringify({
      clinicId: 'clinica-nuvem-teste',
      clinicName: 'Clínica Nuvem Segura',
      clinicCity: 'Belo Horizonte - MG',
      accessKey: 'NUVEM-2026',
      ownerName: 'Lucas Andrade',
      ownerEmail: 'lucas@nuvem.com.br',
      password: 'cloud-pass',
      supplies: [
        {
          id: 'sup-cloud-1',
          code: 'NV-01',
          name: 'Seringa Estéril 5ml',
          category: 'Descartáveis',
          unit: 'un',
          minStock: 10,
          dailyAvgProvisional: 2,
          active: true,
        },
      ],
      lots: [
        {
          id: 'lot-cloud-1',
          supplyId: 'sup-cloud-1',
          lotNumber: 'L-NV-01',
          expiryDate: '2029-05-01',
          quantity: 120,
          unitCost: 1.5,
          supplierId: 'sup-1',
          locationId: 'loc-1',
          status: 'disponivel',
        },
      ],
      kits: [],
    }),
  });
  assert.equal(restoreRes.status, 200);
  assert.equal(restoreRes.data.user.name, 'Lucas Andrade');

  const boot = await apiFetch<{
    supplies: Array<{ id: string; name: string }>;
    lots: Array<{ id: string; quantity: number }>;
  }>('/api/bootstrap', { token: restoreRes.data.token });
  assert.equal(boot.status, 200);
  assert.equal(boot.data.supplies.length, 1);
  assert.equal(boot.data.supplies[0].name, 'Seringa Estéril 5ml');
  assert.equal(boot.data.lots[0].quantity, 120);

  // Existing clinic must reject wrong password during restore attempt
  const badRestore = await apiFetch('/api/clinics/restore', {
    method: 'POST',
    body: JSON.stringify({
      clinicId: restoreRes.data.clinicId,
      clinicName: 'Clínica Nuvem Segura',
      clinicCity: 'Belo Horizonte - MG',
      accessKey: 'NUVEM-2026',
      ownerName: 'Lucas Andrade',
      ownerEmail: 'lucas@nuvem.com.br',
      password: 'wrong-password',
    }),
  });
  assert.equal(badRestore.status, 401);
});


