// ============================================================
// Discounts.gs — the owner lets a student pay less for ONE fee, once.
// (Someone who pays less EVERY month has a Monthly_Fee in the Students tab instead.)
//
// Saved as a CANCELLED adjustment whose reason starts with "Discount: ", so every total already
// counts it. The fee and the payments are never edited. A discount is never income.
// ============================================================

const DISCOUNT_PREFIX_ = 'Discount: ';

function isDiscountRow_(r) {
  return r[COL.ADJUSTMENTS.TYPE - 1] === ADJUSTMENT_TYPE.CANCELLED &&
    !String(r[COL.ADJUSTMENTS.ADJUSTMENT_ID - 1]).startsWith('VOID') &&
    String(r[COL.ADJUSTMENTS.REASON - 1]).startsWith(DISCOUNT_PREFIX_);
}

/**
 * giveDiscount(code, chargeId, amount, reason, approvedBy, expectedOwed?)
 * expectedOwed = what was unpaid on this fee when it was asked. If that changed since, nothing is saved.
 */
function giveDiscount(code, chargeId, amount, reason, approvedBy, expectedOwed) {
  assertOwner_('giveDiscount');
  if (!approvedBy) throw new Error('approvedBy is required.');
  assertPositiveInt_(amount, 'amount');
  reason = String(reason || '').trim().substring(0, 100);
  if (!reason) throw new Error('Please write a short reason for the discount.');

  const lock = LockService.getScriptLock();
  try {
    lockWait_(lock, 15000);
    const row = getStudentRow_(code);
    if (!row) throw new Error(`Student "${code}" not found.`);
    const s = rowToStudent_(row);
    if (s.status === STUDENT_STATUS.DROPPED) throw new Error(`${s.full_name} has left. Use "Write off" instead.`);
    const fee = withReadCache_(() => getChargesForStudent_(code)).find(c => c.charge_id === chargeId);
    if (!fee) throw new Error('That fee was not found for this student.');
    const label = formatChargeLabel_(fee);
    if (expectedOwed != null && fee.outstanding !== expectedOwed) throw new Error(`"${label}" changed since this was asked. Please ask again.`);
    if (amount > fee.outstanding) throw new Error(`Only Rs ${fee.outstanding} is unpaid on "${label}", so the discount cannot be more than that.`);

    const id = nextId_(SH.ADJUSTMENTS, 'ADJ');
    appendRow_(SH.ADJUSTMENTS, [id, code, chargeId, ADJUSTMENT_TYPE.CANCELLED, amount, DISCOUNT_PREFIX_ + reason, approvedBy, fmtDate_(new Date())]);
    writeAudit_('GIVE_DISCOUNT', code, { charge_id: chargeId, owed: fee.outstanding }, { adjustment_id: id, amount, owed: fee.outstanding - amount }, reason, approvedBy);
    return { adjustment_id: id, full_name: s.full_name, label, amount, fee_left: fee.outstanding - amount, owes: withReadCache_(() => getOutstanding_(code)) };
  } finally {
    lockRelease_(lock);
  }
}

/** Takes a discount back: the amount is owed again. The row stays, marked VOID. */
function cancelDiscount(adjustmentId, approvedBy) {
  assertOwner_('cancelDiscount');
  if (!approvedBy) throw new Error('approvedBy is required.');
  const J = COL.ADJUSTMENTS;
  const lock = LockService.getScriptLock();
  try {
    lockWait_(lock, 15000);
    const rows = getAllRows_(SH.ADJUSTMENTS);
    const i = rows.findIndex(r => r[J.ADJUSTMENT_ID - 1] === adjustmentId && isDiscountRow_(r));
    if (i < 0) throw new Error('That discount was not found. It may already be cancelled.');
    const code = rows[i][J.STUDENT_CODE - 1], amount = Number(rows[i][J.AMOUNT - 1]);
    const s = rowToStudent_(getStudentRow_(code));
    if (s.status === STUDENT_STATUS.DROPPED) throw new Error(`${s.full_name} has left, so this discount cannot be cancelled.`);
    // e.g. taken out of an event after the discount: bringing the amount back would charge for nothing
    if (rows.some((r, k) => k > i && r[J.CHARGE_ID - 1] === rows[i][J.CHARGE_ID - 1] && r[J.TYPE - 1] === ADJUSTMENT_TYPE.CANCELLED && !isDiscountRow_(r))) {
      throw new Error('This fee was lowered or cancelled after the discount, so the discount cannot be taken back.');
    }
    getSheet_(SH.ADJUSTMENTS).getRange(i + 2, J.ADJUSTMENT_ID, 1, 6).setValues([[   // one write: ID, student, fee, type, amount, reason
      `VOID_${adjustmentId}`, code, rows[i][J.CHARGE_ID - 1], 'VOID', 0,
      `VOID: Rs ${amount} ${rows[i][J.REASON - 1]} (taken back by ${approvedBy} on ${fmtDate_(new Date())})`]]);
    writeAudit_('CANCEL_DISCOUNT', code, { adjustment_id: adjustmentId, amount }, null, '', approvedBy);
    return { full_name: s.full_name, amount, owes: withReadCache_(() => getOutstanding_(code)) };
  } finally {
    lockRelease_(lock);
  }
}

/** Every discount given, newest first. */
function getDiscounts() {
  assertOwner_('getDiscounts');
  const J = COL.ADJUSTMENTS, names = {}, fees = {};
  getAllRows_(SH.STUDENTS).forEach(r => { names[r[COL.STUDENTS.STUDENT_CODE - 1]] = r[COL.STUDENTS.FULL_NAME - 1]; });
  getAllRows_(SH.CHARGES).forEach(r => { fees[r[COL.CHARGES.CHARGE_ID - 1]] = formatChargeLabel_({ type: r[COL.CHARGES.TYPE - 1], period: String(r[COL.CHARGES.PERIOD - 1]) }); });
  return getAllRows_(SH.ADJUSTMENTS).filter(isDiscountRow_).map(r => ({
    adjustment_id: r[J.ADJUSTMENT_ID - 1], student_code: r[J.STUDENT_CODE - 1], student_name: names[r[J.STUDENT_CODE - 1]] || '',
    label: fees[r[J.CHARGE_ID - 1]] || '', amount: Number(r[J.AMOUNT - 1]), reason: String(r[J.REASON - 1]).substring(DISCOUNT_PREFIX_.length),
    approved_by: r[J.APPROVED_BY - 1], date: fmtDate_(r[J.DATE - 1])
  })).reverse();
}
