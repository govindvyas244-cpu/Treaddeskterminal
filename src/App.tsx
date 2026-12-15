import { useCallback, useEffect, useState } from 'react';
import { ApiError, walletApi } from './api/client';
import { AdminTreasuryView } from './components/AdminTreasuryView';
import { AuthModal } from './components/AuthModal';
import { ClientWalletView } from './components/ClientWalletView';
import { Sidebar, type AdminTab, type ClientTab } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import type {
  AuthUser,
  ClientWalletSummary,
  WalletBalance,
  WalletLedgerEntry,
  WithdrawalRecord,
} from './types/wallet';

export default function App() {
  const [token, setToken] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [demoAccounts, setDemoAccounts] = useState<AuthUser[]>([]);

  const [clientTab, setClientTab] = useState<ClientTab>('overview');
  const [adminTab, setAdminTab] = useState<AdminTab>('queue');

  const [balance, setBalance] = useState<WalletBalance | null>(null);
  const [clientWithdrawals, setClientWithdrawals] = useState<WithdrawalRecord[]>([]);
  const [clientLedger, setClientLedger] = useState<WalletLedgerEntry[]>([]);

  const [adminClients, setAdminClients] = useState<ClientWalletSummary[]>([]);
  const [adminWithdrawals, setAdminWithdrawals] = useState<WithdrawalRecord[]>([]);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const loadWorkspaceData = useCallback(async (activeToken: string, user: AuthUser) => {
    setGlobalError(null);
    if (user.role === 'admin') {
      const [clientsData, withdrawalsData] = await Promise.all([
        walletApi.adminListClients(activeToken),
        walletApi.adminAllWithdrawals(activeToken),
      ]);
      setAdminClients(clientsData);
      setAdminWithdrawals(withdrawalsData);
    } else {
      const [balData, wdData, ledgerData] = await Promise.all([
        walletApi.getMyBalance(activeToken),
        walletApi.getWithdrawalHistory(activeToken),
        walletApi.getWalletHistory(activeToken),
      ]);
      setBalance(balData);
      setClientWithdrawals(wdData);
      setClientLedger(ledgerData);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function bootstrap() {
      try {
        const { accounts } = await walletApi.listDemoAccounts();
        if (cancelled) return;
        setDemoAccounts(accounts);

        const defaultClient = accounts.find((a) => a.role === 'client') ?? accounts[0];
        if (!defaultClient) {
          setLoading(false);
          return;
        }

        const session = await walletApi.startDemoSession(defaultClient.id);
        if (cancelled) return;
        setToken(session.token);
        setCurrentUser(session.user);
        await loadWorkspaceData(session.token, session.user);
      } catch (err) {
        if (!cancelled) {
          setGlobalError(err instanceof ApiError ? err.message : 'Unable to initialize wallet workspace');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, [loadWorkspaceData]);

  const handleSwitchAccount = async (userId: number) => {
    setRefreshing(true);
    setGlobalError(null);
    try {
      const session = await walletApi.startDemoSession(userId);
      setToken(session.token);
      setCurrentUser(session.user);
      if (session.user.role === 'admin') {
        setAdminTab('queue');
      } else {
        setClientTab('overview');
      }
      await loadWorkspaceData(session.token, session.user);
    } catch (err) {
      setGlobalError(err instanceof ApiError ? err.message : 'Unable to switch account');
    } finally {
      setRefreshing(false);
    }
  };

  const handleAuthenticated = async (newToken: string, user: AuthUser) => {
    setToken(newToken);
    setCurrentUser(user);
    setClientTab('overview');
    setRefreshing(true);
    try {
      await loadWorkspaceData(newToken, user);
    } catch (err) {
      setGlobalError(err instanceof ApiError ? err.message : 'Unable to load account wallet');
    } finally {
      setRefreshing(false);
    }
  };

  const handleRefresh = async () => {
    if (!token || !currentUser) return;
    setRefreshing(true);
    try {
      await loadWorkspaceData(token, currentUser);
    } catch (err) {
      setGlobalError(err instanceof ApiError ? err.message : 'Refresh failed');
    } finally {
      setRefreshing(false);
    }
  };

  const sectionLabel = currentUser?.role === 'admin' ? 'Admin Treasury' : 'Client Wallet';
  const pageLabel =
    currentUser?.role === 'admin'
      ? adminTab === 'queue'
        ? 'Withdrawal Queue'
        : adminTab === 'funds'
          ? 'Adjust Client Funds'
          : 'Client Wallets'
      : clientTab === 'overview'
        ? 'Wallet Overview'
        : clientTab === 'withdrawals'
          ? 'Withdrawal History'
          : 'Wallet Ledger';

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      <Sidebar
        currentUser={currentUser}
        demoAccounts={demoAccounts}
        clientTab={clientTab}
        adminTab={adminTab}
        onSelectClientTab={setClientTab}
        onSelectAdminTab={setAdminTab}
        onSwitchAccount={handleSwitchAccount}
        onOpenAuthModal={() => setAuthModalOpen(true)}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          sectionLabel={sectionLabel}
          pageLabel={pageLabel}
          currentUser={currentUser}
          refreshing={refreshing}
          onRefresh={handleRefresh}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
        />

        <main className="mx-auto w-full max-w-[1280px] flex-1 px-4 py-6 sm:px-8">
          {globalError && (
            <div
              role="alert"
              className="mb-6 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
            >
              {globalError}
            </div>
          )}

          {!currentUser || !token ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
              {loading ? 'Loading wallet workspace...' : 'Select an account from the sidebar to continue.'}
            </div>
          ) : currentUser.role === 'admin' ? (
            <AdminTreasuryView
              token={token}
              activeTab={adminTab}
              onChangeTab={setAdminTab}
              clients={adminClients}
              withdrawals={adminWithdrawals}
              loading={loading || refreshing}
              onDataChanged={() => loadWorkspaceData(token, currentUser)}
            />
          ) : (
            <ClientWalletView
              token={token}
              user={currentUser}
              activeTab={clientTab}
              onChangeTab={setClientTab}
              balance={balance}
              withdrawals={clientWithdrawals}
              ledger={clientLedger}
              loading={loading || refreshing}
              onDataChanged={() => loadWorkspaceData(token, currentUser)}
            />
          )}
        </main>
      </div>

      <AuthModal
        isOpen={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={handleAuthenticated}
      />
    </div>
  );
}
