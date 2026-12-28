// ============================================================
// Payments.gs — proposePayment, commit, allocation engine.
//
// FINANCIAL CRITICAL — every rule here maps to a confirmed
// business rule from the brief. Do not change logic without
// updating the brief and re-running tests.
//
// Flow:
//   proposePayment() → returns proposal + one-time token (NO writes)
//   commit(token)    → writes Payment + Allocations + Audit, then verifies
// ============================================================

// ── Allocation engine ────────────────────────────────────────

/**
 * Sort comparator for pending charges:
 *   Primary:   Due_Date ascending (oldest first)
 *   Secondary: KIT (1) < BOOK (2) < TUITION (3) < OPENING (4)
 */
function chargeComparator_(a, b) {
  if (a.due_date < b.due_date) return -1;
  if (a.due_date > b.due_date) return  1;
  const pa = CHARGE_TYPE_PRIORITY[a.type] || 99;
  const pb = CHARGE_TYPE_PRIORITY[b.type] || 99;
  return pa - pb;
}

/**
 * Run the allocation algorithm.
 *
 * Supports three modes:
 *  (a) OLDEST_FIRST (default): Greedily allocates to oldest due charges.
 *  (b) SPECIFIC_ITEM: Allocates up to charge.outstanding for one specified charge.
 *  (c) CUSTOM_SPLIT: Allocates user-specified amounts per charge.
 *
 * @param {Object[]} pendingCharges  - Sorted array of charge objects (outstanding > 0).
 * @param {number}   paymentAmount   - Total payment to allocate (positive integer).
 * @param {string[]} [targetPeriods] - If set, only allocate to charges in these periods.
 * @param {Object}   [options]       - { mode, specific_charge_id, custom_split }
 * @return {{ allocations: Object[], unallocated: number }}
 */
function allocate_(pendingCharges, paymentAmount, targetPeriods, options) {
  const opts = options || {};
  const allocations = [];

  // Mode (c): Custom split
  if (opts.mode === 'CUSTOM_SPLIT' || (opts.custom_split && Object.keys(opts.custom_split).length > 0)) {
    const split = opts.custom_split || {};
    let totalSplit = 0;

    const chargeMap = {};
    pendingCharges.forEach(c => { chargeMap[c.charge_id] = c; });

    for (const chgId in split) {
      const splitAmt = Number(split[chgId]);
      if (splitAmt <= 0) continue;
      if (!Number.isInteger(splitAmt)) {
        throw new Error(`Custom split amount for charge "${chgId}" must be an integer.`);
      }

      const charge = chargeMap[chgId];
      if (!charge) {
        throw new Error(`Charge "${chgId}" not found in student's pending charges.`);
      }
      if (splitAmt > charge.outstanding) {
        throw new Error(
          `CUSTOM_SPLIT_EXCEEDED: Cannot allocate ₹${splitAmt} to "${formatChargeLabel_(charge)}" ` +
          `(due: ₹${charge.outstanding}). Split amount must be ≤ remaining due.`
        );
      }
      totalSplit += splitAmt;
    }

    if (totalSplit > paymentAmount) {
      throw new Error(
        `CUSTOM_SPLIT_EXCEEDED_PAYMENT: Total allocated in custom split (₹${totalSplit}) ` +
        `exceeds total payment amount (₹${paymentAmount}).`
      );
    }

    pendingCharges.forEach(charge => {
      const apply = Number(split[charge.charge_id]) || 0;
      if (apply > 0) {
        allocations.push({
          charge_id         : charge.charge_id,
          label             : formatChargeLabel_(charge),
          type              : charge.type,
          period            : charge.period,
          charge_amount     : charge.amount,
          previously_paid   : charge.allocated,
          this_payment      : apply,
          remaining_after   : charge.outstanding - apply
        });
      }
    });

    const unallocated = paymentAmount - totalSplit;
    return { allocations, unallocated };
  }

  // Mode (b): Pay a specific item
  if (opts.mode === 'SPECIFIC_ITEM' || opts.specific_charge_id) {
    const targetId = opts.specific_charge_id;
    const charge = pendingCharges.find(c => c.charge_id === targetId);
    if (!charge) {
      throw new Error(`Specific charge "${targetId}" not found in student's pending charges.`);
    }
    const apply = Math.min(paymentAmount, charge.outstanding);
    if (apply > 0) {
      allocations.push({
        charge_id         : charge.charge_id,
        label             : formatChargeLabel_(charge),
        type              : charge.type,
        period            : charge.period,
        charge_amount     : charge.amount,
        previously_paid   : charge.allocated,
        this_payment      : apply,
        remaining_after   : charge.outstanding - apply
      });
    }
    const unallocated = paymentAmount - apply;
    return { allocations, unallocated };
  }

  // Mode (a): Oldest first (default)
  let charges = pendingCharges.slice().sort(chargeComparator_);
  if (targetPeriods && targetPeriods.length > 0) {
    charges = charges.filter(c => targetPeriods.includes(c.period));
  }

  let remaining = paymentAmount;
  charges.forEach(charge => {
    if (remaining <= 0) return;
    const outstanding = charge.outstanding;
    if (outstanding <= 0) return;
    const apply = Math.min(remaining, outstanding);
    allocations.push({
      charge_id         : charge.charge_id,
      label             : formatChargeLabel_(charge),
      type              : charge.type,
      period            : charge.period,
      charge_amount     : charge.amount,
      previously_paid   : charge.allocated,
      this_payment      : apply,
      remaining_after   : outstanding - apply
    });
    remaining -= apply;
  });

  return { allocations, unallocated: remaining };
}

// ── Token management ─────────────────────────────────────────

/**
 * Clean up expired tokens and old used tokens from Script Properties
 * so they do not accumulate and hit storage limits.
 */
function cleanupExpiredTokens_() {
  try {
    const props = PropertiesService.getScriptProperties();
    const all = props.getProperties();
    const now = Date.now();
    const keysToDelete = [];

    for (const key in all) {
      if (key.startsWith('TOKEN_')) {
        try {
          const rec = JSON.parse(all[key]);
          // Prune if expired, or if used and older than 1 hour
          if (rec.expires_at < now || (rec.used && (now - new Date(rec.created_at).getTime() > 3600000))) {
            keysToDelete.push(key);
          }
        } catch (e) {
          keysToDelete.push(key); // prune corrupt property
        }
      }
    }

    keysToDelete.forEach(k => props.deleteProperty(k));
    return keysToDelete.length;
  } catch (err) {
    Logger.log('Warning in cleanupExpiredTokens_: ' + err.message);
    return 0;
  }
}

/**
 * Store a commit token in Script Properties.
 * Key: 'TOKEN_<uuid>'
 * Value: JSON with { proposal, used, created_at, expires_at }
 */
function storeToken_(token, proposal) {
  cleanupExpiredTokens_();
  const expiresAt = Date.now() + TOKEN_EXPIRY_MS;
  const record = {
    proposal,
    used        : false,
    created_at  : new Date().toISOString(),
    expires_at  : expiresAt
  };
  PropertiesService.getScriptProperties().setProperty(
    `TOKEN_${token}`, JSON.stringify(record)
  );
}

function loadToken_(token) {
  const raw = PropertiesService.getScriptProperties().getProperty(`TOKEN_${token}`);
  return raw ? JSON.parse(raw) : null;
}

function markTokenUsed_(token) {
  const rec = loadToken_(token);
  if (!rec) return;
  rec.used = true;
  PropertiesService.getScriptProperties().setProperty(
    `TOKEN_${token}`, JSON.stringify(rec)
  );
}

/** True if this exact payment (student, amount, date and reference) is already recorded. Needs a reference. */
function isDuplicatePayment_(studentCode, payment) {
  if (!payment.reference) return false;
  return getAllRows_(SH.PAYMENTS).some(r =>
    r[COL.PAYMENTS.STUDENT_CODE - 1] === studentCode &&
    Number(r[COL.PAYMENTS.AMOUNT - 1]) === payment.amount &&
    fmtDate_(r[COL.PAYMENTS.DATE - 1]) === payment.date &&
    r[COL.PAYMENTS.REFERENCE - 1] === payment.reference
  );
}

/** How many payments of this student already have the same amount and date (cash has no reference to compare). */
function countSamePayments_(studentCode, payment) {
  return getAllRows_(SH.PAYMENTS).filter(r =>
    r[COL.PAYMENTS.STUDENT_CODE - 1] === studentCode &&
    !String(r[COL.PAYMENTS.PAYMENT_ID - 1]).startsWith('VOID') && r[COL.PAYMENTS.METHOD - 1] !== 'VOID' &&
    Number(r[COL.PAYMENTS.AMOUNT - 1]) === payment.amount &&
    fmtDate_(r[COL.PAYMENTS.DATE - 1]) === payment.date
  ).length;
}

/** Recorded payments of any student with this reference (spaces, capitals and the "(Moved from ...)" note on a moved payment are ignored). */
function paymentsWithReference_(reference) {
  const key = v => String(v || '').replace(/\s/g, '').toLowerCase();
  if (!key(reference)) return [];
  // Only the recorded side loses the note, so moving a payment does not warn about the payment being moved.
  const recorded = v => key(String(v || '').replace(/\(Moved from [^)]*\)/g, ''));
  return getAllRows_(SH.PAYMENTS).filter(r => recorded(r[COL.PAYMENTS.REFERENCE - 1]) === key(reference) &&
    r[COL.PAYMENTS.METHOD - 1] !== 'VOID' && !String(r[COL.PAYMENTS.PAYMENT_ID - 1]).startsWith('VOID'));
}

/** Warning text when a payment, or a demo-round advance, with this reference is already recorded, or ''. */
function referenceWarning_(reference) {
  const dup = paymentsWithReference_(reference)[0];
  if (!dup) return advanceReferenceWarning_(reference);
  const code = dup[COL.PAYMENTS.STUDENT_CODE - 1];
  const row = getStudentRow_(code);
  return 'A payment with this reference is already recorded for ' + (row ? row[COL.STUDENTS.FULL_NAME - 1] : code) + ' (Rs ' + dup[COL.PAYMENTS.AMOUNT - 1] + ' on ' + fmtDate_(dup[COL.PAYMENTS.DATE - 1]) + '). It may be the same payment.';
}

/** The same check for demo-round advances. APPLIED ones are already normal payments. */
function advanceReferenceWarning_(reference) {
  const A = COL.PROSPECT_PAYMENTS, key = v => String(v || '').replace(/\s/g, '').toLowerCase();
  if (!key(reference)) return '';
  const adv = rowsOrEmpty_(SH.PROSPECT_PAYMENTS).find(r => key(r[A.REFERENCE - 1]) === key(reference) &&
    [ADVANCE_STATE.HELD, ADVANCE_STATE.REFUNDED].indexOf(r[A.STATE - 1]) >= 0);
  if (!adv) return '';
  const parent = getAllRows_(SH.PROSPECTS).find(r => r[COL.PROSPECTS.PROSPECT_ID - 1] === adv[A.PROSPECT_ID - 1]);
  return 'An advance with this reference is already recorded for ' + (parent ? parent[COL.PROSPECTS.PARENT_NAME - 1] : 'a demo-round parent') +
    ' (demo round, Rs ' + adv[A.AMOUNT - 1] + ' on ' + fmtDate_(adv[A.DATE - 1]) + '). It may be the same payment.';
}

/**
 * Stop if the books changed after this proposal was prepared, for example when a second
 * approval card for the same dues was approved first. Call only while holding the script lock.
 */
function assertProposalStillValid_(proposal) {
  if (isDuplicatePayment_(proposal.student_code, proposal.payment)) {
    throw new Error('DUPLICATE PAYMENT DETECTED: this payment is already recorded. Nothing new was saved.');
  }
  if (proposal.same_reference !== undefined && paymentsWithReference_(proposal.payment.reference).length > proposal.same_reference) {
    throw new Error('A payment with the same reference was recorded after this was prepared. Nothing new was saved. If one transfer covers two students, please prepare this one again.');
  }
  const outstanding = {};
  getChargesForStudent_(proposal.student_code).forEach(c => { outstanding[c.charge_id] = c.outstanding; });
  proposal.allocations.forEach(a => {
    if (a.this_payment > (outstanding[a.charge_id] || 0)) {
      throw new Error(`DUES CHANGED: "${a.label}" was paid or changed after this was prepared. Nothing was saved. Please prepare the payment again.`);
    }
  });
  if (proposal.same_payments !== undefined && countSamePayments_(proposal.student_code, proposal.payment) > proposal.same_payments) {
    throw new Error(`Rs ${proposal.payment.amount} for ${proposal.student_name} on ${proposal.payment.date} was just recorded by someone. Nothing new was saved. If this is a second payment, please prepare it again.`);
  }
}

// ── Public API ───────────────────────────────────────────────

/**
 * proposePayment(params)
 *
 * Builds and returns a proposed allocation. Writes nothing.
 * Creates advance charge rows on demand if target_months are in the future.
 * Issues a one-time, 10-minute commit token.
 *
 * @param {Object} p
 * @param {string}   p.student_code  - Must exist and be findable.
 * @param {number}   p.amount        - Positive integer (INR).
 * @param {string}   p.date          - Payment date 'YYYY-MM-DD'.
 * @param {string}   p.method        - CASH / UPI / BANK_TRANSFER / OTHER.
 * @param {string}   [p.reference]   - UPI ref / cheque no etc.
 * @param {string[]} [p.target_months] - 'YYYY-MM' list if owner specifies months.
 * @param {string}   [p.user]
 * @param {string[]} [p.warnings]    - Extra warnings to show on the card.
 *
 * @return {Object} proposal with:
 *   token, student_code, student_name, payment, allocations, unallocated,
 *   advance_charges_created, warnings, expires_at
 */
function proposePayment(p) {
  assertOwner_('proposePayment');

  // ── Validate inputs ──
  if (!p.student_code) throw new Error('student_code is required.');
  assertPositiveInt_(p.amount, 'amount');
  assertValidDate_(p.date);
  if (!p.method) throw new Error('method is required.');

  const user = p.user || currentUser_();

  // ── Find student ──
  const studentRow = getStudentRow_(p.student_code);
  if (!studentRow) throw new Error(`Student "${p.student_code}" not found.`);
  const student = rowToStudent_(studentRow);
  if (student.status === STUDENT_STATUS.DROPPED && student.dues_state !== DUES_STATE.OPEN) {
    throw new Error(`Student "${p.student_code}" has no open dues (dues_state: ${student.dues_state || 'none'}).`);
  }

  // ── Duplicate detection ──
  if (isDuplicatePayment_(p.student_code, p)) {
    throw new Error(
      `DUPLICATE PAYMENT DETECTED: student=${p.student_code}, ` +
      `amount=${p.amount}, date=${p.date}, ref=${p.reference}. ` +
      `Use explicit override if intentional.`
    );
  }

  // ── Create advance charge rows if owner specified future months ──
  let advanceCreated = [];
  if (p.target_months && p.target_months.length > 0) {
    const sorted = p.target_months.slice().sort();
    const furthest = sorted[sorted.length - 1];
    const today = fmtPeriod_(new Date());
    if (furthest > today) {
      const lock = LockService.getScriptLock();
      try {
        lockWait_(lock, 10000);
        advanceCreated = createAdvanceCharges_(p.student_code, furthest);
      } finally {
        lockRelease_(lock);
      }
    }
  } else {
    // Also create advance rows if the payment seems to cover future months
    // (we do this lazily: only when target_months is supplied)
  }

  // ── Get pending charges ──
  const pending = getChargesForStudent_(p.student_code)
    .filter(c => c.outstanding > 0);

  // ── Run allocation engine ──
  const { allocations, unallocated } = allocate_(pending, p.amount, p.target_months, {
    mode               : p.mode,
    specific_charge_id : p.specific_charge_id,
    custom_split       : p.custom_split
  });

  // Table of all pending items with plain labels for Pay screen
  const pendingItemsTable = pending.map(c => {
    const allocItem = allocations.find(a => a.charge_id === c.charge_id);
    const applied = allocItem ? allocItem.this_payment : 0;
    return {
      charge_id       : c.charge_id,
      label           : formatChargeLabel_(c),
      type            : c.type,
      period          : c.period,
      due_date        : c.due_date,
      amount          : c.amount,
      allocated       : c.allocated,
      outstanding     : c.outstanding,
      applied         : applied,
      remaining_after : c.outstanding - applied
    };
  });

  // ── Warnings ──
  const refWarning = referenceWarning_(p.reference);
  const warnings = Array.from(new Set((p.warnings || []).concat(refWarning || [])));
  if (unallocated > 0 && !p.target_months) {
    warnings.push(`Rs ${unallocated} is unallocated (payment exceeds all current dues). It will be preserved as credit on this payment record. Do you want to advance-allocate it to future months?`);
  }
  const samePayments = countSamePayments_(p.student_code, p);
  if (samePayments > 0) {
    warnings.push(`Rs ${p.amount} on ${p.date} is already recorded for this student. Approve only if this is another payment.`);
  }
  if (p.amount > FEE.TUITION * 12) {
    warnings.push(`Unusual amount: Rs ${p.amount} is more than 12 months of tuition. Please confirm.`);
  }

  // ── Build proposal and token ──
  const token   = Utilities.getUuid();
  const expiresAt = new Date(Date.now() + TOKEN_EXPIRY_MS).toISOString();

  const proposal = {
    token,
    student_code           : p.student_code,
    student_name           : student.full_name,
    payment                : { amount: p.amount, date: p.date, method: p.method, reference: p.reference || '' },
    allocations,
    unallocated,
    pending_items_table    : pendingItemsTable,
    advance_charges_created: advanceCreated,
    same_payments          : samePayments,
    same_reference         : paymentsWithReference_(p.reference).length,
    warnings,
    expires_at             : expiresAt
  };

  storeToken_(token, proposal);
  return proposal;
}

/**
 * getPendingItemsForStudent(studentCode)
 *
 * Returns all pending charges for a student with plain labels, due dates,
 * amounts, allocated, and outstanding balances.
 * Used by the Pay screen custom split table.
 *
 * @param {string} studentCode
 * @return {Object[]}
 */
function getPendingItemsForStudent(studentCode) {
  assertOwner_('getPendingItemsForStudent');
  if (!studentCode) throw new Error('studentCode is required.');

  const pending = getChargesForStudent_(studentCode)
    .filter(c => c.outstanding > 0)
    .sort(chargeComparator_);

  return pending.map(c => ({
    charge_id   : c.charge_id,
    label       : formatChargeLabel_(c),
    type        : c.type,
    period      : c.period,
    due_date    : c.due_date,
    amount      : c.amount,
    allocated   : c.allocated,
    outstanding : c.outstanding
  }));
}

/**
 * commit(token, user?)
 *
 * Applies a proposed payment to the spreadsheet.
 *
 * Steps:
 *  1. Acquire ScriptLock (single writer).
 *  2. Validate token (exists, not used, not expired) and that the dues are still unpaid.
 *     This must happen INSIDE the lock, or two approvals at once could both pass.
 *  3. Write Payment row.
 *  4. Write Allocation rows.
 *  5. Read back and verify every written row.
 *  6. If verification fails → delete written rows and throw (nothing half-saved).
 *  7. Update Dues_State for DROPPED student if now cleared.
 *  8. Write Audit.
 *  9. Mark token used.
 * 10. Release lock.
 *
 * @param {string} token
 * @param {string} [user]
 * @return {Object} - { payment_id, allocation_ids, unallocated, verification }
 */
function commit(token, user) {
  assertOwner_('commit');

  const lock = LockService.getScriptLock();
  lockWait_(lock, 10000);
  try {
    return commitLocked_(token, user);
  } finally {
    lockRelease_(lock);
  }
}

/** The body of commit(). Call only while holding the script lock. */
function commitLocked_(token, user) {
  // ── Token validation ──
  const rec = loadToken_(token);
  if (!rec) throw new Error(`Token "${token}" is invalid or has expired.`);
  if (rec.used) throw new Error(`COMMIT TOKEN ALREADY USED: "${token}". This payment has already been recorded.`);
  if (Date.now() > rec.expires_at) throw new Error(`Commit token expired at ${rec.expires_at}.`);

  const proposal  = rec.proposal;
  const p         = proposal.payment;
  const sc        = proposal.student_code;
  const currentUsr = user || currentUser_();

  assertProposalStillValid_(proposal);

  const writtenRows = []; // track { sheet, rowNum } for rollback

  try {
    // ── 3. Write Payment row ──
    const paymentId = nextId_(SH.PAYMENTS, 'PMT');
    const pmtRowNum = appendRow_(SH.PAYMENTS, [
      paymentId, sc, p.date, p.amount, p.method,
      p.reference || '', proposal.unallocated, currentUsr, ''
    ]);
    writtenRows.push({ sheet: SH.PAYMENTS, rowNum: pmtRowNum, id: paymentId });

    // ── 4. Write Allocation rows ──
    const allocIds = [];
    proposal.allocations.forEach(alloc => {
      const allocId = nextId_(SH.ALLOCATIONS, 'ALC');
      const alcRowNum = appendRow_(SH.ALLOCATIONS, [
        allocId, paymentId, alloc.charge_id, alloc.this_payment
      ]);
      allocIds.push(allocId);
      writtenRows.push({ sheet: SH.ALLOCATIONS, rowNum: alcRowNum, id: allocId });
    });

    // ── 5. Read-back verification ──
    const pmtVerify = getSheet_(SH.PAYMENTS).getRange(pmtRowNum, 1, 1, 9).getValues()[0];
    if (pmtVerify[COL.PAYMENTS.PAYMENT_ID - 1] !== paymentId ||
        Number(pmtVerify[COL.PAYMENTS.AMOUNT - 1]) !== p.amount ||
        String(pmtVerify[COL.PAYMENTS.STUDENT_CODE - 1]) !== sc) {
      throw new Error(`VERIFICATION FAILED: Payment row ${pmtRowNum} does not match expected values.`);
    }

    // Verify each allocation
    proposal.allocations.forEach((alloc, i) => {
      const alcRow = writtenRows[i + 1].rowNum;
      const alcVerify = getSheet_(SH.ALLOCATIONS).getRange(alcRow, 1, 1, 4).getValues()[0];
      if (Number(alcVerify[COL.ALLOCATIONS.AMOUNT - 1]) !== alloc.this_payment) {
        throw new Error(`VERIFICATION FAILED: Allocation row ${alcRow} amount mismatch.`);
      }
    });

    // ── 7. Update DROPPED student's Dues_State if now cleared ──
    const studentRow2 = getStudentRow_(sc);
    if (studentRow2 && studentRow2[COL.STUDENTS.STATUS - 1] === STUDENT_STATUS.DROPPED) {
      const newOutstanding = getOutstanding_(sc);
      if (newOutstanding === 0 && studentRow2[COL.STUDENTS.DUES_STATE - 1] === DUES_STATE.OPEN) {
        const shRow = getStudentSheetRow_(sc);
        updateCell_(SH.STUDENTS, shRow, COL.STUDENTS.DUES_STATE, DUES_STATE.CLEARED);
        writeAudit_('DUES_CLEARED', sc, DUES_STATE.OPEN, DUES_STATE.CLEARED, 'Payment received', currentUsr);
      }
    }

    // ── 8. Audit ──
    writeAudit_('RECORD_PAYMENT', paymentId, null, {
      student: sc, amount: p.amount, method: p.method,
      allocations: allocIds.length, unallocated: proposal.unallocated
    }, '', currentUsr);

    // ── 9. Mark token used ──
    markTokenUsed_(token);

    return {
      payment_id      : paymentId,
      allocation_ids  : allocIds,
      unallocated     : proposal.unallocated,
      verification    : 'PASSED'
    };

  } catch (e) {
    // ── 6. Rollback: Mark written rows VOID (NEVER delete rows) ──
    writtenRows.forEach(({ sheet, rowNum, id }) => {
      try {
        markRowVoid_(sheet, rowNum, id, e.message);
      } catch (_) { /* best-effort */ }
    });
    writeAudit_('ROLLBACK_VOID', sc, null,
      { rows_voided: writtenRows.length, reason: e.message },
      'Verification failed — rows preserved as VOID', currentUsr);
    throw new Error(`COMMIT FAILED (marked ${writtenRows.length} rows VOID): ${e.message}`);
  }
}

/**
 * previewCancelPayment(paymentId)
 *
 * Previews what will happen if a payment is cancelled (reversed).
 * Returns:
 *  - payment details
 *  - charges that will be restored (unpaid again)
 *  - unallocated amount that will be freed
 *  - student's current and projected new outstanding balance
 */
function previewCancelPayment(paymentId) {
  assertOwner_('previewCancelPayment');
  if (!paymentId) throw new Error('paymentId is required.');

  const pmtRows = getAllRows_(SH.PAYMENTS);
  const pmt = pmtRows.find(r => {
    const curId = String(r[COL.PAYMENTS.PAYMENT_ID - 1]);
    return curId === paymentId || curId === `VOID_${paymentId}`;
  });
  if (!pmt) throw new Error(`Payment "${paymentId}" not found.`);

  if (String(pmt[COL.PAYMENTS.PAYMENT_ID - 1]).startsWith('VOID') || pmt[COL.PAYMENTS.METHOD - 1] === 'VOID') {
    throw new Error(`ALREADY_VOID: Payment "${paymentId}" is already VOID.`);
  }

  const sc = pmt[COL.PAYMENTS.STUDENT_CODE - 1];
  const student = rowToStudent_(getStudentRow_(sc));
  const amount = Number(pmt[COL.PAYMENTS.AMOUNT - 1]);
  const unallocated = Number(pmt[COL.PAYMENTS.UNALLOCATED_AMOUNT - 1]) || 0;

  // Find all allocations for this payment
  const allAllocs = getAllRows_(SH.ALLOCATIONS);
  const pmtAllocs = allAllocs.filter(r =>
    r[COL.ALLOCATIONS.PAYMENT_ID - 1] === paymentId &&
    !String(r[COL.ALLOCATIONS.ALLOCATION_ID - 1]).startsWith('VOID')
  );

  const allCharges = getAllRows_(SH.CHARGES);
  const chargeMap = {};
  allCharges.forEach(r => {
    chargeMap[r[COL.CHARGES.CHARGE_ID - 1]] = {
      charge_id : r[COL.CHARGES.CHARGE_ID - 1],
      type      : r[COL.CHARGES.TYPE - 1],
      period    : String(r[COL.CHARGES.PERIOD - 1]),
      amount    : Number(r[COL.CHARGES.AMOUNT - 1]),
      due_date  : fmtDate_(r[COL.CHARGES.DUE_DATE - 1])
    };
  });

  const chargesRestored = pmtAllocs.map(a => {
    const chgId = a[COL.ALLOCATIONS.CHARGE_ID - 1];
    const allocAmt = Number(a[COL.ALLOCATIONS.AMOUNT - 1]);
    const chg = chargeMap[chgId];
    return {
      allocation_id : a[COL.ALLOCATIONS.ALLOCATION_ID - 1],
      charge_id     : chgId,
      label         : chg ? formatChargeLabel_(chg) : chgId,
      amount_freed  : allocAmt
    };
  });

  const currentOutstanding = getOutstanding_(sc);
  const totalAllocatedFreed = chargesRestored.reduce((sum, c) => sum + c.amount_freed, 0);
  const newOutstanding = currentOutstanding + totalAllocatedFreed;

  return {
    payment_id          : paymentId,
    student_code        : sc,
    student_name        : student ? student.full_name : sc,
    date                : fmtDate_(pmt[COL.PAYMENTS.DATE - 1]),
    amount              : amount,
    method              : pmt[COL.PAYMENTS.METHOD - 1],
    reference           : pmt[COL.PAYMENTS.REFERENCE - 1] || '',
    unallocated_freed   : unallocated,
    charges_restored    : chargesRestored,
    current_outstanding : currentOutstanding,
    new_outstanding     : newOutstanding
  };
}

/**
 * cancelPayment(paymentId, reason, approvedBy)
 *
 * Reverses a payment. NEVER deletes rows.
 *  - Marks Payment row VOID (sets Payment_ID -> VOID_..., Method -> VOID, Notes -> reason).
 *    CRITICAL: Keeps original Amount visible (does NOT overwrite with 0).
 *  - Sets Unallocated_Amount -> 0.
 *  - Marks each Allocation row VOID (Allocation_ID -> VOID_..., Payment_ID -> VOID, Amount -> 0).
 *  - Restores Dues_State -> OPEN if student is DROPPED.
 *  - Writes Audit log.
 *  - Verifies accounting identity holds.
 */
function cancelPayment(paymentId, reason, approvedBy) {
  assertOwner_('cancelPayment');
  if (!paymentId) throw new Error('paymentId is required.');
  if (!reason || String(reason).trim() === '') throw new Error('Reason is mandatory for cancelling a payment.');
  if (!approvedBy) throw new Error('approvedBy is required for cancelPayment.');

  const lock = LockService.getScriptLock();
  try {
    lockWait_(lock, 10000);

    // 1. Locate payment row in sheet
    const pmtSheet = getSheet_(SH.PAYMENTS);
    const pmtValues = pmtSheet.getDataRange().getValues();
    let pmtRowNum = -1;
    let pmtRow = null;

    for (let i = 1; i < pmtValues.length; i++) {
      const curId = String(pmtValues[i][COL.PAYMENTS.PAYMENT_ID - 1]);
      if (curId === paymentId || curId === `VOID_${paymentId}`) {
        pmtRowNum = i + 1; // 1-based sheet row
        pmtRow = pmtValues[i];
        break;
      }
    }

    if (pmtRowNum === -1) {
      throw new Error(`Payment "${paymentId}" not found.`);
    }

    if (String(pmtRow[COL.PAYMENTS.PAYMENT_ID - 1]).startsWith('VOID') || pmtRow[COL.PAYMENTS.METHOD - 1] === 'VOID') {
      throw new Error(`ALREADY_VOID: Payment "${paymentId}" is already VOID.`);
    }

    const sc = pmtRow[COL.PAYMENTS.STUDENT_CODE - 1];
    const origAmount = Number(pmtRow[COL.PAYMENTS.AMOUNT - 1]);

    // 2. Mark payment row VOID in sheet, KEEPING original amount intact!
    pmtSheet.getRange(pmtRowNum, COL.PAYMENTS.PAYMENT_ID).setValue(`VOID_${paymentId}`);
    pmtSheet.getRange(pmtRowNum, COL.PAYMENTS.METHOD).setValue('VOID');
    pmtSheet.getRange(pmtRowNum, COL.PAYMENTS.UNALLOCATED_AMOUNT).setValue(0);
    pmtSheet.getRange(pmtRowNum, COL.PAYMENTS.NOTES).setValue(`VOID: ${reason} (by ${approvedBy} at ${fmtDate_(new Date())})`);
    // Note: pmtSheet.getRange(pmtRowNum, COL.PAYMENTS.AMOUNT) is deliberately PRESERVED.

    // 3. Mark allocations VOID in Allocations sheet
    const alcSheet = getSheet_(SH.ALLOCATIONS);
    const alcValues = alcSheet.getDataRange().getValues();
    let freedCount = 0;

    for (let i = 1; i < alcValues.length; i++) {
      if (alcValues[i][COL.ALLOCATIONS.PAYMENT_ID - 1] === paymentId) {
        const alcRowNum = i + 1;
        const origAlocId = alcValues[i][COL.ALLOCATIONS.ALLOCATION_ID - 1];
        alcSheet.getRange(alcRowNum, COL.ALLOCATIONS.ALLOCATION_ID).setValue(`VOID_${origAlocId}`);
        alcSheet.getRange(alcRowNum, COL.ALLOCATIONS.PAYMENT_ID).setValue('VOID');
        alcSheet.getRange(alcRowNum, COL.ALLOCATIONS.AMOUNT).setValue(0);
        freedCount++;
      }
    }

    // 4. Update DROPPED student Dues_State -> OPEN if dues now exist
    const studentRow = getStudentRow_(sc);
    if (studentRow && studentRow[COL.STUDENTS.STATUS - 1] === STUDENT_STATUS.DROPPED) {
      const remainingDues = getOutstanding_(sc);
      if (remainingDues > 0 && studentRow[COL.STUDENTS.DUES_STATE - 1] === DUES_STATE.CLEARED) {
        const shRow = getStudentSheetRow_(sc);
        updateCell_(SH.STUDENTS, shRow, COL.STUDENTS.DUES_STATE, DUES_STATE.OPEN);
        writeAudit_('DUES_REOPENED', sc, DUES_STATE.CLEARED, DUES_STATE.OPEN, 'Payment cancelled', approvedBy);
      }
    }

    // 5. Audit log
    writeAudit_('CANCEL_PAYMENT', paymentId,
      JSON.stringify({ amount: origAmount, student: sc }),
      'VOID', reason, approvedBy);

    // 6. Verify accounting identity
    const ai = verifyAccountingIdentity(sc);
    if (!ai.passed) {
      throw new Error(`ACCOUNTING_IDENTITY_VIOLATION after cancelling ${paymentId}: ${ai.failures.join('; ')}`);
    }

    return {
      payment_id        : paymentId,
      status            : 'VOID',
      original_amount   : origAmount,
      student_code      : sc,
      freed_allocations : freedCount
    };

  } finally {
    lockRelease_(lock);
  }
}

/**
 * previewMovePayment(paymentId, targetStudentCode)
 *
 * Previews moving a payment mistakenly recorded for student A to student B.
 */
function previewMovePayment(paymentId, targetStudentCode) {
  assertOwner_('previewMovePayment');
  const sourcePreview = previewCancelPayment(paymentId);

  const targetRow = getStudentRow_(targetStudentCode);
  if (!targetRow) throw new Error(`Target student "${targetStudentCode}" not found.`);
  const targetStudent = rowToStudent_(targetRow);

  const targetProposal = proposePayment({
    student_code : targetStudentCode,
    amount       : sourcePreview.amount,
    date         : sourcePreview.date,
    method       : sourcePreview.method,
    reference    : sourcePreview.reference ? `${sourcePreview.reference} (Moved from ${paymentId})` : `Moved from ${paymentId}`
  });

  return {
    source_preview : sourcePreview,
    target_student : { student_code: targetStudentCode, full_name: targetStudent.full_name },
    target_proposal: targetProposal
  };
}

/**
 * movePayment(paymentId, targetStudentCode, reason, approvedBy)
 *
 * Reverses payment on source student and re-records it on target student in one guided flow.
 */
function movePayment(paymentId, targetStudentCode, reason, approvedBy) {
  assertOwner_('movePayment');
  if (!reason || String(reason).trim() === '') throw new Error('Reason is required to move payment.');

  const pmtRows = getAllRows_(SH.PAYMENTS);
  const pmt = pmtRows.find(r => r[COL.PAYMENTS.PAYMENT_ID - 1] === paymentId);
  if (!pmt) throw new Error(`Payment "${paymentId}" not found.`);
  const sourceSc = pmt[COL.PAYMENTS.STUDENT_CODE - 1];
  const amount = Number(pmt[COL.PAYMENTS.AMOUNT - 1]);
  const date = fmtDate_(pmt[COL.PAYMENTS.DATE - 1]);
  const method = pmt[COL.PAYMENTS.METHOD - 1];
  const ref = pmt[COL.PAYMENTS.REFERENCE - 1] || '';

  // 1. Cancel on source student
  const cancelResult = cancelPayment(paymentId, `Moved to ${targetStudentCode}: ${reason}`, approvedBy);

  // 2. Propose & Commit on target student
  const moveRef = ref ? `${ref} (Moved from ${paymentId})` : `Moved from ${paymentId}`;
  const proposal = proposePayment({
    student_code : targetStudentCode,
    amount       : amount,
    date         : date,
    method       : method,
    reference    : moveRef
  });

  const commitResult = commit(proposal.token, approvedBy);

  writeAudit_('MOVE_PAYMENT', paymentId,
    JSON.stringify({ from: sourceSc, to: targetStudentCode, amount: amount }),
    commitResult.payment_id, reason, approvedBy);

  return {
    cancelled_payment_id : paymentId,
    new_payment          : commitResult,
    source_student       : sourceSc,
    target_student       : targetStudentCode
  };
}
