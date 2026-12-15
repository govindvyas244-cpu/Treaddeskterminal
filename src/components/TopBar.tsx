import { Menu, RefreshCw } from 'lucide-react';
import type { AuthUser } from '../types/wallet';

interface TopBarProps {
  sectionLabel: string;
  pageLabel: string;
  currentUser: AuthUser | null;
  refreshing: boolean;
  onRefresh: () => void;
  onOpenMobileMenu: () => void;
}

export function TopBar({
  sectionLabel,
  pageLabel,
  currentUser,
  refreshing,
  onRefresh,
  onOpenMobileMenu,
}: TopBarProps) {
  return (
    <header className="flex h-16 items-center justify-between gap-8 border-b border-slate-200 bg-white px-4 sm:px-8">
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 hover:text-slate-900 lg:hidden"
        >
          <Menu className="h-5 w-5" />
        </button>

        <div className="flex min-w-0 items-center gap-2 text-sm">
          <span className="hidden sm:inline text-slate-500 whitespace-nowrap">{sectionLabel}</span>
          <span className="hidden sm:inline text-slate-300" aria-hidden="true">
            /
          </span>
          <h1 className="truncate font-display text-base font-semibold text-slate-900">
            {pageLabel}
          </h1>
        </div>
      </div>

      <div className="flex items-center gap-5 shrink-0">
        {currentUser && (
          <div className="hidden md:flex items-center gap-2 text-sm text-slate-600 whitespace-nowrap">
            <span className="font-medium text-slate-900">{currentUser.name}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono text-xs text-slate-500">{currentUser.accountCode}</span>
            <span aria-hidden="true">·</span>
            <span>{currentUser.role === 'admin' ? 'Admin' : 'Client'}</span>
          </div>
        )}

        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshing}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 whitespace-nowrap shrink-0 transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:opacity-60"
        >
          <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>
    </header>
  );
}
