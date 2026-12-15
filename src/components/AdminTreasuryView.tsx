import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  Check,
  CheckCircle2,
  Clock,
  Eye,
  Search,
  X,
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
  ClientWalletSummary,
  WalletLedgerEntry,
  WithdrawalRecord,
  WithdrawalStatus,
} from '../types/wallet';
import type { AdminTab } from './Sidebar';

interface AdminTreasuryViewProps {
  token: string;
  activeTab: AdminTab;
  onChangeTab: (tab: AdminTab) => void;
  clients: ClientWalletSummary[];
  withdrawals: WithdrawalRecord[];
  loading: boolean;
  onDataChanged: () => Promise<void>;
}

function AdminStatusLabel({ status }: { status: WithdrawalStatus }) {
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

export function AdminTreasuryView({
  token,
  activeTab,
  onChangeTab,
  clients,
  withdrawals,
  loading,
  onDataChanged,
}: AdminTreasuryViewProps) {
  const [statusFilter, setStatusFilter] = useState<'all' | WithdrawalStatus>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [actionLoadingId, setActionLoadingId] = useState<number | null>(null);
  const [queueMessage, setQueueMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  // Fund adjustment form state
  const [selectedClientId, setSelectedClientId] = useState<number>(0);
  const [fundAction, setFundAction] = useState<'add' | 'deduct'>('add');
  const [fundAmount, setFundAmount] = useState('');
  const [fundNote, setFundNote] = useState('Admin manual INR adjustment');
  const [fundSubmitting, setFundSubmitting] = useState(false);
  const [fundFeedback, setFundFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  // Client ledger inspection state
  const [inspectedClient, setInspectedClient] = useState<ClientWalletSummary | null>(null);
  const [inspectedLedger, setInspectedLedger] = useState<WalletLedgerEntry[]>([]);
  const [ledgerLoading, setLedgerLoading] = useState(false);

  useEffect(() => {
    if (clients.length > 0 && !clients.some((c) => c.user_id === selectedClientId)) {
      setSelectedClientId(clients[0].user_id);
    }
  }, [clients, selectedClientId]);

  const metrics = useMemo(() => {
    const totalFloat = clients.reduce((sum, c) => sum + parseSignedInrToPaise(c.available_inr), 0);
    const totalReserved = clients.reduce((sum, c) => sum + parseSignedInrToPaise(c.reserved_inr), 0);
    const pendingList = withdrawals.filter((w) => w.status === 'pending');
    const approvedList = withdrawals.filter((w) => w.status === 'approved');
    const pendingSum = pendingList.reduce((sum, w) => sum + parseSignedInrToPaise(w.amount_inr), 0);
    const approvedSum = approvedList.reduce((sum, w) => sum + parseSignedInrToPaise(w.amount_inr), 0);
    return {
      totalFloat,
      totalReserved,
      pendingCount: pendingList.length,
      pendingSum,
      approvedCount: approvedList.length,
      approvedSum,
    };
  }, [clients, withdrawals]);

  const filteredWithdrawals = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return withdrawals.filter((w) => {
      if (statusFilter !== 'all' && w.status !== statusFilter) return false;
      if (!q) return true;
      return (
        `#${w.withdrawal_id}`.includes(q) ||
        (w.client_name ?? '').toLowerCase().includes(q) ||
        (w.account_code ?? '').toLowerCase().includes(q) ||
        w.amount_inr.includes(q)
      );
    });
  }, [withdrawals, statusFilter, searchQuery]);

  const selectedClient = useMemo(
    () => clients.find((c) => c.user_id === selectedClientId) ?? null,
    [clients, selectedClientId]
  );

  const projectedClientBalance = useMemo(() => {
    if (!selectedClient || !fundAmount.trim()) return null;
    try {
      const delta = parseInrToPaise(fundAmount);
      const current = parseSignedInrToPaise(selectedClient.available_inr);
      return {
        valid: true as const,
        nextBalance: fundAction === 'add' ? current + delta : current - delta,
      };
    } catch (err) {
      return {
        valid: false as const,
        error: err instanceof AmountValidationError ? err.message : 'Invalid amount',
      };
    }
  }, [selectedClient, fundAmount, fundAction]);

  const handleDecision = async (withdrawalId: number, action: 'approve' | 'reject') => {
    setQueueMessage(null);
    setActionLoadingId(withdrawalId);
    try {
      const res = await walletApi.adminDecideWithdrawal(token, withdrawalId, action);
      setQueueMessage({ type: 'success', text: `Withdrawal #${withdrawalId}: ${res.message}.` });
      await onDataChanged();
    } catch (err) {
      setQueueMessage({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Failed to process decision',
      });
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleMarkPaid = async (withdrawalId: number) => {
    setQueueMessage(null);
    setActionLoadingId(withdrawalId);
    try {
      await walletApi.adminMarkWithdrawalPaid(token, withdrawalId);
      setQueueMessage({
        type: 'success',
        text: `Withdrawal #${withdrawalId} confirmed as manually paid and reserved funds cleared.`,
      });
      await onDataChanged();
    } catch (err) {
      setQueueMessage({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Failed to mark withdrawal paid',
      });
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleFundUpdate = async (e: FormEvent) => {
    e.preventDefault();
    setFundFeedback(null);
    if (!selectedClient) {
      setFundFeedback({ type: 'error', text: 'Select a client account first' });
      return;
    }

    let cleanAmountStr: string;
    try {
      const paise = parseInrToPaise(fundAmount);
      cleanAmountStr = (paise / 100).toFixed(2);
    } catch (err) {
      setFundFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Enter a valid INR amount',
      });
      return;
    }

    setFundSubmitting(true);
    try {
      const res = await walletApi.adminUpdateFunds(token, {
        user_id: selectedClient.user_id,
        action: fundAction,
        amount: cleanAmountStr,
        note: fundNote.trim() || 'Admin manual INR adjustment',
      });
      setFundAmount('');
      setFundFeedback({
        type: 'success',
        text: `${selectedClient.name} (${selectedClient.account_code}) updated. New balance: ${formatInrString(res.balance_inr)}.`,
      });
      await onDataChanged();
      if (inspectedClient?.user_id === selectedClient.user_id) {
        const refreshedLedger = await walletApi.adminClientLedger(token, selectedClient.user_id);
        setInspectedLedger(refreshedLedger);
      }
    } catch (err) {
      setFundFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Unable to update client funds',
      });
    } finally {
      setFundSubmitting(false);
    }
  };

  const inspectClientLedger = async (client: ClientWalletSummary) => {
    setInspectedClient(client);
    setLedgerLoading(true);
    try {
      const rows = await walletApi.adminClientLedger(token, client.user_id);
      setInspectedLedger(rows);
    } catch {
      setInspectedLedger([]);
    } finally {
      setLedgerLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      <section aria-label="Treasury overview" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-sm font-medium text-slate-600">Client Available Float</div>
          <div className="mt-2 font-mono text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
            {loading && clients.length === 0 ? '—' : formatPaiseAsInr(metrics.totalFloat)}
          </div>
          <div className="mt-1.5 text-xs text-slate-500">
            Across {clients.length} client {clients.length === 1 ? 'wallet' : 'wallets'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-sm font-medium text-slate-600">Total Reserved Payouts</div>
          <div className="mt-2 font-mono text-2xl font-semibold tracking-tight text-amber-700 tabular-nums">
            {loading && clients.length === 0 ? '—' : formatPaiseAsInr(metrics.totalReserved)}
          </div>
          <div className="mt-1.5 text-xs text-slate-500">Held across pending and approved requests</div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-sm font-medium text-slate-600">Pending Review</div>
          <div className="mt-2 font-mono text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
            {metrics.pendingCount}
          </div>
          <div className="mt-1.5 font-mono text-xs text-slate-500 tabular-nums">
            {formatPaiseAsInr(metrics.pendingSum)} awaiting decision
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-sm font-medium text-slate-600">Approved for Payout</div>
          <div className="mt-2 font-mono text-2xl font-semibold tracking-tight text-blue-800 tabular-nums">
            {metrics.approvedCount}
          </div>
          <div className="mt-1.5 font-mono text-xs text-slate-500 tabular-nums">
            {formatPaiseAsInr(metrics.approvedSum)} awaiting bank confirmation
          </div>
        </div>
      </section>

      {/* Workspace Sub-Navigation Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-3">
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-200/70 p-1 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => onChangeTab('queue')}
            className={`rounded-md px-3 py-1.5 text-xs sm:text-sm font-medium whitespace-nowrap transition-colors ${
              activeTab === 'queue'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Withdrawal Queue
          </button>
          <button
            type="button"
            onClick={() => onChangeTab('funds')}
            className={`rounded-md px-3 py-1.5 text-xs sm:text-sm font-medium whitespace-nowrap transition-colors ${
              activeTab === 'funds'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Adjust Client Funds
          </button>
          <button
            type="button"
            onClick={() => onChangeTab('clients')}
            className={`rounded-md px-3 py-1.5 text-xs sm:text-sm font-medium whitespace-nowrap transition-colors ${
              activeTab === 'clients'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Client Wallets ({clients.length})
          </button>
        </div>
      </div>

      {/* TAB 1: WITHDRAWAL QUEUE */}
      {activeTab === 'queue' && (
        <section className="rounded-xl border border-slate-200 bg-white">
          <div className="flex flex-col gap-4 border-b border-slate-200 p-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">All Withdrawal Requests</h2>
              <p className="mt-0.5 text-sm text-slate-600">
                Approve or reject pending requests, then confirm manual INR payout on approved items.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative flex-1 sm:w-56 sm:flex-none">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  aria-label="Search withdrawal queue"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Client, code, or #ID..."
                  className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pr-3 pl-9 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
                />
              </div>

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
                      onClick={() => setStatusFilter(st)}
                      className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                        statusFilter === st
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {queueMessage && (
            <div
              role={queueMessage.type === 'error' ? 'alert' : 'status'}
              className={`mx-5 mt-4 flex items-center justify-between gap-3 rounded-lg border px-4 py-2.5 text-sm ${
                queueMessage.type === 'error'
                  ? 'border-rose-200 bg-rose-50 text-rose-800'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-800'
              }`}
            >
              <span>{queueMessage.text}</span>
              <button
                type="button"
                onClick={() => setQueueMessage(null)}
                aria-label="Dismiss notification"
                className="rounded p-1 hover:bg-black/5"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          <div className="overflow-x-auto mt-2">
            {filteredWithdrawals.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <p className="text-sm font-medium text-slate-900">No withdrawal requests match</p>
                <p className="mt-1 text-sm text-slate-500">
                  Adjust your status filter or search query to view other requests.
                </p>
                {(searchQuery || statusFilter !== 'all') && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setStatusFilter('all');
                    }}
                    className="mt-4 rounded-lg border border-slate-300 px-3.5 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Clear Filters
                  </button>
                )}
              </div>
            ) : (
              <table className="w-full border-collapse text-left text-sm" data-testid="admin-withdrawals-table">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                    <th className="px-5 py-3">ID</th>
                    <th className="px-5 py-3">Client</th>
                    <th className="px-5 py-3">Requested</th>
                    <th className="px-5 py-3 text-right">Amount</th>
                    <th className="px-5 py-3">Status</th>
                    <th className="px-5 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredWithdrawals.map((w) => {
                    const busy = actionLoadingId === w.withdrawal_id;
                    const clientLabel = w.client_name ?? `Client #${w.client_id}`;
                    return (
                      <tr key={w.withdrawal_id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="px-5 py-3.5 font-mono text-xs font-medium text-slate-900 whitespace-nowrap tabular-nums">
                          #{w.withdrawal_id}
                        </td>
                        <td className="px-5 py-3.5 whitespace-nowrap">
                          <div className="font-medium text-slate-900">{clientLabel}</div>
                          <div className="font-mono text-xs text-slate-500">
                            {w.account_code ?? `ID ${w.client_id}`}
                          </div>
                        </td>
                        <td className="px-5 py-3.5 font-mono text-xs text-slate-500 whitespace-nowrap tabular-nums">
                          {formatTimestamp(w.created_at)}
                        </td>
                        <td className="px-5 py-3.5 text-right font-mono font-medium text-slate-900 whitespace-nowrap tabular-nums">
                          {formatInrString(w.amount_inr)}
                        </td>
                        <td className="px-5 py-3.5 whitespace-nowrap">
                          <AdminStatusLabel status={w.status} />
                        </td>
                        <td className="px-5 py-3.5 text-right whitespace-nowrap">
                          {w.status === 'pending' ? (
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                disabled={busy}
                                aria-label={`Approve withdrawal #${w.withdrawal_id} for ${clientLabel}`}
                                onClick={() => handleDecision(w.withdrawal_id, 'approve')}
                                className="inline-flex items-center gap-1 rounded-lg bg-blue-800 px-3 py-1.5 text-xs font-medium text-white whitespace-nowrap transition-colors hover:bg-blue-900 disabled:opacity-50"
                              >
                                <Check className="h-3.5 w-3.5" />
                                <span>Approve</span>
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                aria-label={`Reject withdrawal #${w.withdrawal_id} for ${clientLabel}`}
                                onClick={() => handleDecision(w.withdrawal_id, 'reject')}
                                className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-medium text-rose-700 whitespace-nowrap transition-colors hover:bg-rose-50 disabled:opacity-50"
                              >
                                <X className="h-3.5 w-3.5" />
                                <span>Reject</span>
                              </button>
                            </div>
                          ) : w.status === 'approved' ? (
                            <button
                              type="button"
                              disabled={busy}
                              aria-label={`Mark withdrawal #${w.withdrawal_id} for ${clientLabel} as paid`}
                              onClick={() => handleMarkPaid(w.withdrawal_id)}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white whitespace-nowrap transition-colors hover:bg-emerald-800 disabled:opacity-50"
                            >
                              <Banknote className="h-3.5 w-3.5" />
                              <span>Mark Paid</span>
                            </button>
                          ) : (
                            <span className="text-xs text-slate-400">
                              {w.status === 'paid' ? 'Settled' : 'Refunded'}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </section>
      )}

      {/* TAB 2: ADJUST CLIENT FUNDS */}
      {activeTab === 'funds' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
          <section
            aria-labelledby="admin-funds-heading"
            className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-5"
          >
            <h2 id="admin-funds-heading" className="text-base font-semibold text-slate-900">
              Manual INR Fund Adjustment
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Credit incoming bank settlements or deduct manual adjustments directly to a client wallet.
            </p>

            <form onSubmit={handleFundUpdate} className="mt-5 space-y-4">
              <div>
                <label htmlFor="admin-client-select" className="block text-sm font-medium text-slate-700">
                  Client Account
                </label>
                <select
                  id="admin-client-select"
                  value={selectedClientId}
                  onChange={(e) => {
                    setSelectedClientId(Number(e.target.value));
                    setFundFeedback(null);
                  }}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
                >
                  {clients.map((c) => (
                    <option key={c.user_id} value={c.user_id}>
                      {c.name} ({c.account_code}) — {formatInrString(c.available_inr)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <span className="block text-sm font-medium text-slate-700">Adjustment Type</span>
                <div className="mt-1.5 grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1">
                  <button
                    type="button"
                    onClick={() => {
                      setFundAction('add');
                      setFundFeedback(null);
                    }}
                    className={`rounded-md px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors ${
                      fundAction === 'add'
                        ? 'bg-white text-emerald-800 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Add Funds
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setFundAction('deduct');
                      setFundFeedback(null);
                    }}
                    className={`rounded-md px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors ${
                      fundAction === 'deduct'
                        ? 'bg-white text-rose-800 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Deduct Funds
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="admin-fund-amount" className="block text-sm font-medium text-slate-700">
                  Amount (INR)
                </label>
                <div className="relative mt-1.5">
                  <span className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center font-mono text-sm text-slate-500">
                    ₹
                  </span>
                  <input
                    id="admin-fund-amount"
                    type="text"
                    inputMode="decimal"
                    value={fundAmount}
                    onChange={(e) => {
                      setFundAmount(e.target.value);
                      setFundFeedback(null);
                    }}
                    placeholder="0.00"
                    className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pr-3.5 pl-8 font-mono text-sm text-slate-900 tabular-nums focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="admin-fund-note" className="block text-sm font-medium text-slate-700">
                  Ledger Note
                </label>
                <input
                  id="admin-fund-note"
                  type="text"
                  maxLength={255}
                  value={fundNote}
                  onChange={(e) => setFundNote(e.target.value)}
                  placeholder="Admin manual INR adjustment"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
                />
              </div>

              {selectedClient && projectedClientBalance && projectedClientBalance.valid && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs space-y-1.5">
                  <div className="flex items-center justify-between text-slate-600">
                    <span>Current Available</span>
                    <span className="font-mono font-medium text-slate-900 tabular-nums">
                      {formatInrString(selectedClient.available_inr)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-slate-600">
                    <span>Projected Balance</span>
                    <span
                      className={`font-mono font-medium tabular-nums ${
                        projectedClientBalance.nextBalance < 0 ? 'text-rose-700' : 'text-slate-900'
                      }`}
                    >
                      {formatPaiseAsInr(projectedClientBalance.nextBalance)}
                    </span>
                  </div>
                </div>
              )}

              {fundFeedback && (
                <div
                  role={fundFeedback.type === 'error' ? 'alert' : 'status'}
                  className={`rounded-lg border px-3.5 py-2.5 text-sm ${
                    fundFeedback.type === 'error'
                      ? 'border-rose-200 bg-rose-50 text-rose-800'
                      : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  }`}
                >
                  {fundFeedback.text}
                </div>
              )}

              <button
                type="submit"
                disabled={fundSubmitting || clients.length === 0}
                className={`w-full rounded-lg px-4 py-2.5 text-sm font-medium text-white whitespace-nowrap transition-colors disabled:opacity-60 ${
                  fundAction === 'add'
                    ? 'bg-blue-800 hover:bg-blue-900'
                    : 'bg-rose-700 hover:bg-rose-800'
                }`}
              >
                {fundSubmitting
                  ? 'Processing Adjustment...'
                  : fundAction === 'add'
                    ? 'Credit Client Wallet'
                    : 'Deduct From Client Wallet'}
              </button>
            </form>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white lg:col-span-7">
            <div className="border-b border-slate-200 p-5">
              <h2 className="text-base font-semibold text-slate-900">Client Wallet Balances</h2>
              <p className="mt-0.5 text-sm text-slate-600">
                Live available and reserved INR balances across all registered client accounts.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm" data-testid="admin-clients-summary-table">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                    <th className="px-5 py-3">Client</th>
                    <th className="px-5 py-3 text-right">Available</th>
                    <th className="px-5 py-3 text-right">Reserved</th>
                    <th className="px-5 py-3 text-right">Select</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {clients.map((c) => {
                    const isSelected = c.user_id === selectedClientId;
                    return (
                      <tr
                        key={c.user_id}
                        className={`transition-colors ${isSelected ? 'bg-blue-50/50' : 'hover:bg-slate-50/70'}`}
                      >
                        <td className="px-5 py-3.5 whitespace-nowrap">
                          <div className="font-medium text-slate-900">{c.name}</div>
                          <div className="font-mono text-xs text-slate-500">
                            {c.account_code} · {c.email}
                          </div>
                        </td>
                        <td className="px-5 py-3.5 text-right font-mono font-medium text-slate-900 whitespace-nowrap tabular-nums">
                          {formatInrString(c.available_inr)}
                        </td>
                        <td className="px-5 py-3.5 text-right font-mono text-amber-700 whitespace-nowrap tabular-nums">
                          {formatInrString(c.reserved_inr)}
                        </td>
                        <td className="px-5 py-3.5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedClientId(c.user_id);
                              setFundFeedback(null);
                            }}
                            className={`rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                              isSelected
                                ? 'bg-slate-900 text-white'
                                : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            {isSelected ? 'Selected' : 'Select'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* TAB 3: CLIENT WALLETS & LEDGER INSPECTOR */}
      {activeTab === 'clients' && (
        <div className="space-y-6">
          <section className="rounded-xl border border-slate-200 bg-white">
            <div className="border-b border-slate-200 p-5">
              <h2 className="text-base font-semibold text-slate-900">Client Wallets Directory</h2>
              <p className="mt-0.5 text-sm text-slate-600">
                Inspect immutable ledger entries or open the fund adjustment form for any client.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm" data-testid="admin-clients-table">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                    <th className="px-5 py-3">Client</th>
                    <th className="px-5 py-3 text-right">Available INR</th>
                    <th className="px-5 py-3 text-right">Reserved INR</th>
                    <th className="px-5 py-3 text-right">Pending Requests</th>
                    <th className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {clients.map((c) => (
                    <tr key={c.user_id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="px-5 py-3.5 whitespace-nowrap">
                        <div className="font-medium text-slate-900">{c.name}</div>
                        <div className="font-mono text-xs text-slate-500">
                          {c.account_code} · {c.email}
                        </div>
                      </td>
                      <td className="px-5 py-3.5 text-right font-mono font-medium text-slate-900 whitespace-nowrap tabular-nums">
                        {formatInrString(c.available_inr)}
                      </td>
                      <td className="px-5 py-3.5 text-right font-mono text-amber-700 whitespace-nowrap tabular-nums">
                        {formatInrString(c.reserved_inr)}
                      </td>
                      <td className="px-5 py-3.5 text-right font-mono text-slate-700 whitespace-nowrap tabular-nums">
                        {c.pending_withdrawals_count}
                      </td>
                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            aria-label={`Inspect ledger for ${c.name}`}
                            onClick={() => inspectClientLedger(c)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 whitespace-nowrap transition-colors hover:bg-slate-50"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            <span>Inspect Ledger</span>
                          </button>
                          <button
                            type="button"
                            aria-label={`Adjust funds for ${c.name}`}
                            onClick={() => {
                              setSelectedClientId(c.user_id);
                              onChangeTab('funds');
                            }}
                            className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white whitespace-nowrap transition-colors hover:bg-slate-800"
                          >
                            Adjust Funds
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {inspectedClient && (
            <section className="rounded-xl border border-slate-200 bg-white">
              <div className="flex items-center justify-between gap-4 border-b border-slate-200 p-5">
                <div>
                  <h3 className="text-base font-semibold text-slate-900">
                    Ledger Audit · {inspectedClient.name} ({inspectedClient.account_code})
                  </h3>
                  <p className="mt-0.5 text-sm text-slate-600">
                    Chronological wallet events and running available balance.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setInspectedClient(null)}
                  aria-label="Close ledger audit panel"
                  className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="overflow-x-auto">
                {ledgerLoading ? (
                  <div className="p-6 text-sm text-slate-500">Loading ledger entries...</div>
                ) : inspectedLedger.length === 0 ? (
                  <div className="p-6 text-sm text-slate-500">No ledger transactions recorded yet.</div>
                ) : (
                  <table className="w-full border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                        <th className="px-5 py-3">Transaction</th>
                        <th className="px-5 py-3">Note</th>
                        <th className="px-5 py-3">Timestamp</th>
                        <th className="px-5 py-3 text-right">Amount</th>
                        <th className="px-5 py-3 text-right">Balance After</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {inspectedLedger.map((entry) => {
                        const pres = getLedgerPresentation(entry.type, entry.amount_inr);
                        const isCredit = pres.direction === 'credit';
                        return (
                          <tr key={entry.id} className="hover:bg-slate-50/70">
                            <td className="px-5 py-3 whitespace-nowrap">
                              <span className={`inline-flex items-center gap-1.5 font-medium ${pres.toneClass}`}>
                                {isCredit ? (
                                  <ArrowDownLeft className="h-3.5 w-3.5 shrink-0" />
                                ) : (
                                  <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
                                )}
                                <span>{pres.label}</span>
                              </span>
                            </td>
                            <td className="px-5 py-3 text-slate-600">{entry.note || '—'}</td>
                            <td className="px-5 py-3 font-mono text-xs text-slate-500 whitespace-nowrap tabular-nums">
                              {formatTimestamp(entry.date)}
                            </td>
                            <td
                              className={`px-5 py-3 text-right font-mono font-medium whitespace-nowrap tabular-nums ${pres.toneClass}`}
                            >
                              {formatPaiseAsInr(pres.signedPaise, { showPlus: true })}
                            </td>
                            <td className="px-5 py-3 text-right font-mono text-slate-900 whitespace-nowrap tabular-nums">
                              {formatInrString(entry.balance_after)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
