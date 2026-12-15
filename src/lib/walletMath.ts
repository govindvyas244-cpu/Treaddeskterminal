import type { LedgerTransactionType, WithdrawalStatus } from '../types/wallet.ts';

const MAX_INR_PAISE = 9_999_999_999_999_99; // Up to 16 digits before decimal + 2 decimals (Decimal(18,2) safe range in JS)

export class AmountValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AmountValidationError';
  }
}

/**
 * Parses an INR decimal input (string or number) into exact integer paise.
 * Avoids IEEE-754 floating point drift by splitting integer and fractional digits.
 */
export function parseInrToPaise(input: string | number): number {
  const raw = typeof input === 'number' ? String(input) : input;
  const trimmed = raw.trim().replaceAll(',', '');
  if (!trimmed) {
    throw new AmountValidationError('Amount is required');
  }
  if (!/^\d+(\.\d+)?$/.test(trimmed)) {
    throw new AmountValidationError('Enter a valid positive INR amount');
  }
  const [wholePart, fracPart = ''] = trimmed.split('.');
  if (fracPart.length > 2) {
    throw new AmountValidationError('INR amounts support at most 2 decimal places (paise)');
  }
  if (wholePart.length > 13) {
    throw new AmountValidationError('Amount exceeds maximum single transaction limit');
  }
  const paddedFrac = fracPart.padEnd(2, '0');
  const paise = Number(wholePart) * 100 + Number(paddedFrac);
  if (!Number.isSafeInteger(paise) || paise <= 0) {
    throw new AmountValidationError('Amount must be greater than ₹0.00');
  }
  if (paise > MAX_INR_PAISE) {
    throw new AmountValidationError('Amount exceeds maximum ledger precision');
  }
  return paise;
}

/**
 * Parses a stored INR decimal string (which may be negative, e.g. "-2500.00") into integer paise.
 */
export function parseSignedInrToPaise(input: string | number): number {
  const raw = typeof input === 'number' ? input.toFixed(2) : String(input).trim();
  if (!raw) return 0;
  const isNegative = raw.startsWith('-');
  const unsigned = isNegative ? raw.slice(1) : raw;
  if (!/^\d+(\.\d{1,2})?$/.test(unsigned)) {
    return 0;
  }
  const [whole, frac = ''] = unsigned.split('.');
  const paise = Number(whole) * 100 + Number(frac.padEnd(2, '0'));
  return isNegative ? -paise : paise;
}

/**
 * Converts integer paise back to an exact 2-decimal string (e.g., 125050 -> "1250.50").
 */
export function paiseToDecimalString(paise: number): string {
  if (!Number.isSafeInteger(paise)) {
    throw new AmountValidationError('Invalid paise value');
  }
  const sign = paise < 0 ? '-' : '';
  const abs = Math.abs(paise);
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, '0');
  return `${sign}${whole}.${frac}`;
}

const INR_NUMBER_FORMAT = new Intl.NumberFormat('en-IN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/**
 * Formats integer paise in Indian numbering convention (e.g., 12500000 -> "₹1,25,000.00").
 */
export function formatPaiseAsInr(paise: number, options?: { showPlus?: boolean }): string {
  const sign = paise < 0 ? '-' : paise > 0 && options?.showPlus ? '+' : '';
  const absRupees = Math.abs(paise) / 100;
  return `${sign}₹${INR_NUMBER_FORMAT.format(absRupees)}`;
}

/**
 * Formats an API decimal string (e.g. "45000.00" or "-2500.00") as Indian Rupee currency.
 */
export function formatInrString(decimalStr: string, options?: { showPlus?: boolean }): string {
  const paise = parseSignedInrToPaise(decimalStr);
  return formatPaiseAsInr(paise, options);
}

export interface TransactionPresentation {
  label: string;
  direction: 'credit' | 'debit';
  signedPaise: number;
  toneClass: string;
}

/**
 * Normalizes ledger entries into consistent human labels and credit/debit polarity.
 * Note: admin_fund_deducted stores positive amount in the backend schema while reducing balance;
 * this helper ensures UI displays its true debit impact.
 */
export function getLedgerPresentation(
  type: LedgerTransactionType,
  amountInr: string
): TransactionPresentation {
  const rawPaise = parseSignedInrToPaise(amountInr);
  const absPaise = Math.abs(rawPaise);

  switch (type) {
    case 'admin_fund_added':
      return {
        label: 'Admin Fund Added',
        direction: 'credit',
        signedPaise: absPaise,
        toneClass: 'text-emerald-700',
      };
    case 'admin_fund_deducted':
      return {
        label: 'Admin Fund Deducted',
        direction: 'debit',
        signedPaise: -absPaise,
        toneClass: 'text-rose-700',
      };
    case 'withdrawal_requested':
      return {
        label: 'Withdrawal Requested',
        direction: 'debit',
        signedPaise: -absPaise,
        toneClass: 'text-amber-700',
      };
    case 'withdrawal_refunded':
      return {
        label: 'Withdrawal Refunded',
        direction: 'credit',
        signedPaise: absPaise,
        toneClass: 'text-emerald-700',
      };
    case 'withdrawal_paid':
      return {
        label: 'Withdrawal Paid',
        direction: 'debit',
        signedPaise: -absPaise,
        toneClass: 'text-slate-800',
      };
  }
}

export function getWithdrawalStatusMeta(status: WithdrawalStatus): {
  label: string;
  textClass: string;
  description: string;
} {
  switch (status) {
    case 'pending':
      return {
        label: 'Pending Review',
        textClass: 'text-amber-700',
        description: 'Funds reserved; awaiting admin decision',
      };
    case 'approved':
      return {
        label: 'Approved',
        textClass: 'text-blue-700',
        description: 'Approved; manual INR payout pending',
      };
    case 'paid':
      return {
        label: 'Paid',
        textClass: 'text-emerald-700',
        description: 'Manual INR payout confirmed',
      };
    case 'rejected':
      return {
        label: 'Rejected',
        textClass: 'text-rose-700',
        description: 'Rejected; reserved funds refunded',
      };
  }
}

export function formatTimestamp(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(date);
}
