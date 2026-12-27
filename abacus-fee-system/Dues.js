
// ============================================================
// Dues.gs — Add a due directly (a missed book, earlier dues, a corrected balance).
// Adds ONE new charge. Nothing is edited or deleted. Source = MANUAL, with an audit entry.
//  - Book of the student's current level, when that level has no BOOK charge yet  -> type BOOK, period = level
//  - everything else (earlier dues, corrections)                                   -> type OPENING, period = this month
// ============================================================

const SOURCE_MANUAL_ = 'MANUAL';

/**
 * previewAddDue(code, { amount?, target_balance?, is_book? })
 * target_balance = "he actually owes N in total": the amount added is N minus what the books say now.
 */
function previewAddDue(code, o) {
  assertOwner_('previewAddDue');
  return withReadCache_(() => dueplan_(code, o || {}));
}

function dueplan_(code, o) {
  const row = getStudentRow_(code);
  if (!row) throw new Error('Student "' + code + '" not found.');
  const s = rowToStudent_(row);
  const current = getOutstanding_(code);
  let amount;
  if (o.target_balance != null && o.target_balance !== '') {
    const t = Number(o.target_balance);
    if (!Number.isInteger(t) || t < 0) throw new Error('The balance must be a whole number.');
    amount = t - current;
    if (amount === 0) return { student_code: code, full_name: s.full_name, current, amount: 0, new_balance: current, kind: 'NONE', note: 'already_equal' };
    if (amount < 0) return { student_code: code, full_name: s.full_name, current, amount, new_balance: current, kind: 'NONE', note: 'lower', target: t };
  } else amount = Number(o.amount);
  if (!Number.isInteger(amount) || amount <= 0 || amount > 100000) throw new Error('The amount must be a whole number between 1 and 100000.');
  let kind = 'OPENING', period = fmtPeriod_(new Date()), label = 'Earlier dues (correction)';
  if (o.is_book && s.current_level) {
    const has = getAllRows_(SH.CHARGES).some(r => r[COL.CHARGES.STUDENT_CODE - 1] === code && r[COL.CHARGES.TYPE - 1] === CHARGE_TYPE.BOOK && String(r[COL.CHARGES.PERIOD - 1]) === s.current_level);
    if (!has) { kind = 'BOOK'; period = s.current_level; label = 'Book – ' + s.current_level; }
  }
  return { student_code: code, full_name: s.full_name, current_level: s.current_level, current, amount, new_balance: current + amount, kind, period, label, book_already_charged: !!o.is_book && kind !== 'BOOK' };
}

function addDue(code, o, approvedBy) {
  assertOwner_('addDue');
  if (!approvedBy) throw new Error('approvedBy is required.');
  const lock = LockService.getScriptLock();
  try {
    lockWait_(lock, 15000);
    const pv = withReadCache_(() => dueplan_(code, o || {}));
    if (o && o.expected_current != null && pv.current !== o.expected_current) throw new Error('The balance changed since this was asked. Please ask again.');
    if (pv.kind === 'NONE') throw new Error(pv.note === 'lower' ? 'He already owes more than that. Give a discount to reduce it.' : 'Nothing to add: the balance is already that.');
    const chargeId = nextId_(SH.CHARGES, 'CHG');
    appendRow_(SH.CHARGES, [chargeId, code, pv.kind === 'BOOK' ? CHARGE_TYPE.BOOK : CHARGE_TYPE.OPENING, pv.period, pv.amount, fmtDate_(new Date()), SOURCE_MANUAL_]);
    writeAudit_('ADD_DUE', chargeId, null, { student: code, amount: pv.amount, kind: pv.kind, period: pv.period, before: pv.current, after: pv.new_balance }, o && o.reason ? String(o.reason).substring(0, 100) : '', approvedBy);
    const ai = withReadCache_(() => verifyAccountingIdentity(code));
    if (!ai.passed) throw new Error('ACCOUNTING_IDENTITY_VIOLATION after adding a due: ' + ai.failures.slice(0, 3).join('; '));
    return { charge_id: chargeId, amount: pv.amount, label: pv.label, before: pv.current, after: pv.new_balance };
  } finally { lockRelease_(lock); }
}