import {
  ArrowLeftRight,
  Building2,
  History,
  Landmark,
  ReceiptText,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import type { AuthUser } from '../types/wallet';

export type ClientTab = 'overview' | 'withdrawals' | 'ledger';
export type AdminTab = 'queue' | 'funds' | 'clients';

interface SidebarProps {
  currentUser: AuthUser | null;
  demoAccounts: AuthUser[];
  clientTab: ClientTab;
  adminTab: AdminTab;
  onSelectClientTab: (tab: ClientTab) => void;
  onSelectAdminTab: (tab: AdminTab) => void;
  onSwitchAccount: (userId: number) => void;
  onOpenAuthModal: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export function Sidebar({
  currentUser,
  demoAccounts,
  clientTab,
  adminTab,
  onSelectClientTab,
  onSelectAdminTab,
  onSwitchAccount,
  onOpenAuthModal,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const isAdmin = currentUser?.role === 'admin';
  const adminAccounts = demoAccounts.filter((a) => a.role === 'admin');
  const clientAccounts = demoAccounts.filter((a) => a.role === 'client');

  const navContent = (
    <div className="flex h-full flex-col justify-between bg-white border-r border-slate-200 px-4 py-5">
      <div className="space-y-7">
        <div className="flex items-center justify-between px-2">
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
            KoshLedger
          </span>
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav aria-label="Workspace navigation" className="space-y-1">
          <div className="px-2 pb-1.5 text-xs font-medium text-slate-500">
            {isAdmin ? 'Treasury Operations' : 'Client Wallet'}
          </div>
          {isAdmin ? (
            <>
              <button
                type="button"
                onClick={() => {
                  onSelectAdminTab('queue');
                  onCloseMobile();
                }}
                className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors ${
                  adminTab === 'queue'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <ArrowLeftRight className="h-4 w-4 shrink-0" />
                <span>Withdrawal Queue</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onSelectAdminTab('funds');
                  onCloseMobile();
                }}
                className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors ${
                  adminTab === 'funds'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Landmark className="h-4 w-4 shrink-0" />
                <span>Adjust Client Funds</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onSelectAdminTab('clients');
                  onCloseMobile();
                }}
                className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors ${
                  adminTab === 'clients'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Users className="h-4 w-4 shrink-0" />
                <span>Client Wallets</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  onSelectClientTab('overview');
                  onCloseMobile();
                }}
                className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors ${
                  clientTab === 'overview'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Wallet className="h-4 w-4 shrink-0" />
                <span>Wallet Overview</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onSelectClientTab('withdrawals');
                  onCloseMobile();
                }}
                className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors ${
                  clientTab === 'withdrawals'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <History className="h-4 w-4 shrink-0" />
                <span>Withdrawal History</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onSelectClientTab('ledger');
                  onCloseMobile();
                }}
                className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors ${
                  clientTab === 'ledger'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <ReceiptText className="h-4 w-4 shrink-0" />
                <span>Wallet Ledger</span>
              </button>
            </>
          )}
        </nav>

        <div className="border-t border-slate-200 pt-5 space-y-4">
          <div>
            <div className="px-2 pb-1.5 text-xs font-medium text-slate-500">
              Admin Console
            </div>
            <div className="space-y-1">
              {adminAccounts.map((acc) => {
                const active = currentUser?.id === acc.id;
                return (
                  <button
                    key={acc.id}
                    type="button"
                    onClick={() => {
                      onSwitchAccount(acc.id);
                      onCloseMobile();
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors ${
                      active
                        ? 'bg-blue-50 text-blue-900 font-semibold'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <span className="flex items-center gap-2 truncate">
                      <Building2 className="h-4 w-4 shrink-0 text-blue-800" />
                      <span className="truncate">{acc.name}</span>
                    </span>
                    <span className="font-mono text-xs text-slate-500 shrink-0">
                      {acc.accountCode}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="px-2 pb-1.5 text-xs font-medium text-slate-500">
              Client Accounts
            </div>
            <div className="space-y-1">
              {clientAccounts.map((acc) => {
                const active = currentUser?.id === acc.id;
                return (
                  <button
                    key={acc.id}
                    type="button"
                    onClick={() => {
                      onSwitchAccount(acc.id);
                      onCloseMobile();
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors ${
                      active
                        ? 'bg-blue-50 text-blue-900 font-semibold'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <span className="truncate">{acc.name}</span>
                    <span className="font-mono text-xs text-slate-500 shrink-0">
                      {acc.accountCode}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      <div className="border-t border-slate-200 pt-4">
        <button
          type="button"
          onClick={() => {
            onOpenAuthModal();
            onCloseMobile();
          }}
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 whitespace-nowrap transition-colors hover:bg-slate-50 hover:text-slate-900"
        >
          <UserPlus className="h-4 w-4 shrink-0" />
          <span>Sign In / New Client</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block lg:w-64 lg:shrink-0">{navContent}</aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-50 w-72 max-w-[85vw]">{navContent}</aside>
        </div>
      )}
    </>
  );
}
