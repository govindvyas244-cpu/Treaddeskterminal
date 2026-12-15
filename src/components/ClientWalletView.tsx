import { useMemo, useState, type FormEvent } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  CheckCircle2,
  Clock,
  Search,
  XCircle,
} from 'lucide-react';
import { ApiError, walletApi } from '../api/client';
import {
  AmountValidationError,
  formatInrString,
  formatPaiseAsInr,
  formatTimestamp,
  getLedgerPresentation,
  getWithdrawalStatusMeta,
  parseInrToPaise,
  parseSignedInrToPaise,
} from '../lib/walletMath';
import type {
  AuthUser,
  WalletBalance,
  WalletLedgerEntry,
  WithdrawalRecord,
  WithdrawalStatus,
} from '../types/wallet';
import type { ClientTab } from './Sidebar';

interface ClientWalletViewProps {
  token: string;
  user: AuthUser;
  activeTab: ClientTab;
  onChangeTab: (tab: ClientTab) => void;
  balance: WalletBalance | null;
  withdrawals: WithdrawalRecord[];
  ledger: WalletLedgerEntry[];
  loading: boolean;
  onDataChanged: () => Promise<void>;
}

function StatusLabel({ status }: { status: WithdrawalStatus }) {
  const meta = getWithdrawalStatusMeta(status);
  const Icon =
    status === 'pending'
      ? Clock
      : status === 'approved'
        ? CheckCircle2
        : status === 'paid'
          ? Banknote
          : XCircle;

  return (
    <span className={`inline-flex items-center gap-1.5 text-sm font-medium whitespace-nowrap ${meta.textClass}`}>
      <Icon className="h-3.5 w-3.5 shrink-0" />
      <span>{meta.label}</span>
    </span>
  );
}

export function ClientWalletView({
  token,
  user,
  activeTab,
  onChangeTab,
  balance,
  withdrawals,
  ledger,
  loading,
  onDataChanged,
}: ClientWalletViewProps) {
  const [amountInput, setAmountInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);

  const [ledgerFilter, setLedgerFilter] = useState<'all' | 'credit' | 'debit'>('all');
  const [withdrawalFilter, setWithdrawalFilter] = useState<'all' | WithdrawalStatus>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // In 'overview', let users toggle the right-hand table between Ledger & Withdrawals cleanly
  const [overviewTable, setOverviewTable] = useState<'ledger' | 'withdrawals'>('ledger');
  const effectiveTable =
    activeTab === 'withdrawals' ? 'withdrawals' : activeTab === 'ledger' ? 'ledger' : overviewTable;

  const availablePaise = parseSignedInrToPaise(balance?.available_inr ?? '0.00');
  const reservedPaise = parseSignedInrToPaise(balance?.reserved_inr ?? '0.00');

  const totalPaidPaise = useMemo(() => {
    return withdrawals
      .filter((w) => w.status === 'paid')
      .reduce((acc, w) => acc + parseSignedInrToPaise(w.amount_inr), 0);
  }, [withdrawals]);

  const pendingCount = useMemo(
    () => withdrawals.filter((w) => w.status === 'pending' || w.status === 'approved').length,
    [withdrawals]
  );

  const parsedInputPreview = useMemo(() => {
    if (!amountInput.trim()) return null;
    try {
      const paise = parseInrToPaise(amountInput);
      return {
        valid: true as const,
        paise,
        nextAvailable: availablePaise - paise,
        nextReserved: reservedPaise + paise,
      };
    } catch (err) {
      return {
        valid: false as const,
        error: err instanceof AmountValidationError ? err.message : 'Invalid amount',
      };
    }
  }, [amountInput, availablePaise, reservedPaise]);

  const filteredLedger = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return ledger.filter((entry) => {
      const pres = getLedgerPresentation(entry.type, entry.amount_inr);
      if (ledgerFilter !== 'all' && pres.direction !== ledgerFilter) return false;
      if (!q) return true;
      return (
        pres.label.toLowerCase().includes(q) ||
        (entry.note ?? '').toLowerCase().includes(q) ||
        entry.amount_inr.includes(q)
      );
    });
  }, [ledger, ledgerFilter, searchQuery]);

  const filteredWithdrawals = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return withdrawals.filter((w) => {
      if (withdrawalFilter !== 'all' && w.status !== withdrawalFilter) return false;
      if (!q) return true;
      return (
        `#${w.id}`.includes(q) ||
        w.amount_inr.includes(q) ||
        w.status.toLowerCase().includes(q)
      );
    });
  }, [withdrawals, withdrawalFilter, searchQuery]);

  const handleWithdrawSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormSuccess(null);

    let cleanAmountStr: string;
    try {
      const paise = parseInrToPaise(amountInput);
      cleanAmountStr = (paise / 100).toFixed(2);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Enter a valid INR amount');
      return;
    }

    setSubmitting(true);
    try {
      const res = await walletApi.requestWithdrawal(token, cleanAmountStr);
      setAmountInput('');
      setFormSuccess(
        `Withdrawal #${res.withdrawal_id} for ${formatInrString(res.amount_inr)} submitted for admin review.`
      );
      await onDataChanged();
    } catch (err) {
      if (err instanceof ApiError) {
        setFormError(err.message);
      } else {
        setFormError('Failed to submit withdrawal request');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const applyPreset = (rupees: number) => {
    setFormError(null);
    setFormSuccess(null);
    setAmountInput(rupees.toFixed(2));
  };

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      <section aria-label="Wallet summary" className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-sm font-medium text-slate-600">Available Balance</div>
          <div
            data-testid="client-available-balance"
            className="mt-2 font-mono text-2xl font-semibold tracking-tight text-slate-900 tabular-nums"
          >
            {loading && !balance ? '—' : formatPaiseAsInr(availablePaise)}
          </div>
          <div className="mt-1.5 text-xs text-slate-500">
            Withdrawable funds · {user.accountCode}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-sm font-medium text-slate-600">Reserved for Payouts</div>
          <div
            data-testid="client-reserved-balance"
            className="mt-2 font-mono text-2xl font-semibold tracking-tight text-amber-700 tabular-nums"
          >
            {loading && !balance ? '—' : formatPaiseAsInr(reservedPaise)}
          </div>
          <div className="mt-1.5 text-xs text-slate-500">
            {pendingCount} active {pendingCount === 1 ? 'request' : 'requests'} awaiting settlement
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-sm font-medium text-slate-600">Total Paid Out</div>
          <div
            data-testid="client-paid-total"
            className="mt-2 font-mono text-2xl font-semibold tracking-tight text-emerald-700 tabular-nums"
          >
            {loading && !balance ? '—' : formatPaiseAsInr(totalPaidPaise)}
          </div>
          <div className="mt-1.5 text-xs text-slate-500">
            Confirmed manual INR bank settlements
          </div>
        </div>
      </section>

      {/* Main Content Split */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
        {/* Left: Request Withdrawal Form (shown in overview) */}
        {activeTab === 'overview' && (
          <section
            aria-labelledby="withdraw-form-heading"
            className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-4"
          >
          <h2 id="withdraw-form-heading" className="text-base font-semibold text-slate-900">
            Request INR Withdrawal
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Funds move immediately from available balance to reserved hold until admin payout or rejection.
          </p>

          <form onSubmit={handleWithdrawSubmit} className="mt-5 space-y-4">
            <div>
              <label htmlFor="withdraw-amount" className="block text-sm font-medium text-slate-700">
                Withdrawal Amount (INR)
              </label>
              <div className="relative mt-1.5">
                <span className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center font-mono text-sm text-slate-500">
                  ₹
                </span>
                <input
                  id="withdraw-amount"
                  type="text"
                  inputMode="decimal"
                  value={amountInput}
                  onChange={(e) => {
                    setAmountInput(e.target.value);
                    setFormError(null);
                    setFormSuccess(null);
                  }}
                  placeholder="0.00"
                  className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pr-3.5 pl-8 font-mono text-sm text-slate-900 tabular-nums focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {[1000, 2500, 5000].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => applyPreset(preset)}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs font-medium text-slate-700 whitespace-nowrap transition-colors hover:border-slate-300 hover:bg-slate-100"
                >
                  ₹{preset.toLocaleString('en-IN')}
                </button>
              ))}
              {availablePaise > 0 && (
                <button
                  type="button"
                  onClick={() => applyPreset(availablePaise / 100)}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 whitespace-nowrap transition-colors hover:border-slate-300 hover:bg-slate-100"
                >
                  Max Available
                </button>
              )}
            </div>

            {parsedInputPreview && parsedInputPreview.valid && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs space-y-1.5">
                <div className="flex items-center justify-between text-slate-600">
                  <span>Projected Available</span>
                  <span
                    className={`font-mono font-medium tabular-nums ${
                      parsedInputPreview.nextAvailable < 0 ? 'text-rose-700' : 'text-slate-900'
                    }`}
                  >
                    {formatPaiseAsInr(parsedInputPreview.nextAvailable)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-slate-600">
                  <span>Projected Reserved</span>
                  <span className="font-mono font-medium text-amber-700 tabular-nums">
                    {formatPaiseAsInr(parsedInputPreview.nextReserved)}
                  </span>
                </div>
              </div>
            )}

            {formError && (
              <div
                role="alert"
                className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800"
              >
                {formError}
              </div>
            )}

            {formSuccess && (
              <div
                role="status"
                className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-800"
              >
                {formSuccess}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-lg bg-blue-800 px-4 py-2.5 text-sm font-medium text-white whitespace-nowrap transition-colors hover:bg-blue-900 disabled:opacity-60"
            >
              {submitting ? 'Submitting Request...' : 'Submit Withdrawal Request'}
            </button>
          </form>
        </section>
        )}

        {/* Right: Wallet Ledger & Withdrawal History */}
        <section
          className={`rounded-xl border border-slate-200 bg-white ${
            activeTab === 'overview' ? 'lg:col-span-8' : 'lg:col-span-12'
          }`}
        >
          <div className="flex flex-col gap-3 border-b border-slate-200 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => {
                    setOverviewTable('ledger');
                    if (activeTab === 'withdrawals') onChangeTab('ledger');
                  }}
                  className={`rounded-md px-3 py-1.5 text-sm font-medium whitespace-nowrap transition-colors ${
                    effectiveTable === 'ledger'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Wallet Ledger ({ledger.length})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOverviewTable('withdrawals');
                    if (activeTab === 'ledger') onChangeTab('withdrawals');
                  }}
                  className={`rounded-md px-3 py-1.5 text-sm font-medium whitespace-nowrap transition-colors ${
                    effectiveTable === 'withdrawals'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Withdrawal History ({withdrawals.length})
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative w-44 sm:w-48">
                  <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="search"
                    aria-label={
                      effectiveTable === 'ledger'
                        ? 'Search ledger entries'
                        : 'Search withdrawal requests'
                    }
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search ledger..."
                    className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pr-3 pl-9 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
                  />
                </div>

                {effectiveTable === 'ledger' ? (
                  <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                    {(['all', 'credit', 'debit'] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setLedgerFilter(f)}
                        className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                          ledgerFilter === f
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {f === 'all' ? 'All' : f === 'credit' ? 'Credits' : 'Debits'}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                    {(['all', 'pending', 'approved', 'paid', 'rejected'] as const).map((st) => {
                      const label =
                        st === 'all'
                          ? 'All'
                          : st === 'pending'
                            ? 'Pending'
                            : st === 'approved'
                              ? 'Approved'
                              : st === 'paid'
                                ? 'Paid'
                                : 'Rejected';
                      return (
                        <button
                          key={st}
                          type="button"
                          onClick={() => setWithdrawalFilter(st)}
                          className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                            withdrawalFilter === st
                              ? 'bg-white text-slate-900 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            {loading ? (
              <div className="divide-y divide-slate-100 p-5 space-y-3">
                {[1, 2, 3, 4].map((row) => (
                  <div key={row} className="flex items-center justify-between py-2">
                    <div className="h-4 w-48 rounded bg-slate-100" />
                    <div className="h-4 w-24 rounded bg-slate-100" />
                  </div>
                ))}
              </div>
            ) : effectiveTable === 'ledger' ? (
              filteredLedger.length === 0 ? (
                <div className="px-6 py-12 text-center">
                  <p className="text-sm font-medium text-slate-900">No ledger transactions found</p>
                  <p className="mt-1 text-sm text-slate-500">
                    {ledger.length === 0
                      ? 'Funds added by an admin or withdrawal requests will be recorded here.'
                      : 'Try clearing your search or filter selection.'}
                  </p>
                  {(searchQuery || ledgerFilter !== 'all') && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setLedgerFilter('all');
                      }}
                      className="mt-4 rounded-lg border border-slate-300 px-3.5 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Clear Filters
                    </button>
                  )}
                </div>
              ) : (
                <table className="w-full border-collapse text-left text-sm" data-testid="client-ledger-table">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                      <th className="px-4 py-3">Transaction & Note</th>
                      <th className="px-4 py-3">Date</th>
                      <th className="px-4 py-3 text-right">Amount</th>
                      <th className="px-4 py-3 text-right">Balance After</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredLedger.map((entry) => {
                      const pres = getLedgerPresentation(entry.type, entry.amount_inr);
                      const isCredit = pres.direction === 'credit';
                      return (
                        <tr key={entry.id} className="hover:bg-slate-50/70 transition-colors">
                          <td className="px-4 py-3.5">
                            <div className={`inline-flex items-center gap-1.5 font-medium ${pres.toneClass}`}>
                              {isCredit ? (
                                <ArrowDownLeft className="h-3.5 w-3.5 shrink-0" />
                              ) : (
                                <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
                              )}
                              <span>{pres.label}</span>
                            </div>
                            {entry.note && (
                              <div className="mt-0.5 text-xs text-slate-500 truncate max-w-xs">
                                {entry.note}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3.5 font-mono text-xs text-slate-500 whitespace-nowrap tabular-nums">
                            {formatTimestamp(entry.date)}
                          </td>
                          <td
                            className={`px-4 py-3.5 text-right font-mono font-medium whitespace-nowrap tabular-nums ${pres.toneClass}`}
                          >
                            {formatPaiseAsInr(pres.signedPaise, { showPlus: true })}
                          </td>
                          <td className="px-4 py-3.5 text-right font-mono text-slate-900 whitespace-nowrap tabular-nums">
                            {formatInrString(entry.balance_after)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )
            ) : filteredWithdrawals.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <p className="text-sm font-medium text-slate-900">No withdrawal requests found</p>
                <p className="mt-1 text-sm text-slate-500">
                  {withdrawals.length === 0
                    ? 'Submit a withdrawal request on the left to track payout approval here.'
                    : 'No withdrawal requests match the selected filter.'}
                </p>
                {(searchQuery || withdrawalFilter !== 'all') && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setWithdrawalFilter('all');
                    }}
                    className="mt-4 rounded-lg border border-slate-300 px-3.5 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Clear Filters
                  </button>
                )}
              </div>
            ) : (
              <table className="w-full border-collapse text-left text-sm" data-testid="client-withdrawals-table">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                    <th className="px-5 py-3">Request ID</th>
                    <th className="px-5 py-3">Requested</th>
                    <th className="px-5 py-3">Status</th>
                    <th className="px-5 py-3">Last Updated</th>
                    <th className="px-5 py-3 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredWithdrawals.map((w) => (
                    <tr key={w.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="px-5 py-3.5 font-mono text-xs font-medium text-slate-900 whitespace-nowrap tabular-nums">
                        #{w.id}
                      </td>
                      <td className="px-5 py-3.5 font-mono text-xs text-slate-500 whitespace-nowrap tabular-nums">
                        {formatTimestamp(w.date)}
                      </td>
                      <td className="px-5 py-3.5 whitespace-nowrap">
                        <StatusLabel status={w.status} />
                      </td>
                      <td className="px-5 py-3.5 font-mono text-xs text-slate-500 whitespace-nowrap tabular-nums">
                        {formatTimestamp(w.updated_at)}
                      </td>
                      <td className="px-5 py-3.5 text-right font-mono font-medium text-slate-900 whitespace-nowrap tabular-nums">
                        {formatInrString(w.amount_inr)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
