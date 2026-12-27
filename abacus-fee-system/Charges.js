// ============================================================
// Charges.gs — Charge creation helpers, monthly generation,
//              pending-balance import, and charge data access.
// ============================================================

// ── Internal helpers ────────────────────────────────────────

/**
 * Return the sum of all Allocations for a given Charge_ID.
 * (Pure read — no lock needed.)
 */
function getAllocatedForCharge_(chargeId) {
  const rows = getAllRows_(SH.ALLOCATIONS);
  return rows
    .filter(r => r[COL.ALLOCATIONS.CHARGE_ID - 1] === chargeId &&
                 !String(r[COL.ALLOCATIONS.ALLOCATION_ID - 1]).startsWith('VOID') &&
                 !String(r[COL.ALLOCATIONS.PAYMENT_ID - 1]).startsWith('VOID'))
    .reduce((sum, r) => sum + Number(r[COL.ALLOCATIONS.AMOUNT - 1]), 0);
}

/**
 * Return the sum of all CANCELLED adjustments for a given Charge_ID.
 */
function getCancelledForCharge_(chargeId) {
  const rows = getAllRows_(SH.ADJUSTMENTS);
  return rows
    .filter(r => r[COL.ADJUSTMENTS.CHARGE_ID - 1] === chargeId &&
                 !String(r[COL.ADJUSTMENTS.ADJUSTMENT_ID - 1]).startsWith('VOID') &&
                 r[COL.ADJUSTMENTS.TYPE      - 1] === ADJUSTMENT_TYPE.CANCELLED)
    .reduce((sum, r) => sum + Number(r[COL.ADJUSTMENTS.AMOUNT - 1]), 0);
}

/**
 * Return all Charges rows for a student as objects, with 'allocated' and 'cancelled' computed.
 */
function getChargesForStudent_(studentCode) {
  return getAllRows_(SH.CHARGES)
    .filter(r => r[COL.CHARGES.STUDENT_CODE - 1] === studentCode)
    .map(r => {
      const C = COL.CHARGES;
      const chargeId = r[C.CHARGE_ID - 1];
      const amount   = Number(r[C.AMOUNT  - 1]);
      const allocated = getAllocatedForCharge_(chargeId);
      const cancelled = getCancelledForCharge_(chargeId);
      return {
        charge_id : chargeId,
        student_code: r[C.STUDENT_CODE - 1],
        type      : r[C.TYPE     - 1],
        period    : String(r[C.PERIOD   - 1]),
        amount,
        due_date  : fmtDate_(r[C.DUE_DATE - 1]),
        source    : r[C.SOURCE   - 1],
        allocated,
        cancelled,
        outstanding: amount - allocated - cancelled
      };
    });
}

/**
 * getOutstanding_(studentCode)
 * Σ Charges - Σ Allocations - Σ LOST Adjustments - Σ CANCELLED Adjustments.
 * Called by Students.gs (markDropped) and Reports.gs.
 */
function getOutstanding_(studentCode) {
  const owed = getChargesForStudent_(studentCode)
    .reduce((s, c) => s + c.amount - c.allocated, 0);
  const adjusted = getAllRows_(SH.ADJUSTMENTS)
    .filter(r => r[COL.ADJUSTMENTS.STUDENT_CODE - 1] === studentCode &&
                 [ADJUSTMENT_TYPE.LOST, ADJUSTMENT_TYPE.CANCELLED].includes(r[COL.ADJUSTMENTS.TYPE - 1]) &&
                 !String(r[COL.ADJUSTMENTS.ADJUSTMENT_ID - 1]).startsWith('VOID'))
    .reduce((s, r) => s + Number(r[COL.ADJUSTMENTS.AMOUNT - 1]), 0);
  return owed - adjusted;
}

/**
 * Check whether a TUITION or OPENING charge already exists for a
 * given student + period (idempotency guard for generateMonthlyCharges).
 */
function tuitionChargeExists_(studentCode, periodStr) {
  return getAllRows_(SH.CHARGES).some(r =>
    r[COL.CHARGES.STUDENT_CODE - 1] === studentCode &&
    ['TUITION','OPENING'].includes(r[COL.CHARGES.TYPE - 1]) &&
    String(r[COL.CHARGES.PERIOD - 1]) === periodStr
  );
}

/**
 * Use money a student paid early (extra credit) to pay this month's tuition.
 * Only TUITION of this period is paid; event fees, books and old balances are never touched.
 * The credit is worked out as payment amount minus what it already paid for, so running this
 * again (even after Google stopped it half-way) can never use the same money twice.
 * Call only while holding the script lock.
 * @return {number} - rupees of credit used
 */
function useCreditForTuition_(period) {
  const P = COL.PAYMENTS, A = COL.ALLOCATIONS;
  // 1) read everything once and decide (nothing is written here)
  const plan = withReadCache_(() => {
    const used = {};
    getAllRows_(SH.ALLOCATIONS).forEach(r => {
      if (String(r[A.ALLOCATION_ID - 1]).startsWith('VOID')) return;
      used[r[A.PAYMENT_ID - 1]] = (used[r[A.PAYMENT_ID - 1]] || 0) + Number(r[A.AMOUNT - 1]);
    });
    const owing = {}, todo = [];
    getAllRows_(SH.PAYMENTS).forEach((r, i) => {
      const id = String(r[P.PAYMENT_ID - 1]), sc = r[P.STUDENT_CODE - 1];
      if (id.startsWith('VOID') || r[P.METHOD - 1] === 'VOID') return;
      const left = Number(r[P.AMOUNT - 1]) - (used[id] || 0);
      if (!(left > 0)) return;
      if (!(sc in owing)) {
        const st = getStudentRow_(sc);
        const c = st && st[COL.STUDENTS.STATUS - 1] !== STUDENT_STATUS.DROPPED &&
          getChargesForStudent_(sc).find(x => x.type === CHARGE_TYPE.TUITION && x.period === period);
        owing[sc] = c ? { charge_id: c.charge_id, amount: c.outstanding } : { amount: 0 };
      }
      const apply = Math.min(owing[sc].amount, left);
      if (apply <= 0) return;
      owing[sc].amount -= apply;
      todo.push({ id, sc, row: i + 2, charge_id: owing[sc].charge_id, apply, left });
    });
    return todo;
  });

  // 2) write. The payment row goes first: if Google stops in between, the next run repeats both steps.
  plan.forEach(t => {
    updateCell_(SH.PAYMENTS, t.row, P.UNALLOCATED_AMOUNT, t.left - t.apply);
    appendRow_(SH.ALLOCATIONS, [nextId_(SH.ALLOCATIONS, 'ALC'), t.id, t.charge_id, t.apply]);
    writeAudit_('USE_CREDIT', t.id, t.left, t.left - t.apply, `Rs ${t.apply} paid tuition ${period} for ${t.sc}`, 'SYSTEM');
  });
  return plan.reduce((s, t) => s + t.apply, 0);
}

// ── Public API ───────────────────────────────────────────────

/**
 * generateMonthlyCharges(periodStr?)
 *
 * Creates one TUITION charge (the student's Monthly_Fee, or Rs 1,000) per ACTIVE/ON_HOLD student
 * for the given month, skipping:
 *  - Students whose joining month equals the period (no charge in joining month).
 *  - Students who already have any TUITION or OPENING charge for the period.
 *  - DROPPED students.
 *
 * Idempotent: safe to call multiple times for the same period.
 * Designed to run on the 1st of each month via a time trigger.
 *
 * @param {string} [periodStr] - 'YYYY-MM'; defaults to current month.
 * Money a student paid early is then used for the month's fee (useCreditForTuition_).
 *
 * @return {Object} - { period, created, skipped_joining, skipped_existing, credit_used }
 */
function generateMonthlyCharges(periodStr) {
  if (trustTimerRun_(periodStr)) periodStr = undefined; // a timer passes its event here, not a month
  assertOwner_('generateMonthlyCharges');
  const period = periodStr || fmtPeriod_(new Date());
  assertValidPeriod_(period);
  const { year, month } = parsePeriod_(period);
  const dueDate = tuitionDueDate_(period);

  const students = getAllRows_(SH.STUDENTS).filter(r =>
    [STUDENT_STATUS.ACTIVE, STUDENT_STATUS.ON_HOLD]
      .includes(r[COL.STUDENTS.STATUS - 1])
  );

  let created = 0, skippedJoining = 0, skippedExisting = 0, creditUsed = 0;
  const badFee = [];

  const lock = LockService.getScriptLock();
  try {
    lockWait_(lock, 15000);

    students.forEach(r => {
      const sc = r[COL.STUDENTS.STUDENT_CODE - 1];
      const admDate = new Date(r[COL.STUDENTS.ADMISSION_DATE - 1]);
      const admYear  = admDate.getFullYear();
      const admMonth = admDate.getMonth() + 1;

      // Skip joining month
      if (admYear === year && admMonth === month) {
        skippedJoining++;
        return;
      }

      // Idempotency: skip if charge already exists
      if (tuitionChargeExists_(sc, period)) {
        skippedExisting++;
        return;
      }

      const fee = monthlyFeeOrNull_(r);
      if (!fee) { badFee.push(r[COL.STUDENTS.FULL_NAME - 1]); return; }   // charge everyone else first

      const chargeId = nextId_(SH.CHARGES, 'CHG');
      appendRow_(SH.CHARGES, [
        chargeId, sc, CHARGE_TYPE.TUITION, period,
        fee, dueDate, SOURCE.MONTHLY_GEN
      ]);
      created++;
    });

    writeAudit_('GENERATE_CHARGES', period, null,
      { created, skipped_joining: skippedJoining, skipped_existing: skippedExisting },
      '', 'SYSTEM');

    creditUsed = useCreditForTuition_(period);

  } finally {
    lockRelease_(lock);
  }

  if (badFee.length) {
    throw new Error(`${created} fees for ${period} were added, but NOT for: ${badFee.join(', ')}. Their Monthly_Fee cell must be a whole number like 800. Fix it, then this month run ${period === fmtPeriod_(new Date()) ? 'generateMonthlyCharges' : 'chargeLastMonthFees'} again; nobody is charged twice.`);
  }
  return { period, created, skipped_joining: skippedJoining, skipped_existing: skippedExisting, credit_used: creditUsed };
}

/**
 * importPendingBalances(rows)
 *
 * Load the owner's diary of existing pending amounts as OPENING charges.
 * Each row: { student_code, period, amount }.
 *
 * Idempotent: skips if an OPENING charge already exists for the same
 * student + period.
 *
 * @param {Object[]} rows - Array of { student_code, period, amount }.
 * @return {Object} - { created, skipped }
 */
function importPendingBalances(rows) {
  assertOwner_('importPendingBalances');
  if (!Array.isArray(rows) || rows.length === 0) throw new Error('rows must be a non-empty array.');

  let created = 0, skipped = 0;
  const lock = LockService.getScriptLock();
  try {
    lockWait_(lock, 15000);

    // Fast path: read the sheets once, check every line, then write all new lines in ONE call.
    const studentSet = {};
    getAllRows_(SH.STUDENTS).forEach(r => { studentSet[String(r[COL.STUDENTS.STUDENT_CODE - 1])] = true; });
    const existing = {};
    getAllRows_(SH.CHARGES).forEach(r => {
      if (r[COL.CHARGES.TYPE - 1] === CHARGE_TYPE.OPENING) existing[r[COL.CHARGES.STUDENT_CODE - 1] + '|' + String(r[COL.CHARGES.PERIOD - 1])] = true;
    });
    const sh = getSheet_(SH.CHARGES);
    let seq = sh.getLastRow();
    const out = [];
    rows.forEach((entry, i) => {
      const { student_code, period, amount } = entry;
      if (!student_code) throw new Error(`Row ${i}: student_code missing.`);
      assertValidPeriod_(period);
      assertPositiveInt_(Number(amount), `Row ${i} amount`);
      if (!studentSet[student_code]) throw new Error(`Row ${i}: student "${student_code}" not found.`);
      const key = student_code + '|' + period;
      if (existing[key]) { skipped++; return; }          // idempotent: already imported
      existing[key] = true;
      out.push([`CHG-${String(seq).padStart(4, '0')}`, student_code, CHARGE_TYPE.OPENING, period, Number(amount), tuitionDueDate_(period), SOURCE.IMPORT]);
      seq++;
    });
    if (out.length) {
      assertNoReadCache_();
      sh.getRange(sh.getLastRow() + 1, 1, out.length, out[0].length).setValues(out);
      created = out.length;
    }

    writeAudit_('IMPORT_BALANCES', 'BULK', null,
      { created, skipped }, '', currentUser_());

  } finally {
    lockRelease_(lock);
  }

  return { created, skipped };
}

/**
 * createAdvanceCharges_(studentCode, upToPeriod)
 *
 * Create future TUITION charge rows so advance payments can be allocated.
 * Skips periods that already have any TUITION or OPENING charge.
 * Cap: ADVANCE_CAP_MONTHS months ahead of today.
 * Called internally by Payments.gs before allocation.
 *
 * @param {string} studentCode
 * @param {string} upToPeriod  - Furthest 'YYYY-MM' to create.
 * @return {string[]}          - Period strings of newly created charges.
 */
function createAdvanceCharges_(studentCode, upToPeriod) {
  assertValidPeriod_(upToPeriod);

  const student = getStudentRow_(studentCode);
  if (!student) throw new Error(`Student "${studentCode}" not found.`);
  if (student[COL.STUDENTS.STATUS - 1] === STUDENT_STATUS.DROPPED) {
    throw new Error('Cannot create advance charges for a DROPPED student.');
  }

  const today   = new Date();
  const cap     = addMonths_(today, ADVANCE_CAP_MONTHS);
  const target  = new Date(upToPeriod + '-01');
  if (target > cap) {
    throw new Error(`Advance payment cap is ${ADVANCE_CAP_MONTHS} months ahead of today.`);
  }

  const admDate = new Date(student[COL.STUDENTS.ADMISSION_DATE - 1]);
  const created = [];
  let cursor    = addMonths_(today, 1);

  while (cursor <= target) {
    const p = fmtPeriod_(cursor);
    const { year, month } = parsePeriod_(p);

    // Skip joining month
    if (admDate.getFullYear() === year && admDate.getMonth() + 1 === month) {
      cursor = addMonths_(cursor, 1);
      continue;
    }

    if (!tuitionChargeExists_(studentCode, p)) {
      const chargeId = nextId_(SH.CHARGES, 'CHG');
      appendRow_(SH.CHARGES, [
        chargeId, studentCode, CHARGE_TYPE.TUITION,
        p, monthlyFee_(student), tuitionDueDate_(p), SOURCE.ADVANCE
      ]);
      created.push(p);
    }

    cursor = addMonths_(cursor, 1);
  }

  if (created.length > 0) {
    writeAudit_('ADVANCE_CHARGES', studentCode, null,
      { periods: created }, '', currentUser_());
  }

  return created;
}