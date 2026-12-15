import type {
  AuthUser,
  ClientWalletSummary,
  WalletBalance,
  WalletLedgerEntry,
  WithdrawalRecord,
} from '../types/wallet';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
    this.name = 'ApiError';
  }
}

async function requestJson<T>(
  url: string,
  options: RequestInit = {},
  token?: string | null
): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(url, { ...options, headers });
  const text = await response.text();
  let data: Record<string, unknown> | null = null;
  if (text) {
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    const msg =
      (data && typeof data.detail === 'string' && data.detail) ||
      (data && typeof data.error === 'string' && data.error) ||
      `Request failed with status ${response.status}`;
    throw new ApiError(response.status, msg);
  }

  return data as T;
}

export const walletApi = {
  listDemoAccounts(): Promise<{ accounts: AuthUser[] }> {
    return requestJson('/api/auth/accounts');
  },

  startDemoSession(userId: number): Promise<{ token: string; user: AuthUser }> {
    return requestJson('/api/auth/demo-session', {
      method: 'POST',
      body: JSON.stringify({ userId }),
    });
  },

  login(email: string, password: string): Promise<{ token: string; user: AuthUser }> {
    return requestJson('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
  },

  register(name: string, email: string, password: string): Promise<{ token: string; user: AuthUser }> {
    return requestJson('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name, email, password }),
    });
  },

  getMyBalance(token: string): Promise<WalletBalance> {
    return requestJson('/api/wallet/my-balance', {}, token);
  },

  requestWithdrawal(
    token: string,
    amount: string
  ): Promise<{ success: boolean; withdrawal_id: number; amount_inr: string; status: string }> {
    return requestJson(
      '/api/wallet/withdraw',
      {
        method: 'POST',
        body: JSON.stringify({ amount }),
      },
      token
    );
  },

  getWithdrawalHistory(token: string): Promise<WithdrawalRecord[]> {
    return requestJson('/api/wallet/withdrawal-history', {}, token);
  },

  getWalletHistory(token: string): Promise<WalletLedgerEntry[]> {
    return requestJson('/api/wallet/history', {}, token);
  },

  adminListClients(token: string): Promise<ClientWalletSummary[]> {
    return requestJson('/api/admin/clients', {}, token);
  },

  adminClientLedger(token: string, clientId: number): Promise<WalletLedgerEntry[]> {
    return requestJson(`/api/admin/clients/${clientId}/ledger`, {}, token);
  },

  adminUpdateFunds(
    token: string,
    payload: { user_id: number; action: 'add' | 'deduct'; amount: string; note: string }
  ): Promise<{ success: boolean; client_id: number; balance_inr: string }> {
    return requestJson(
      '/api/admin/funds/update',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      token
    );
  },

  adminAllWithdrawals(token: string): Promise<WithdrawalRecord[]> {
    return requestJson('/api/admin/withdrawals', {}, token);
  },

  adminDecideWithdrawal(
    token: string,
    withdrawalId: number,
    action: 'approve' | 'reject'
  ): Promise<{ success: boolean; withdrawal_id: number; status: string; message: string }> {
    return requestJson(
      `/api/admin/withdrawals/${withdrawalId}/decision`,
      {
        method: 'POST',
        body: JSON.stringify({ action }),
      },
      token
    );
  },

  adminMarkWithdrawalPaid(
    token: string,
    withdrawalId: number
  ): Promise<{ success: boolean; withdrawal_id: number; status: string }> {
    return requestJson(
      `/api/admin/withdrawals/${withdrawalId}/mark-paid`,
      {
        method: 'POST',
      },
      token
    );
  },
};
