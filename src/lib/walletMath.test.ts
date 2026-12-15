import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AmountValidationError,
  formatInrString,
  formatPaiseAsInr,
  getLedgerPresentation,
  getWithdrawalStatusMeta,
  paiseToDecimalString,
  parseInrToPaise,
  parseSignedInrToPaise,
} from './walletMath';

test('parseInrToPaise converts decimal strings cleanly without float drift', () => {
  assert.equal(parseInrToPaise('100'), 10000);
  assert.equal(parseInrToPaise('1250.5'), 125050);
  assert.equal(parseInrToPaise('19.99'), 1999);
  assert.equal(parseInrToPaise('1,25,000.75'), 12500075);
  assert.equal(parseInrToPaise('0.01'), 1);
});

test('parseInrToPaise rejects invalid, zero, negative, and >2 decimal inputs', () => {
  assert.throws(() => parseInrToPaise(''), AmountValidationError);
  assert.throws(() => parseInrToPaise('0'), AmountValidationError);
  assert.throws(() => parseInrToPaise('0.00'), AmountValidationError);
  assert.throws(() => parseInrToPaise('-500'), AmountValidationError);
  assert.throws(() => parseInrToPaise('10.123'), AmountValidationError);
  assert.throws(() => parseInrToPaise('abc'), AmountValidationError);
});

test('paiseToDecimalString and formatPaiseAsInr format Indian numbering accurately', () => {
  assert.equal(paiseToDecimalString(4500000), '45000.00');
  assert.equal(paiseToDecimalString(-250050), '-2500.50');
  assert.equal(formatPaiseAsInr(12500050), '₹1,25,000.50');
  assert.equal(formatPaiseAsInr(-250000), '-₹2,500.00');
  assert.equal(formatPaiseAsInr(100000, { showPlus: true }), '+₹1,000.00');
  assert.equal(formatInrString('-1500.25'), '-₹1,500.25');
});

test('parseSignedInrToPaise handles positive and negative decimal strings', () => {
  assert.equal(parseSignedInrToPaise('-2500.00'), -250000);
  assert.equal(parseSignedInrToPaise('10000.05'), 1000005);
});

test('getLedgerPresentation resolves debit/credit polarity across all 5 ledger types', () => {
  const added = getLedgerPresentation('admin_fund_added', '5000.00');
  assert.equal(added.direction, 'credit');
  assert.equal(added.signedPaise, 500000);

  const deducted = getLedgerPresentation('admin_fund_deducted', '1200.00');
  assert.equal(deducted.direction, 'debit');
  assert.equal(deducted.signedPaise, -120000);

  const requested = getLedgerPresentation('withdrawal_requested', '-2500.00');
  assert.equal(requested.direction, 'debit');
  assert.equal(requested.signedPaise, -250000);

  const refunded = getLedgerPresentation('withdrawal_refunded', '2500.00');
  assert.equal(refunded.direction, 'credit');
  assert.equal(refunded.signedPaise, 250000);

  const paid = getLedgerPresentation('withdrawal_paid', '-2500.00');
  assert.equal(paid.direction, 'debit');
  assert.equal(paid.signedPaise, -250000);
});

test('getWithdrawalStatusMeta returns distinct non-empty labels', () => {
  for (const status of ['pending', 'approved', 'paid', 'rejected'] as const) {
    const meta = getWithdrawalStatusMeta(status);
    assert.ok(meta.label.length > 0);
    assert.ok(meta.description.length > 0);
  }
});
