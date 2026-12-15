export type UserRole = 'client' | 'admin';

export type WithdrawalStatus = 'pending' | 'approved' | 'rejected' | 'paid';

export type LedgerTransactionType =
  | 'admin_fund_added'
  | 'admin_fund_deducted'
  | 'withdrawal_requested'
  | 'withdrawal_refunded'
  | 'withdrawal_paid';

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  role: UserRole;
  accountCode: string;
}

export interface WalletBalance {
  balance_inr: string;
  reserved_inr: string;
  available_inr: string;
}

export interface ClientWalletSummary {
  user_id: number;
  name: string;
  email: string;
  account_code: string;
  balance_inr: string;
  reserved_inr: string;
  available_inr: string;
  pending_withdrawals_count: number;
  updated_at: string;
}

export interface WithdrawalRecord {
  id: number;
  withdrawal_id: number;
  client_id: number;
  client_name?: string;
  client_email?: string;
  account_code?: string;
  amount_inr: string;
  status: WithdrawalStatus;
  created_at: string;
  updated_at: string;
  date: string;
}

export interface WalletLedgerEntry {
  id: number;
  user_id: number;
  type: LedgerTransactionType;
  amount_inr: string;
  balance_after: string;
  note: string | null;
  date: string;
}
