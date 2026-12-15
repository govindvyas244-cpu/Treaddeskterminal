import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  AmountValidationError,
  paiseToDecimalString,
  parseInrToPaise,
} from '../src/lib/walletMath.ts';
import type {
  AuthUser,
  ClientWalletSummary,
  LedgerTransactionType,
  UserRole,
  WalletBalance,
  WalletLedgerEntry,
  WithdrawalRecord,
  WithdrawalStatus,
} from '../src/types/wallet.ts';

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
    this.name = 'HttpError';
  }
}

interface DbUserRow {
  id: number;
  name: string;
  email: string;
  role: UserRole;
  account_code: string;
  password_hash: string | null;
  is_demo: number;
  created_at: string;
}

interface DbWalletRow {
  id: number;
  user_id: number;
  balance_paise: number;
  reserved_paise: number;
  updated_at: string;
}

interface DbWithdrawalRow {
  id: number;
  user_id: number;
  amount_paise: number;
  status: WithdrawalStatus;
  created_at: string;
  updated_at: string;
  client_name?: string;
  client_email?: string;
  account_code?: string;
}

interface DbLedgerRow {
  id: number;
  user_id: number;
  transaction_type: LedgerTransactionType;
  amount_paise: number;
  balance_after_paise: number;
  note: string | null;
  created_at: string;
}

export class WalletStore {
  private db: DatabaseSync;

  constructor(dbPath?: string) {
    const resolvedPath = dbPath ?? path.resolve(process.cwd(), 'data', 'koshledger.db');
    if (resolvedPath !== ':memory:') {
      fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
    }
    this.db = new DatabaseSync(resolvedPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.initSchema();
    this.seedIfEmpty();
  }

  close(): void {
    this.db.close();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        email TEXT UNIQUE NOT NULL,
        role TEXT NOT NULL CHECK(role IN ('client', 'admin')),
        account_code TEXT UNIQUE NOT NULL,
        password_hash TEXT,
        is_demo INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS wallets (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        balance_paise INTEGER NOT NULL DEFAULT 0,
        reserved_paise INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS wallet_ledger (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        transaction_type TEXT NOT NULL,
        amount_paise INTEGER NOT NULL,
        balance_after_paise INTEGER NOT NULL,
        note TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS withdrawals (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        amount_paise INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected', 'paid')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_wallet_ledger_user_created
        ON wallet_ledger(user_id, created_at DESC, id DESC);
      CREATE INDEX IF NOT EXISTS idx_withdrawals_user_created
        ON withdrawals(user_id, created_at DESC, id DESC);
      CREATE INDEX IF NOT EXISTS idx_withdrawals_created
        ON withdrawals(created_at DESC, id DESC);
    `);
  }

  private seedIfEmpty(): void {
    const countRow = this.db.prepare('SELECT COUNT(*) AS cnt FROM users').get() as { cnt: number };
    if (countRow.cnt > 0) return;

    const now = Date.now();
    const iso = (minutesAgo: number) => new Date(now - minutesAgo * 60_000).toISOString();

    this.withTransaction(() => {
      const insertUser = this.db.prepare(`
        INSERT INTO users (name, email, role, account_code, password_hash, is_demo, created_at)
        VALUES (?, ?, ?, ?, NULL, 1, ?)
      `);
      const insertWallet = this.db.prepare(`
        INSERT INTO wallets (user_id, balance_paise, reserved_paise, updated_at)
        VALUES (?, ?, ?, ?)
      `);
      const insertLedger = this.db.prepare(`
        INSERT INTO wallet_ledger (user_id, transaction_type, amount_paise, balance_after_paise, note, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `);
      const insertWithdrawal = this.db.prepare(`
        INSERT INTO withdrawals (user_id, amount_paise, status, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?)
      `);

      const adminRes = insertUser.run(
        'Vikram Rao',
        'vikram.rao@koshledger.in',
        'admin',
        'ADM-001',
        iso(1440 * 10)
      );
      void adminRes;

      // Client 1: Aarav Mehta (Balance ₹45,000.00, Reserved ₹5,000.00)
      const c1 = insertUser.run(
        'Aarav Mehta',
        'aarav.mehta@example.in',
        'client',
        'CL-101',
        iso(1440 * 7)
      );
      const c1Id = Number(c1.lastInsertRowid);
      insertWallet.run(c1Id, 4500000, 500000, iso(45));
      insertLedger.run(c1Id, 'admin_fund_added', 5000000, 5000000, 'Initial NEFT treasury deposit', iso(4320));
      insertLedger.run(c1Id, 'withdrawal_requested', -1200000, 3800000, 'INR withdrawal request', iso(3100));
      insertWithdrawal.run(c1Id, 1200000, 'paid', iso(3100), iso(2800));
      insertLedger.run(c1Id, 'withdrawal_paid', -1200000, 3800000, 'Admin confirmed manual INR payout', iso(2800));
      insertLedger.run(c1Id, 'admin_fund_added', 1500000, 5300000, 'Q4 settlement credit', iso(1200));
      insertLedger.run(c1Id, 'withdrawal_requested', -500000, 4800000, 'INR withdrawal request', iso(180));
      insertWithdrawal.run(c1Id, 500000, 'pending', iso(180), iso(180));
      insertLedger.run(c1Id, 'admin_fund_deducted', 300000, 4500000, 'Platform reconciliation adjustment', iso(45));

      // Client 2: Priya Nair (Balance ₹66,500.00, Reserved ₹18,500.00)
      const c2 = insertUser.run(
        'Priya Nair',
        'priya.nair@example.in',
        'client',
        'CL-102',
        iso(1440 * 6)
      );
      const c2Id = Number(c2.lastInsertRowid);
      insertWallet.run(c2Id, 6650000, 1850000, iso(95));
      insertLedger.run(c2Id, 'admin_fund_added', 8500000, 8500000, 'RTGS escrow funding', iso(3600));
      insertLedger.run(c2Id, 'withdrawal_requested', -450000, 8050000, 'INR withdrawal request', iso(1440));
      insertWithdrawal.run(c2Id, 450000, 'rejected', iso(1440), iso(1300));
      insertLedger.run(c2Id, 'withdrawal_refunded', 450000, 8500000, 'Withdrawal rejected; funds returned', iso(1300));
      insertLedger.run(c2Id, 'withdrawal_requested', -1850000, 6650000, 'INR withdrawal request', iso(120));
      insertWithdrawal.run(c2Id, 1850000, 'approved', iso(120), iso(95));

      // Client 3: Rohan Kulkarni (Balance ₹21,500.00, Reserved ₹2,500.00)
      const c3 = insertUser.run(
        'Rohan Kulkarni',
        'rohan.kulkarni@example.in',
        'client',
        'CL-103',
        iso(1440 * 5)
      );
      const c3Id = Number(c3.lastInsertRowid);
      insertWallet.run(c3Id, 2150000, 250000, iso(30));
      insertLedger.run(c3Id, 'admin_fund_added', 2400000, 2400000, 'Client IMPS onboarding deposit', iso(2000));
      insertLedger.run(c3Id, 'withdrawal_requested', -250000, 2150000, 'INR withdrawal request', iso(30));
      insertWithdrawal.run(c3Id, 250000, 'pending', iso(30), iso(30));
    });
  }

  private withTransaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      const result = fn();
      this.db.exec('COMMIT;');
      return result;
    } catch (err) {
      try {
        this.db.exec('ROLLBACK;');
      } catch {
        // Ignore rollback errors if transaction already aborted
      }
      throw err;
    }
  }

  private requireAdmin(user: AuthUser): void {
    if (user.role !== 'admin') {
      throw new HttpError(403, 'Admin access required');
    }
  }

  private getOrCreateWalletInTx(userId: number): DbWalletRow {
    const existing = this.db
      .prepare('SELECT id, user_id, balance_paise, reserved_paise, updated_at FROM wallets WHERE user_id = ?')
      .get(userId) as DbWalletRow | undefined;
    if (existing) return existing;

    const now = new Date().toISOString();
    const res = this.db
      .prepare('INSERT INTO wallets (user_id, balance_paise, reserved_paise, updated_at) VALUES (?, 0, 0, ?)')
      .run(userId, now);
    return {
      id: Number(res.lastInsertRowid),
      user_id: userId,
      balance_paise: 0,
      reserved_paise: 0,
      updated_at: now,
    };
  }

  private parseValidAmount(amount: string | number): number {
    try {
      return parseInrToPaise(amount);
    } catch (err) {
      if (err instanceof AmountValidationError) {
        throw new HttpError(400, err.message);
      }
      throw err;
    }
  }

  // -------------------------
  // USER / AUTH QUERIES
  // -------------------------

  getUserById(id: number): AuthUser | null {
    const row = this.db
      .prepare('SELECT id, name, email, role, account_code FROM users WHERE id = ?')
      .get(id) as Omit<DbUserRow, 'password_hash' | 'is_demo' | 'created_at'> | undefined;
    if (!row) return null;
    return {
      id: row.id,
      name: row.name,
      email: row.email,
      role: row.role,
      accountCode: row.account_code,
    };
  }

  getDemoUserById(id: number): AuthUser | null {
    const row = this.db
      .prepare('SELECT id, name, email, role, account_code FROM users WHERE id = ? AND is_demo = 1')
      .get(id) as Omit<DbUserRow, 'password_hash' | 'is_demo' | 'created_at'> | undefined;
    if (!row) return null;
    return {
      id: row.id,
      name: row.name,
      email: row.email,
      role: row.role,
      accountCode: row.account_code,
    };
  }

  getUserWithPasswordByEmail(email: string): { user: AuthUser; passwordHash: string | null } | null {
    const row = this.db
      .prepare('SELECT id, name, email, role, account_code, password_hash FROM users WHERE LOWER(email) = LOWER(?)')
      .get(email.trim()) as DbUserRow | undefined;
    if (!row) return null;
    return {
      user: {
        id: row.id,
        name: row.name,
        email: row.email,
        role: row.role,
        accountCode: row.account_code,
      },
      passwordHash: row.password_hash,
    };
  }

  createClientUser(name: string, email: string, passwordHash: string): AuthUser {
    const cleanName = name.trim();
    const cleanEmail = email.trim().toLowerCase();
    if (cleanName.length < 2 || cleanName.length > 80) {
      throw new HttpError(400, 'Name must be between 2 and 80 characters');
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      throw new HttpError(400, 'Enter a valid email address');
    }

    return this.withTransaction(() => {
      const existing = this.db
        .prepare('SELECT id FROM users WHERE LOWER(email) = LOWER(?)')
        .get(cleanEmail) as { id: number } | undefined;
      if (existing) {
        throw new HttpError(400, 'An account with this email already exists');
      }

      const now = new Date().toISOString();
      const maxIdRow = this.db.prepare('SELECT COALESCE(MAX(id), 0) AS max_id FROM users').get() as {
        max_id: number;
      };
      const accountCode = `CL-${100 + maxIdRow.max_id}`;
      const res = this.db
        .prepare(
          `INSERT INTO users (name, email, role, account_code, password_hash, is_demo, created_at)
           VALUES (?, ?, 'client', ?, ?, 0, ?)`
        )
        .run(cleanName, cleanEmail, accountCode, passwordHash, now);
      const userId = Number(res.lastInsertRowid);
      this.getOrCreateWalletInTx(userId);
      return {
        id: userId,
        name: cleanName,
        email: cleanEmail,
        role: 'client',
        accountCode,
      };
    });
  }

  listDemoAccounts(): AuthUser[] {
    const rows = this.db
      .prepare('SELECT id, name, email, role, account_code FROM users WHERE is_demo = 1 ORDER BY role DESC, id ASC')
      .all() as Array<Omit<DbUserRow, 'password_hash' | 'is_demo' | 'created_at'>>;
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      email: row.email,
      role: row.role,
      accountCode: row.account_code,
    }));
  }

  // -------------------------
  // ADMIN: ADD / DEDUCT FUNDS
  // -------------------------

  adminUpdateFunds(
    admin: AuthUser,
    data: { user_id: number; action: 'add' | 'deduct'; amount: string | number; note?: string }
  ): { success: true; client_id: number; balance_inr: string } {
    this.requireAdmin(admin);
    if (data.action !== 'add' && data.action !== 'deduct') {
      throw new HttpError(400, 'Action must be "add" or "deduct"');
    }
    const amountPaise = this.parseValidAmount(data.amount);
    const note = (data.note ?? 'Admin manual INR adjustment').trim().slice(0, 255) || 'Admin manual INR adjustment';

    return this.withTransaction(() => {
      const targetUser = this.db
        .prepare('SELECT id, role FROM users WHERE id = ?')
        .get(data.user_id) as { id: number; role: UserRole } | undefined;
      if (!targetUser) {
        throw new HttpError(404, 'Client account not found');
      }
      if (targetUser.role === 'admin') {
        throw new HttpError(400, 'Cannot adjust funds for an admin account');
      }

      const wallet = this.getOrCreateWalletInTx(data.user_id);
      let nextBalance = wallet.balance_paise;
      let transactionType: LedgerTransactionType;

      if (data.action === 'add') {
        nextBalance += amountPaise;
        transactionType = 'admin_fund_added';
      } else {
        if (wallet.balance_paise < amountPaise) {
          throw new HttpError(400, 'Insufficient available balance');
        }
        nextBalance -= amountPaise;
        transactionType = 'admin_fund_deducted';
      }

      const now = new Date().toISOString();
      this.db
        .prepare('UPDATE wallets SET balance_paise = ?, updated_at = ? WHERE user_id = ?')
        .run(nextBalance, now, data.user_id);

      this.db
        .prepare(
          `INSERT INTO wallet_ledger (user_id, transaction_type, amount_paise, balance_after_paise, note, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`
        )
        .run(data.user_id, transactionType, amountPaise, nextBalance, note, now);

      return {
        success: true,
        client_id: data.user_id,
        balance_inr: paiseToDecimalString(nextBalance),
      };
    });
  }

  // -------------------------
  // CLIENT: VIEW WALLET
  // -------------------------

  getMyBalance(user: AuthUser): WalletBalance {
    const wallet = this.db
      .prepare('SELECT balance_paise, reserved_paise FROM wallets WHERE user_id = ?')
      .get(user.id) as { balance_paise: number; reserved_paise: number } | undefined;

    if (!wallet) {
      return {
        balance_inr: '0.00',
        reserved_inr: '0.00',
        available_inr: '0.00',
      };
    }

    const balanceStr = paiseToDecimalString(wallet.balance_paise);
    return {
      balance_inr: balanceStr,
      reserved_inr: paiseToDecimalString(wallet.reserved_paise),
      available_inr: balanceStr,
    };
  }

  // -------------------------
  // CLIENT: RAISE WITHDRAWAL
  // -------------------------

  requestWithdrawal(
    user: AuthUser,
    data: { amount: string | number }
  ): { success: true; withdrawal_id: number; amount_inr: string; status: 'pending' } {
    if (user.role === 'admin') {
      throw new HttpError(403, 'Client account required');
    }
    const amountPaise = this.parseValidAmount(data.amount);

    return this.withTransaction(() => {
      const wallet = this.getOrCreateWalletInTx(user.id);
      if (wallet.balance_paise < amountPaise) {
        throw new HttpError(400, 'Insufficient balance');
      }

      const nextBalance = wallet.balance_paise - amountPaise;
      const nextReserved = wallet.reserved_paise + amountPaise;
      const now = new Date().toISOString();

      this.db
        .prepare('UPDATE wallets SET balance_paise = ?, reserved_paise = ?, updated_at = ? WHERE user_id = ?')
        .run(nextBalance, nextReserved, now, user.id);

      const withdrawalRes = this.db
        .prepare(
          `INSERT INTO withdrawals (user_id, amount_paise, status, created_at, updated_at)
           VALUES (?, ?, 'pending', ?, ?)`
        )
        .run(user.id, amountPaise, now, now);

      this.db
        .prepare(
          `INSERT INTO wallet_ledger (user_id, transaction_type, amount_paise, balance_after_paise, note, created_at)
           VALUES (?, 'withdrawal_requested', ?, ?, 'INR withdrawal request', ?)`
        )
        .run(user.id, -amountPaise, nextBalance, now);

      return {
        success: true,
        withdrawal_id: Number(withdrawalRes.lastInsertRowid),
        amount_inr: paiseToDecimalString(amountPaise),
        status: 'pending',
      };
    });
  }

  // -------------------------
  // ADMIN: VIEW ALL WITHDRAWALS & CLIENTS
  // -------------------------

  allWithdrawals(admin: AuthUser): WithdrawalRecord[] {
    this.requireAdmin(admin);
    const rows = this.db
      .prepare(
        `SELECT w.id, w.user_id, w.amount_paise, w.status, w.created_at, w.updated_at,
                u.name AS client_name, u.email AS client_email, u.account_code
         FROM withdrawals w
         JOIN users u ON u.id = w.user_id
         ORDER BY w.created_at DESC, w.id DESC`
      )
      .all() as unknown as DbWithdrawalRow[];

    return rows.map((x) => ({
      id: x.id,
      withdrawal_id: x.id,
      client_id: x.user_id,
      client_name: x.client_name,
      client_email: x.client_email,
      account_code: x.account_code,
      amount_inr: paiseToDecimalString(x.amount_paise),
      status: x.status,
      created_at: x.created_at,
      updated_at: x.updated_at,
      date: x.created_at,
    }));
  }

  adminListClients(admin: AuthUser): ClientWalletSummary[] {
    this.requireAdmin(admin);
    const rows = this.db
      .prepare(
        `SELECT u.id AS user_id, u.name, u.email, u.account_code,
                COALESCE(w.balance_paise, 0) AS balance_paise,
                COALESCE(w.reserved_paise, 0) AS reserved_paise,
                COALESCE(w.updated_at, u.created_at) AS updated_at,
                (SELECT COUNT(*) FROM withdrawals wd WHERE wd.user_id = u.id AND wd.status = 'pending') AS pending_withdrawals_count
         FROM users u
         LEFT JOIN wallets w ON w.user_id = u.id
         WHERE u.role = 'client'
         ORDER BY u.id ASC`
      )
      .all() as Array<{
      user_id: number;
      name: string;
      email: string;
      account_code: string;
      balance_paise: number;
      reserved_paise: number;
      updated_at: string;
      pending_withdrawals_count: number;
    }>;

    return rows.map((row) => {
      const balanceStr = paiseToDecimalString(row.balance_paise);
      return {
        user_id: row.user_id,
        name: row.name,
        email: row.email,
        account_code: row.account_code,
        balance_inr: balanceStr,
        reserved_inr: paiseToDecimalString(row.reserved_paise),
        available_inr: balanceStr,
        pending_withdrawals_count: row.pending_withdrawals_count,
        updated_at: row.updated_at,
      };
    });
  }

  adminClientLedger(admin: AuthUser, clientId: number): WalletLedgerEntry[] {
    this.requireAdmin(admin);
    const target = this.db.prepare('SELECT id FROM users WHERE id = ?').get(clientId) as { id: number } | undefined;
    if (!target) {
      throw new HttpError(404, 'Client account not found');
    }
    return this.getLedgerRows(clientId);
  }

  // -------------------------
  // ADMIN: APPROVE / REJECT
  // -------------------------

  decideWithdrawal(
    admin: AuthUser,
    withdrawalId: number,
    data: { action: 'approve' | 'reject' }
  ): { success: true; withdrawal_id: number; status: WithdrawalStatus; message: string } {
    this.requireAdmin(admin);
    if (data.action !== 'approve' && data.action !== 'reject') {
      throw new HttpError(400, 'Decision action must be "approve" or "reject"');
    }

    return this.withTransaction(() => {
      const reqRow = this.db
        .prepare('SELECT id, user_id, amount_paise, status, created_at, updated_at FROM withdrawals WHERE id = ?')
        .get(withdrawalId) as DbWithdrawalRow | undefined;

      if (!reqRow) {
        throw new HttpError(404, 'Withdrawal not found');
      }
      if (reqRow.status !== 'pending') {
        throw new HttpError(400, 'Request already processed');
      }

      const wallet = this.getOrCreateWalletInTx(reqRow.user_id);
      const now = new Date().toISOString();
      let nextStatus: WithdrawalStatus;
      let note: string;

      if (data.action === 'approve') {
        nextStatus = 'approved';
        note = 'Withdrawal approved; payout pending';
      } else {
        if (wallet.reserved_paise < reqRow.amount_paise) {
          throw new HttpError(400, 'Reserved balance mismatch');
        }
        const nextReserved = wallet.reserved_paise - reqRow.amount_paise;
        const nextBalance = wallet.balance_paise + reqRow.amount_paise;
        this.db
          .prepare('UPDATE wallets SET balance_paise = ?, reserved_paise = ?, updated_at = ? WHERE user_id = ?')
          .run(nextBalance, nextReserved, now, reqRow.user_id);

        this.db
          .prepare(
            `INSERT INTO wallet_ledger (user_id, transaction_type, amount_paise, balance_after_paise, note, created_at)
             VALUES (?, 'withdrawal_refunded', ?, ?, 'Withdrawal rejected; funds returned', ?)`
          )
          .run(reqRow.user_id, reqRow.amount_paise, nextBalance, now);

        nextStatus = 'rejected';
        note = 'Withdrawal rejected';
      }

      this.db
        .prepare('UPDATE withdrawals SET status = ?, updated_at = ? WHERE id = ?')
        .run(nextStatus, now, withdrawalId);

      return {
        success: true,
        withdrawal_id: withdrawalId,
        status: nextStatus,
        message: note,
      };
    });
  }

  // -------------------------
  // ADMIN: CONFIRM MANUAL PAYOUT
  // -------------------------

  markWithdrawalPaid(
    admin: AuthUser,
    withdrawalId: number
  ): { success: true; withdrawal_id: number; status: 'paid' } {
    this.requireAdmin(admin);

    return this.withTransaction(() => {
      const reqRow = this.db
        .prepare('SELECT id, user_id, amount_paise, status, created_at, updated_at FROM withdrawals WHERE id = ?')
        .get(withdrawalId) as DbWithdrawalRow | undefined;

      if (!reqRow || reqRow.status !== 'approved') {
        throw new HttpError(400, 'Withdrawal must be approved first');
      }

      const wallet = this.getOrCreateWalletInTx(reqRow.user_id);
      if (wallet.reserved_paise < reqRow.amount_paise) {
        throw new HttpError(400, 'Reserved balance mismatch');
      }

      const now = new Date().toISOString();
      const nextReserved = wallet.reserved_paise - reqRow.amount_paise;

      this.db
        .prepare('UPDATE wallets SET reserved_paise = ?, updated_at = ? WHERE user_id = ?')
        .run(nextReserved, now, reqRow.user_id);

      this.db
        .prepare('UPDATE withdrawals SET status = ?, updated_at = ? WHERE id = ?')
        .run('paid', now, withdrawalId);

      this.db
        .prepare(
          `INSERT INTO wallet_ledger (user_id, transaction_type, amount_paise, balance_after_paise, note, created_at)
           VALUES (?, 'withdrawal_paid', ?, ?, 'Admin confirmed manual INR payout', ?)`
        )
        .run(reqRow.user_id, -reqRow.amount_paise, wallet.balance_paise, now);

      return {
        success: true,
        withdrawal_id: withdrawalId,
        status: 'paid',
      };
    });
  }

  // -------------------------
  // CLIENT: WITHDRAWAL & WALLET HISTORY
  // -------------------------

  withdrawalHistory(user: AuthUser): WithdrawalRecord[] {
    const rows = this.db
      .prepare(
        `SELECT id, user_id, amount_paise, status, created_at, updated_at
         FROM withdrawals
         WHERE user_id = ?
         ORDER BY created_at DESC, id DESC`
      )
      .all(user.id) as unknown as DbWithdrawalRow[];

    return rows.map((x) => ({
      id: x.id,
      withdrawal_id: x.id,
      client_id: x.user_id,
      amount_inr: paiseToDecimalString(x.amount_paise),
      status: x.status,
      created_at: x.created_at,
      updated_at: x.updated_at,
      date: x.created_at,
    }));
  }

  walletHistory(user: AuthUser): WalletLedgerEntry[] {
    return this.getLedgerRows(user.id);
  }

  private getLedgerRows(userId: number): WalletLedgerEntry[] {
    const rows = this.db
      .prepare(
        `SELECT id, user_id, transaction_type, amount_paise, balance_after_paise, note, created_at
         FROM wallet_ledger
         WHERE user_id = ?
         ORDER BY created_at DESC, id DESC`
      )
      .all(userId) as unknown as DbLedgerRow[];

    return rows.map((x) => ({
      id: x.id,
      user_id: x.user_id,
      type: x.transaction_type,
      amount_inr: paiseToDecimalString(x.amount_paise),
      balance_after: paiseToDecimalString(x.balance_after_paise),
      note: x.note,
      date: x.created_at,
    }));
  }
}
