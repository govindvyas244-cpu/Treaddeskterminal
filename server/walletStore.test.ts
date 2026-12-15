import test from 'node:test';
import assert from 'node:assert/strict';
import { HttpError, WalletStore } from './walletStore';
import { hashPassword, signAuthToken, verifyAuthToken, verifyPassword } from './auth';

test('seeded store has consistent admin, clients, balances, and audit history', () => {
  const store = new WalletStore(':memory:');
  try {
    const accounts = store.listDemoAccounts();
    const admin = accounts.find((a) => a.role === 'admin');
    const aarav = accounts.find((a) => a.accountCode === 'CL-101');
    assert.ok(admin);
    assert.ok(aarav);

    const balance = store.getMyBalance(aarav);
    assert.equal(balance.balance_inr, '45000.00');
    assert.equal(balance.reserved_inr, '5000.00');
    assert.equal(balance.available_inr, '45000.00');

    const ledger = store.walletHistory(aarav);
    assert.equal(ledger.length, 6);
    assert.equal(ledger[0].balance_after, '45000.00');

    const withdrawals = store.withdrawalHistory(aarav);
    assert.equal(withdrawals.length, 2);
  } finally {
    store.close();
  }
});

test('admin fund add/deduct enforces RBAC, balance checks, and writes ledger', () => {
  const store = new WalletStore(':memory:');
  try {
    const accounts = store.listDemoAccounts();
    const admin = accounts.find((a) => a.role === 'admin')!;
    const aarav = accounts.find((a) => a.accountCode === 'CL-101')!;

    assert.throws(
      () => store.adminUpdateFunds(aarav, { user_id: aarav.id, action: 'add', amount: '1000' }),
      (err: unknown) => err instanceof HttpError && err.status === 403
    );

    const addRes = store.adminUpdateFunds(admin, {
      user_id: aarav.id,
      action: 'add',
      amount: '10000.50',
      note: 'Settlement deposit',
    });
    assert.equal(addRes.balance_inr, '55000.50');

    assert.throws(
      () =>
        store.adminUpdateFunds(admin, {
          user_id: aarav.id,
          action: 'deduct',
          amount: '999999.00',
        }),
      (err: unknown) => err instanceof HttpError && err.status === 400 && /Insufficient available balance/.test(err.message)
    );

    const deductRes = store.adminUpdateFunds(admin, {
      user_id: aarav.id,
      action: 'deduct',
      amount: '500.50',
      note: 'Fee deduction',
    });
    assert.equal(deductRes.balance_inr, '54500.00');
  } finally {
    store.close();
  }
});

test('withdrawal lifecycle: request -> approve -> mark-paid & request -> reject -> refund', () => {
  const store = new WalletStore(':memory:');
  try {
    const accounts = store.listDemoAccounts();
    const admin = accounts.find((a) => a.role === 'admin')!;
    const rohan = accounts.find((a) => a.accountCode === 'CL-103')!;

    // Admin cannot raise a withdrawal
    assert.throws(
      () => store.requestWithdrawal(admin, { amount: '100.00' }),
      (err: unknown) => err instanceof HttpError && err.status === 403
    );

    // Client cannot withdraw more than available
    assert.throws(
      () => store.requestWithdrawal(rohan, { amount: '30000.00' }),
      (err: unknown) => err instanceof HttpError && err.status === 400 && /Insufficient balance/.test(err.message)
    );

    // Raise withdrawal #1 (₹5,000.00)
    const w1 = store.requestWithdrawal(rohan, { amount: '5000.00' });
    assert.equal(w1.status, 'pending');
    let bal = store.getMyBalance(rohan);
    assert.equal(bal.balance_inr, '16500.00');
    assert.equal(bal.reserved_inr, '7500.00'); // 2500 seeded + 5000 new

    // Cannot mark-paid before approval
    assert.throws(
      () => store.markWithdrawalPaid(admin, w1.withdrawal_id),
      (err: unknown) => err instanceof HttpError && err.status === 400
    );

    // Approve w1
    const dec1 = store.decideWithdrawal(admin, w1.withdrawal_id, { action: 'approve' });
    assert.equal(dec1.status, 'approved');

    // Cannot decide again once processed
    assert.throws(
      () => store.decideWithdrawal(admin, w1.withdrawal_id, { action: 'reject' }),
      (err: unknown) => err instanceof HttpError && err.status === 400
    );

    // Mark w1 paid
    const paid1 = store.markWithdrawalPaid(admin, w1.withdrawal_id);
    assert.equal(paid1.status, 'paid');
    bal = store.getMyBalance(rohan);
    assert.equal(bal.balance_inr, '16500.00');
    assert.equal(bal.reserved_inr, '2500.00');

    // Raise withdrawal #2 (₹1,500.00) and reject -> refund
    const w2 = store.requestWithdrawal(rohan, { amount: '1500.00' });
    bal = store.getMyBalance(rohan);
    assert.equal(bal.balance_inr, '15000.00');
    assert.equal(bal.reserved_inr, '4000.00');

    const dec2 = store.decideWithdrawal(admin, w2.withdrawal_id, { action: 'reject' });
    assert.equal(dec2.status, 'rejected');
    bal = store.getMyBalance(rohan);
    assert.equal(bal.balance_inr, '16500.00');
    assert.equal(bal.reserved_inr, '2500.00');

    const ledger = store.walletHistory(rohan);
    assert.equal(ledger[0].type, 'withdrawal_refunded');
    assert.equal(ledger[0].balance_after, '16500.00');
  } finally {
    store.close();
  }
});

test('scrypt password hashing and HMAC Bearer token signing verify properly', () => {
  const hash = hashPassword('strongpass123');
  assert.equal(verifyPassword('strongpass123', hash), true);
  assert.equal(verifyPassword('wrongpass', hash), false);

  const token = signAuthToken(42);
  const payload = verifyAuthToken(token);
  assert.ok(payload);
  assert.equal(payload.uid, 42);
  assert.equal(verifyAuthToken(`${token}tampered`), null);
});
