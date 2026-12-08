import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { api } from './api/client';
import { AppShell } from './components/AppShell';
import { AuditTrailView } from './components/AuditTrailView';
import { DrRobertoDashboard } from './components/DrRobertoDashboard';
import { GoogleWelcomeGate } from './components/GoogleWelcomeGate';
import { InventoryView } from './components/InventoryView';
import { KitDispenseView } from './components/KitDispenseView';
import { LoginScreen } from './components/LoginScreen';
import { MaintenanceAdminView } from './components/MaintenanceAdminView';
import { OfflineSyncModal } from './components/OfflineSyncModal';
import { QuotationsView } from './components/QuotationsView';
import { StockAndQuarantineView } from './components/StockAndQuarantineView';
import { auth, googleProvider } from './firebase';
import {
  clearSyncedOfflineOperations,
  enqueueOfflineOperation,
  loadOfflineQueue,
  removeOfflineOperation,
  updateOfflineQueueStatus,
} from './offline/offlineQueue';
import {
  pushClinicWorkspaceToCloud,
  syncUserProfile,
} from './services/firestoreSync';
import type {
  ClinicBootstrapPayload,
  OfflineOperation,
  OfflineOperationType,
  PublicUser,
  UserRole,
} from './shared/types';

function getDefaultTabForRole(role: UserRole): string {
  if (role === 'operacao') return 'kits';
  if (role === 'gestor') return 'dashboard';
  return 'admin-catalog';
}

export default function App() {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<PublicUser | null>(null);
  const [accessKeyHandle, setAccessKeyHandle] = useState<string | null>(null);
  const [data, setData] = useState<ClinicBootstrapPayload | null>(null);
  const [activeTab, setActiveTab] = useState<string>('kits');
  const [loading, setLoading] = useState(false);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // RF13 Offline state & queue
  const [browserOnline, setBrowserOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [simulatedOffline, setSimulatedOffline] = useState(false);
  const isOffline = simulatedOffline || !browserOnline;
  const [offlineQueue, setOfflineQueue] = useState<OfflineOperation[]>([]);
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);

  // Firebase Cloud Auth & Sync state
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [skippedGoogleGate, setSkippedGoogleGate] = useState(false);
  const [googleConnecting, setGoogleConnecting] = useState(false);
  const [cloudStatus, setCloudStatus] = useState<'disconnected' | 'syncing' | 'synced' | 'error'>(
    'disconnected',
  );
  const [cloudError, setCloudError] = useState<string | null>(null);

  const prevOfflineRef = useRef(isOffline);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (fbUser) => {
      setFirebaseUser(fbUser);
      if (fbUser && fbUser.emailVerified) {
        setCloudStatus((prev) => (prev === 'disconnected' ? 'synced' : prev));
        setCloudError(null);
        void syncUserProfile(fbUser).catch(() => {
          // Non-blocking profile sync on auth bootstrap
        });
      } else {
        setCloudStatus('disconnected');
      }
    });
    return unsubscribe;
  }, []);

  const handleConnectGoogle = useCallback(async () => {
    setCloudError(null);
    setGoogleConnecting(true);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      if (cred.user && cred.user.emailVerified) {
        await syncUserProfile(cred.user, data?.clinicId);
      }
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      const msg = err instanceof Error ? err.message : '';
      if (code === 'auth/popup-closed-by-user' || msg.includes('popup-closed-by-user')) {
        return;
      }
      if (code === 'auth/popup-blocked' || msg.includes('popup-blocked')) {
        setCloudError(
          'Seu navegador bloqueou o pop-up do Google. Libere pop-ups para este site ou toque em "Continuar sem conta Google por enquanto".',
        );
      } else if (
        code === 'auth/unauthorized-domain' ||
        msg.includes('unauthorized-domain')
      ) {
        setCloudError(
          'Este endereço ainda não está liberado para login Google no Firebase. Você pode entrar agora usando "Continuar sem conta Google por enquanto".',
        );
      } else if (
        code === 'auth/operation-not-supported-in-this-environment' ||
        code === 'auth/web-storage-unsupported'
      ) {
        setCloudError(
          'Se abriu pelo WhatsApp ou Instagram, toque em "Abrir no navegador" (Chrome/Safari) ou siga sem conta Google por enquanto.',
        );
      } else if (code === 'auth/network-request-failed') {
        setCloudError(
          'Sem conexão estável com o Google no momento. Verifique sua internet e tente novamente.',
        );
      } else {
        setCloudError(
          'Não foi possível conectar com o Google neste navegador. Tente abrir no Chrome/Safari ou siga sem conta Google por enquanto.',
        );
      }
    } finally {
      setGoogleConnecting(false);
    }
  }, [data?.clinicId]);

  const handleDisconnectGoogle = useCallback(async () => {
    await signOut(auth);
    setCloudStatus('disconnected');
    setCloudError(null);
  }, []);

  const syncNowToCloud = useCallback(
    async (force = false) => {
      if (!firebaseUser || !firebaseUser.emailVerified || !data || isOffline) return;
      const handle = accessKeyHandle || data.clinicId;
      setCloudStatus('syncing');
      setCloudError(null);
      try {
        await pushClinicWorkspaceToCloud({
          uid: firebaseUser.uid,
          accessKeyHandle: handle,
          data,
          force,
        });
        await syncUserProfile(firebaseUser, data.clinicId);
        setCloudStatus('synced');
      } catch (err) {
        setCloudStatus('error');
        const msg = err instanceof Error ? err.message : '';
        if (msg.toLowerCase().includes('quota')) {
          setCloudError('Limite diário gratuito do banco atingido.');
        } else {
          setCloudError('Falha ao salvar na nuvem.');
        }
      }
    },
    [firebaseUser, data, accessKeyHandle, isOffline],
  );

  // Debounced auto-sync (1.2s) whenever clinic data changes while signed in with Google
  useEffect(() => {
    if (!firebaseUser || !firebaseUser.emailVerified || !data || isOffline) return;
    const timer = window.setTimeout(() => {
      void syncNowToCloud(false);
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [firebaseUser, data, isOffline, syncNowToCloud]);

  useEffect(() => {
    const onOnline = () => setBrowserOnline(true);
    const onOffline = () => setBrowserOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const loadBootstrap = useCallback(async (authToken: string) => {
    setLoading(true);
    setLoadError(null);
    try {
      const payload = await api.getBootstrap(authToken);
      setData(payload);
      setUser(payload.user);
      setOfflineQueue(loadOfflineQueue(payload.clinicId));
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Falha ao carregar dados da clínica.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (token) {
      loadBootstrap(token);
    }
  }, [token, loadBootstrap]);

  const handleRefresh = useCallback(async () => {
    if (token) {
      await loadBootstrap(token);
    }
  }, [token, loadBootstrap]);

  const handleSyncNow = useCallback(async () => {
    if (!token || !data || isOffline || syncing) return;
    const currentQueue = loadOfflineQueue(data.clinicId);
    const toSync = currentQueue.filter(
      (op) =>
        op.syncStatus === 'aguardando_sincronizacao' ||
        op.syncStatus === 'conflito_revisao',
    );
    if (toSync.length === 0) return;

    setSyncing(true);
    try {
      const res = await api.syncOfflineBatch(token, toSync);
      const updated = updateOfflineQueueStatus(
        data.clinicId,
        res.results.map((r) => ({
          clientOperationId: r.clientOperationId,
          syncStatus:
            r.status === 'synced' || r.status === 'already_synced'
              ? 'sincronizado'
              : r.status === 'conflict'
                ? 'conflito_revisao'
                : 'rejeitado',
          serverMessage: r.message,
          conflictDetails: r.conflictDetails,
        })),
      );
      setOfflineQueue(updated);
      await loadBootstrap(token);
    } finally {
      setSyncing(false);
    }
  }, [token, data, isOffline, syncing, loadBootstrap]);

  // Auto-sync when transitioning from offline to online
  useEffect(() => {
    const wasOffline = prevOfflineRef.current;
    prevOfflineRef.current = isOffline;
    if (wasOffline && !isOffline && token && data) {
      const hasPending = loadOfflineQueue(data.clinicId).some(
        (op) => op.syncStatus === 'aguardando_sincronizacao',
      );
      if (hasPending) {
        void handleSyncNow();
      }
    }
  }, [isOffline, token, data, handleSyncNow]);

  const handleEnqueueOffline = useCallback(
    (params: { type: OfflineOperationType; label: string; payload: Record<string, unknown> }) => {
      if (!data || !user) return;
      const { queue } = enqueueOfflineOperation({
        clinicId: data.clinicId,
        type: params.type,
        label: params.label,
        userId: user.id,
        userName: user.name,
        payload: params.payload,
      });
      setOfflineQueue(queue);
    },
    [data, user],
  );

  const handleRemoveOfflineOp = (clientOperationId: string) => {
    if (!data) return;
    setOfflineQueue(removeOfflineOperation(data.clinicId, clientOperationId));
  };

  const handleClearSynced = () => {
    if (!data) return;
    setOfflineQueue(clearSyncedOfflineOperations(data.clinicId));
  };

  const handleAuthenticated = (
    newToken: string,
    loggedUser: PublicUser,
    defaultTab?: string,
    keyHandle?: string,
  ) => {
    setToken(newToken);
    setUser(loggedUser);
    setAccessKeyHandle(keyHandle || null);
    setActiveTab(defaultTab || getDefaultTabForRole(loggedUser.role));
  };

  const handleLogout = () => {
    setToken(null);
    setUser(null);
    setAccessKeyHandle(null);
    setData(null);
    setOfflineQueue([]);
    setSimulatedOffline(false);
    setSyncModalOpen(false);
    setLoadError(null);
  };

  const handleQuickDecideQuotation = async (id: string, decision: 'aprovada' | 'rejeitada') => {
    if (!token) return;
    setBusyActionId(id);
    try {
      await api.decideQuotation(
        token,
        id,
        decision,
        decision === 'aprovada'
          ? 'Aprovação direta no painel executivo (RN13).'
          : 'Rejeição direta no painel executivo.',
      );
      await handleRefresh();
    } finally {
      setBusyActionId(null);
    }
  };

  const handleQuickDecideInventory = async (id: string, decision: 'aprovado' | 'rejeitado') => {
    if (!token) return;
    setBusyActionId(id);
    try {
      await api.decideInventory(
        token,
        id,
        decision,
        'Aprovado no painel executivo (RN25).',
      );
      await handleRefresh();
    } finally {
      setBusyActionId(null);
    }
  };

  if (!token || !user) {
    if (!firebaseUser?.emailVerified && !skippedGoogleGate) {
      return (
        <GoogleWelcomeGate
          onContinueWithGoogle={handleConnectGoogle}
          onSkipToLogin={() => setSkippedGoogleGate(true)}
          connecting={googleConnecting}
          error={cloudError}
        />
      );
    }
    return (
      <LoginScreen
        onAuthenticated={handleAuthenticated}
        firebaseUser={firebaseUser}
        onConnectGoogle={handleConnectGoogle}
        onDisconnectGoogle={handleDisconnectGoogle}
      />
    );
  }

  if (!data && loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-sm font-medium text-slate-600">
          Carregando ambiente de {user.name}...
        </div>
      </div>
    );
  }

  if (!data && loadError) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <p className="text-sm font-semibold text-red-700">{loadError}</p>
          <button
            type="button"
            onClick={handleLogout}
            className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg"
          >
            Voltar ao Login
          </button>
        </div>
      </div>
    );
  }

  if (!data) return null;

  const offlinePendingCount = offlineQueue.filter(
    (q) => q.syncStatus === 'aguardando_sincronizacao',
  ).length;
  const offlineConflictCount = offlineQueue.filter(
    (q) => q.syncStatus === 'conflito_revisao' || q.syncStatus === 'rejeitado',
  ).length;

  const renderActiveView = () => {
    if (activeTab === 'dashboard' && (user.role === 'gestor' || user.role === 'manutencao')) {
      return (
        <DrRobertoDashboard
          token={token}
          data={data}
          onNavigate={setActiveTab}
          onQuickDecideQuotation={handleQuickDecideQuotation}
          onQuickDecideInventory={handleQuickDecideInventory}
          onRefresh={handleRefresh}
          busyActionId={busyActionId}
          offlinePendingCount={offlinePendingCount + offlineConflictCount}
        />
      );
    }

    if (activeTab === 'kits' && (user.role === 'operacao' || user.role === 'manutencao')) {
      return (
        <KitDispenseView
          token={token}
          data={data}
          onRefresh={handleRefresh}
          isOffline={isOffline}
          onEnqueueOffline={handleEnqueueOffline}
        />
      );
    }

    if (activeTab === 'stock') {
      return (
        <StockAndQuarantineView
          token={token}
          data={data}
          onRefresh={handleRefresh}
          readOnly={user.role === 'gestor'}
        />
      );
    }

    if (activeTab === 'quotations' && (user.role === 'gestor' || user.role === 'manutencao')) {
      return <QuotationsView token={token} data={data} onRefresh={handleRefresh} />;
    }

    if (activeTab === 'inventory') {
      return (
        <InventoryView
          token={token}
          data={data}
          onRefresh={handleRefresh}
          isOffline={isOffline}
          onEnqueueOffline={handleEnqueueOffline}
        />
      );
    }

    if (activeTab === 'audit' && (user.role === 'gestor' || user.role === 'manutencao')) {
      return <AuditTrailView data={data} />;
    }

    if (activeTab.startsWith('admin-') && user.role === 'manutencao') {
      const subMap: Record<string, 'users' | 'catalog' | 'csv' | 'params'> = {
        'admin-users': 'users',
        'admin-catalog': 'catalog',
        'admin-csv': 'csv',
        'admin-params': 'params',
      };
      return (
        <MaintenanceAdminView
          token={token}
          data={data}
          activeSubTab={subMap[activeTab] || 'catalog'}
          onSubTabChange={(sub) => setActiveTab(`admin-${sub}`)}
          onRefresh={handleRefresh}
        />
      );
    }

    if (user.role === 'operacao') {
      return (
        <KitDispenseView
          token={token}
          data={data}
          onRefresh={handleRefresh}
          isOffline={isOffline}
          onEnqueueOffline={handleEnqueueOffline}
        />
      );
    }
    if (user.role === 'gestor') {
      return (
        <DrRobertoDashboard
          token={token}
          data={data}
          onNavigate={setActiveTab}
          onQuickDecideQuotation={handleQuickDecideQuotation}
          onQuickDecideInventory={handleQuickDecideInventory}
          onRefresh={handleRefresh}
          busyActionId={busyActionId}
          offlinePendingCount={offlinePendingCount + offlineConflictCount}
        />
      );
    }
    return (
      <MaintenanceAdminView
        token={token}
        data={data}
        activeSubTab="catalog"
        onSubTabChange={(sub) => setActiveTab(`admin-${sub}`)}
        onRefresh={handleRefresh}
      />
    );
  };

  return (
    <>
      <AppShell
        clinicName={data.config.clinicName}
        accessKeyHandle={accessKeyHandle}
        user={user}
        data={data}
        activeTab={activeTab}
        onTabChange={setActiveTab}
        onLogout={handleLogout}
        isOffline={isOffline}
        offlinePendingCount={offlinePendingCount}
        offlineConflictCount={offlineConflictCount}
        onToggleOfflineSimulation={() => setSimulatedOffline((prev) => !prev)}
        onOpenSyncModal={() => setSyncModalOpen(true)}
        cloudConnected={Boolean(firebaseUser?.emailVerified)}
        cloudEmail={firebaseUser?.email || null}
        cloudStatus={cloudStatus}
        cloudError={cloudError}
        onConnectGoogle={handleConnectGoogle}
        onSyncCloudNow={() => void syncNowToCloud(true)}
      >
        {renderActiveView()}
      </AppShell>

      <OfflineSyncModal
        open={syncModalOpen}
        onClose={() => setSyncModalOpen(false)}
        isOffline={isOffline}
        simulatedOffline={simulatedOffline}
        onToggleSimulatedOffline={() => setSimulatedOffline((prev) => !prev)}
        queue={offlineQueue}
        syncLogs={data.syncLogs || []}
        syncing={syncing}
        onSyncNow={handleSyncNow}
        onRemoveOp={handleRemoveOfflineOp}
        onClearSynced={handleClearSynced}
      />
    </>
  );
}
