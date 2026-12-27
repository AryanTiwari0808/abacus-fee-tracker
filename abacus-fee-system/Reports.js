// ============================================================
// Reports.gs — Read-only queries. No writes.
// ============================================================

/** { student code: full name } */
function studentNames_() {
  return Object.fromEntries(getAllRows_(SH.STUDENTS).map(r => [r[COL.STUDENTS.STUDENT_CODE - 1], r[COL.STUDENTS.FULL_NAME - 1]]));
}

/** A Students row as an object, with what the student still owes. */
function withOutstanding_(r) {
  const s = rowToStudent_(r);
  s.outstanding = getOutstanding_(s.student_code);
  return s;
}

/**
 * _chargeStatus(amount, allocated)
 * Derive charge status. Status is never stored; always computed.
 */
function chargeStatus_(amount, allocated) {
  if (allocated === 0)        return 'UNPAID';
  if (allocated < amount)     return 'PARTIAL';
  if (allocated === amount)   return 'PAID';
  return 'OVERPAID';  // defensive; should not occur
}

/**
 * _verifyAccountingIdentity(studentCode?)
 *
 * For each student (or one student if specified):
 *   Charged − Allocated − Lost = Outstanding (must be ≥ 0)
 *
 * Also checks that no charge is over-allocated.
 *
 * @param {string} [studentCode]
 * @return {{ passed: boolean, failures: string[] }}
 */
function verifyAccountingIdentity(studentCode) {
  assertOwner_('verifyAccountingIdentity');
  const students = studentCode
    ? [rowToStudent_(getStudentRow_(studentCode))]
    : getAllRows_(SH.STUDENTS).map(rowToStudent_);

  const failures = [];

  students.forEach(s => {
    const sc = s.student_code;
    const charges = getChargesForStudent_(sc);
    const charged    = charges.reduce((sum, c) => sum + c.amount,    0);
    const allocated  = charges.reduce((sum, c) => sum + c.allocated, 0);
    const lost = getAllRows_(SH.ADJUSTMENTS)
      .filter(r => r[COL.ADJUSTMENTS.STUDENT_CODE-1] === sc &&
                   r[COL.ADJUSTMENTS.TYPE-1] === ADJUSTMENT_TYPE.LOST &&
                   !String(r[COL.ADJUSTMENTS.ADJUSTMENT_ID - 1]).startsWith('VOID'))
      .reduce((sum, r) => sum + Number(r[COL.ADJUSTMENTS.AMOUNT-1]), 0);
    const cancelled = getAllRows_(SH.ADJUSTMENTS)
      .filter(r => r[COL.ADJUSTMENTS.STUDENT_CODE-1] === sc &&
                   r[COL.ADJUSTMENTS.TYPE-1] === ADJUSTMENT_TYPE.CANCELLED &&
                   !String(r[COL.ADJUSTMENTS.ADJUSTMENT_ID - 1]).startsWith('VOID'))
      .reduce((sum, r) => sum + Number(r[COL.ADJUSTMENTS.AMOUNT-1]), 0);

    const outstanding = charged - allocated - lost - cancelled;
    if (outstanding < 0) {
      failures.push(`${sc} (${s.full_name}): outstanding=${outstanding} (charged=${charged}, allocated=${allocated}, lost=${lost}, cancelled=${cancelled})`);
    }
    // Over-allocation check
    charges.forEach(c => {
      if (c.allocated > c.amount) {
        failures.push(`${sc}: charge ${c.charge_id} over-allocated (${c.allocated} > ${c.amount})`);
      }
    });
  });

  return { passed: failures.length === 0, failures };
}

/**
 * getPending(periodStr?)
 *
 * Returns pending charges (UNPAID or PARTIAL) for all students.
 * If periodStr supplied, filtered to that month only.
 * Includes pending_since (due_date of the oldest unpaid charge for the student).
 *
 * @param {string} [periodStr] - 'YYYY-MM'
 * @return {Object[]}
 */
function getPending(periodStr) {
  assertOwner_('getPending');
  if (periodStr) assertValidPeriod_(periodStr);

  const studentNames = studentNames_();

  const allCharges = getAllRows_(SH.CHARGES);
  const result = [];

  allCharges.forEach(r => {
    const chargeId = r[COL.CHARGES.CHARGE_ID   - 1];
    const sc       = r[COL.CHARGES.STUDENT_CODE - 1];
    const type     = r[COL.CHARGES.TYPE         - 1];
    const period   = String(r[COL.CHARGES.PERIOD - 1]);
    const amount   = Number(r[COL.CHARGES.AMOUNT  - 1]);
    const dueDate  = fmtDate_(r[COL.CHARGES.DUE_DATE - 1]);

    if (periodStr && period !== periodStr) return;

    const allocated = getAllocatedForCharge_(chargeId);
    const cancelled = getCancelledForCharge_(chargeId);
    const remaining = amount - allocated - cancelled;
    if (remaining <= 0) return;

    const status = chargeStatus_(amount, allocated);
    result.push({
      student_code : sc,
      student_name : studentNames[sc] || sc,
      charge_id    : chargeId,
      type,
      period,
      amount,
      allocated,
      cancelled,
      outstanding  : remaining,
      status,
      due_date     : dueDate
    });
  });

  return result;
}

/**
 * getContinuingStudents()
 * Returns all ACTIVE and ON_HOLD students with their outstanding balance.
 */
function getContinuingStudents() {
  assertOwner_('getContinuingStudents');
  return getAllRows_(SH.STUDENTS)
    .filter(r => [STUDENT_STATUS.ACTIVE, STUDENT_STATUS.ON_HOLD]
      .includes(r[COL.STUDENTS.STATUS - 1]))
    .map(withOutstanding_);
}

/**
 * getDroppedWithDues()
 * Returns DROPPED students whose Dues_State is OPEN (still chasing).
 */
function getDroppedWithDues() {
  assertOwner_('getDroppedWithDues');
  return getAllRows_(SH.STUDENTS)
    .filter(r =>
      r[COL.STUDENTS.STATUS    - 1] === STUDENT_STATUS.DROPPED &&
      r[COL.STUDENTS.DUES_STATE- 1] === DUES_STATE.OPEN
    )
    .map(withOutstanding_);
}

/**
 * getLossReport()
 * Returns all LOST adjustments with student names.
 */
function getLossReport() {
  assertOwner_('getLossReport');
  const studentNames = studentNames_();

  return getAllRows_(SH.ADJUSTMENTS)
    .filter(r => r[COL.ADJUSTMENTS.TYPE - 1] === 'LOST')
    .map(r => ({
      adjustment_id : r[COL.ADJUSTMENTS.ADJUSTMENT_ID - 1],
      student_code  : r[COL.ADJUSTMENTS.STUDENT_CODE  - 1],
      student_name  : studentNames[r[COL.ADJUSTMENTS.STUDENT_CODE - 1]] || '',
      amount        : Number(r[COL.ADJUSTMENTS.AMOUNT  - 1]),
      reason        : r[COL.ADJUSTMENTS.REASON         - 1],
      approved_by   : r[COL.ADJUSTMENTS.APPROVED_BY   - 1],
      date          : fmtDate_(r[COL.ADJUSTMENTS.DATE  - 1])
    }));
}

/**
 * getCollections(periodStr?)
 * Returns all payments (optionally filtered by YYYY-MM of payment date).
 */
function getCollections(periodStr) {
  assertOwner_('getCollections');
  if (periodStr) assertValidPeriod_(periodStr);

  const studentNames = studentNames_();

  return getAllRows_(SH.PAYMENTS)
    .filter(r => {
      const pmtId = String(r[COL.PAYMENTS.PAYMENT_ID - 1]);
      const method = String(r[COL.PAYMENTS.METHOD - 1]);
      if (pmtId.startsWith('VOID') || method === 'VOID') return false;
      if (!periodStr) return true;
      const payDate = fmtDate_(r[COL.PAYMENTS.DATE - 1]);
      return payDate.startsWith(periodStr);
    })
    .map(r => ({
      payment_id         : r[COL.PAYMENTS.PAYMENT_ID         - 1],
      student_code       : r[COL.PAYMENTS.STUDENT_CODE       - 1],
      student_name       : studentNames[r[COL.PAYMENTS.STUDENT_CODE - 1]] || '',
      date               : fmtDate_(r[COL.PAYMENTS.DATE       - 1]),
      amount             : Number(r[COL.PAYMENTS.AMOUNT       - 1]),
      method             : r[COL.PAYMENTS.METHOD              - 1],
      reference          : r[COL.PAYMENTS.REFERENCE           - 1],
      unallocated_amount : Number(r[COL.PAYMENTS.UNALLOCATED_AMOUNT - 1]),
      recorded_by        : r[COL.PAYMENTS.RECORDED_BY         - 1]
    }));
}

/**
 * getStudentMonthGrid(periods?)
 *
 * Returns a matrix of continuing students x months.
 * For each student and period, returns the TUITION charge status:
 *   - PAID: fully settled
 *   - PARTIAL: partially paid (includes remaining balance)
 *   - PENDING: unpaid charge
 *   - NONE: no charge for this month
 *
 * @param {string[]} [periods] - Array of 'YYYY-MM' strings. Defaults to 6-month window around current month.
 * @return {{ periods: string[], rows: Object[] }}
 */
function getStudentMonthGrid(periods) {
  assertOwner_('getStudentMonthGrid');
  let targetPeriods = periods;
  if (!targetPeriods || targetPeriods.length === 0) {
    const dt = new Date();
    targetPeriods = [];
    for (let offset = -3; offset <= 2; offset++) {
      targetPeriods.push(fmtPeriod_(addMonths_(dt, offset)));
    }
  }

  const continuing = getContinuingStudents();
  const allCharges = getAllRows_(SH.CHARGES);

  const rows = continuing.map(s => {
    const sc = s.student_code;
    const studentCharges = allCharges.filter(r =>
      r[COL.CHARGES.STUDENT_CODE - 1] === sc &&
      r[COL.CHARGES.TYPE         - 1] === CHARGE_TYPE.TUITION
    );

    const monthStatuses = {};
    targetPeriods.forEach(p => {
      const chg = studentCharges.find(r => String(r[COL.CHARGES.PERIOD - 1]) === p);
      if (!chg) {
        monthStatuses[p] = { status: 'NONE', amount: 0, allocated: 0, outstanding: 0 };
      } else {
        const chgId = chg[COL.CHARGES.CHARGE_ID - 1];
        const amt = Number(chg[COL.CHARGES.AMOUNT - 1]);
        const alloc = getAllocatedForCharge_(chgId);
        const canc = getCancelledForCharge_(chgId);
        const rem = amt - alloc - canc;
        monthStatuses[p] = {
          status: rem === 0 ? 'PAID' : chargeStatus_(amt, alloc),   // a discounted fee can be settled with less money
          amount: amt,
          allocated: alloc,
          cancelled: canc,
          outstanding: rem
        };
      }
    });

    return {
      student_code  : sc,
      full_name     : s.full_name,
      current_level : s.current_level,
      status        : s.status,
      months        : monthStatuses
    };
  });

  return { periods: targetPeriods, rows };
}

/**
 * getDashboardData(selectedMonth?)
 *
 * Aggregates all dashboard data for the Web App in a single payload:
 *   - Summary stats (continuing, active, on-hold, total dues, month's collections)
 *   - Continuing students list
 *   - Pending charges report
 *   - Student x Month grid
 *   - Dropped with dues list
 *   - Loss report
 *   - Collections for selectedMonth
 *
 * @param {string} [selectedMonth] - 'YYYY-MM'. Defaults to current month.
 * @return {Object}
 */
function getDashboardData(selectedMonth) {
  assertOwner_('getDashboardData');
  const m = selectedMonth || fmtPeriod_(new Date());
  assertValidPeriod_(m);

  const continuing = getContinuingStudents();
  const pending = getPending();
  const grid = getStudentMonthGrid();
  const dropped = getDroppedWithDues();
  const losses = getLossReport();
  const monthFees = buildReportData_(m);
  const collections = getCollections(m);
  const events = getEventList();
  const paymentHistory = getPaymentHistory(m);

  const totalOutstanding = continuing.reduce((sum, s) => sum + s.outstanding, 0);
  const totalCollections = collections.reduce((sum, p) => sum + p.amount, 0);
  const totalDroppedDues = dropped.reduce((sum, s) => sum + s.outstanding, 0);

  return {
    period: m,
    summary: {
      continuing_count   : continuing.length,
      active_count       : continuing.filter(s => s.status === STUDENT_STATUS.ACTIVE).length,
      on_hold_count      : continuing.filter(s => s.status === STUDENT_STATUS.ON_HOLD).length,
      total_outstanding  : totalOutstanding,
      month_collections  : totalCollections,
      dropped_dues_count : dropped.length,
      dropped_dues_total : totalDroppedDues,
      losses_count       : losses.length,
      losses_total       : losses.reduce((sum, l) => sum + l.amount, 0)
    },
    continuing,
    pending,
    grid,
    dropped,
    losses,
    discounts: getDiscounts(),
    month_fees: { full: monthFees.billed + monthFees.discountM, discount: monthFees.discountM, paid: monthFees.paid, pending: monthFees.pendingM },
    collections,
    events,
    payment_history: paymentHistory
  };
}

/**
 * getPaymentHistory(filterPeriod, filterStudent)
 *
 * Returns all recorded payments, newest first.
 * VOID payments are included and marked clearly with is_void=true and their original amount preserved.
 *
 * @param {string} [filterPeriod]  - 'YYYY-MM'
 * @param {string} [filterStudent] - Partial name or student code
 * @return {Object[]}
 */
function getPaymentHistory(filterPeriod, filterStudent) {
  assertOwner_('getPaymentHistory');
  if (filterPeriod) assertValidPeriod_(filterPeriod);

  const studentMap = studentNames_();

  const charges = getAllRows_(SH.CHARGES);
  const chargeMap = {};
  charges.forEach(r => {
    chargeMap[r[COL.CHARGES.CHARGE_ID - 1]] = {
      charge_id : r[COL.CHARGES.CHARGE_ID - 1],
      type      : r[COL.CHARGES.TYPE - 1],
      period    : String(r[COL.CHARGES.PERIOD - 1]),
      amount    : Number(r[COL.CHARGES.AMOUNT - 1]),
      due_date  : fmtDate_(r[COL.CHARGES.DUE_DATE - 1])
    };
  });

  const allAllocations = getAllRows_(SH.ALLOCATIONS);
  const allocsByPayment = {};
  allAllocations.forEach(r => {
    const rawPmtId = String(r[COL.ALLOCATIONS.PAYMENT_ID - 1]);
    const pmtId = rawPmtId.startsWith('VOID_') ? rawPmtId.substring(5) : rawPmtId;
    if (!allocsByPayment[pmtId]) allocsByPayment[pmtId] = [];
    allocsByPayment[pmtId].push({
      allocation_id : r[COL.ALLOCATIONS.ALLOCATION_ID - 1],
      charge_id     : r[COL.ALLOCATIONS.CHARGE_ID - 1],
      amount        : Number(r[COL.ALLOCATIONS.AMOUNT - 1]),
      is_void       : String(r[COL.ALLOCATIONS.ALLOCATION_ID - 1]).startsWith('VOID') || rawPmtId === 'VOID'
    });
  });

  const payments = getAllRows_(SH.PAYMENTS);
  const result = [];

  for (let i = payments.length - 1; i >= 0; i--) {
    const r = payments[i];
    const rawPmtId = String(r[COL.PAYMENTS.PAYMENT_ID - 1]);
    const isVoid = rawPmtId.startsWith('VOID') || String(r[COL.PAYMENTS.METHOD - 1]) === 'VOID';
    const cleanPmtId = rawPmtId.startsWith('VOID_') ? rawPmtId.substring(5) : rawPmtId;
    const sc = r[COL.PAYMENTS.STUDENT_CODE - 1];
    const sName = studentMap[sc] || sc;
    const dateStr = fmtDate_(r[COL.PAYMENTS.DATE - 1]);
    const amount = Number(r[COL.PAYMENTS.AMOUNT - 1]);
    const method = String(r[COL.PAYMENTS.METHOD - 1]);
    const ref = String(r[COL.PAYMENTS.REFERENCE - 1] || '');
    const recordedBy = String(r[COL.PAYMENTS.RECORDED_BY - 1] || '');
    const notes = String(r[COL.PAYMENTS.NOTES - 1] || '');
    const unallocated = Number(r[COL.PAYMENTS.UNALLOCATED_AMOUNT - 1]) || 0;

    // Filter by period
    if (filterPeriod && !dateStr.startsWith(filterPeriod)) continue;

    // Filter by student
    if (filterStudent && filterStudent.trim() !== '') {
      const q = filterStudent.trim().toLowerCase();
      if (!sc.toLowerCase().includes(q) && !sName.toLowerCase().includes(q)) {
        continue;
      }
    }

    // Determine items paid
    const pmtAllocs = allocsByPayment[cleanPmtId] || [];
    const itemsPaidList = pmtAllocs.map(a => {
      const chg = chargeMap[a.charge_id];
      const lbl = chg ? formatChargeLabel_(chg) : a.charge_id;
      return `${lbl} (₹${a.amount})`;
    });

    result.push({
      payment_id   : rawPmtId,
      clean_id     : cleanPmtId,
      student_code : sc,
      student_name : sName,
      date         : dateStr,
      amount       : amount,
      method       : method,
      reference    : ref,
      recorded_by  : recordedBy,
      unallocated  : unallocated,
      notes        : notes,
      is_void      : isVoid,
      items_paid   : itemsPaidList.join(', ') || (unallocated > 0 ? `Unallocated Credit (₹${unallocated})` : '—'),
      allocations  : pmtAllocs.map(a => ({
        charge_id : a.charge_id,
        label     : chargeMap[a.charge_id] ? formatChargeLabel_(chargeMap[a.charge_id]) : a.charge_id,
        amount    : a.amount,
        is_void   : a.is_void
      }))
    });
  }

  return result;
}

/**
 * getStudentLedger(studentCode)
 *
 * Returns a complete per-student chronological ledger:
 * Charges (+), Payments (-), and Adjustments (-), with running balance.
 *
 * @param {string} studentCode
 * @return {Object} ledger
 */
function getStudentLedger(studentCode) {
  assertOwner_('getStudentLedger');
  if (!studentCode) throw new Error('studentCode is required.');

  const sRow = getStudentRow_(studentCode);
  if (!sRow) throw new Error(`Student "${studentCode}" not found.`);
  const student = rowToStudent_(sRow);

  const charges = getAllRows_(SH.CHARGES).filter(r => r[COL.CHARGES.STUDENT_CODE - 1] === studentCode);
  const payments = getAllRows_(SH.PAYMENTS).filter(r => r[COL.PAYMENTS.STUDENT_CODE - 1] === studentCode);
  const adjustments = getAllRows_(SH.ADJUSTMENTS).filter(r => r[COL.ADJUSTMENTS.STUDENT_CODE - 1] === studentCode);
  const allocations = getAllRows_(SH.ALLOCATIONS);

  const entries = [];

  // 1. Charges
  charges.forEach(r => {
    const chgId = r[COL.CHARGES.CHARGE_ID - 1];
    const type = r[COL.CHARGES.TYPE - 1];
    const period = String(r[COL.CHARGES.PERIOD - 1]);
    const amount = Number(r[COL.CHARGES.AMOUNT - 1]);
    const dueDate = fmtDate_(r[COL.CHARGES.DUE_DATE - 1]);
    const label = formatChargeLabel_({ type, period });

    entries.push({
      date        : dueDate,
      type        : 'CHARGE',
      category    : type,
      reference_id: chgId,
      description : `${label} due`,
      debit       : amount,
      credit      : 0,
      is_void     : false
    });
  });

  // 2. Payments
  payments.forEach(r => {
    const pmtId = String(r[COL.PAYMENTS.PAYMENT_ID - 1]);
    const date = fmtDate_(r[COL.PAYMENTS.DATE - 1]);
    const amount = Number(r[COL.PAYMENTS.AMOUNT - 1]);
    const method = String(r[COL.PAYMENTS.METHOD - 1]);
    const ref = String(r[COL.PAYMENTS.REFERENCE - 1] || '');
    const isVoid = pmtId.startsWith('VOID') || method === 'VOID';

    const pmtAllocs = allocations.filter(a =>
      a[COL.ALLOCATIONS.PAYMENT_ID - 1] === pmtId &&
      !String(a[COL.ALLOCATIONS.ALLOCATION_ID - 1]).startsWith('VOID')
    );
    const allocatedAmt = pmtAllocs.reduce((sum, a) => sum + Number(a[COL.ALLOCATIONS.AMOUNT - 1]), 0);

    entries.push({
      date        : date,
      type        : 'PAYMENT',
      category    : method,
      reference_id: pmtId,
      description : isVoid
        ? `Payment (VOID: ${r[COL.PAYMENTS.NOTES - 1] || 'Cancelled'})`
        : `Payment via ${method}${ref ? ' (' + ref + ')' : ''}`,
      debit       : 0,
      credit      : isVoid ? 0 : allocatedAmt,
      actual_amount: amount,
      is_void     : isVoid
    });
  });

  // 3. Adjustments
  adjustments.forEach(r => {
    const adjId = String(r[COL.ADJUSTMENTS.ADJUSTMENT_ID - 1]);
    const date = fmtDate_(r[COL.ADJUSTMENTS.DATE - 1]);
    const type = String(r[COL.ADJUSTMENTS.TYPE - 1]);
    const amount = Number(r[COL.ADJUSTMENTS.AMOUNT - 1]);
    const reason = String(r[COL.ADJUSTMENTS.REASON - 1]);
    const isVoid = adjId.startsWith('VOID') || type === 'VOID';

    entries.push({
      date        : date,
      type        : 'ADJUSTMENT',
      category    : type,
      reference_id: adjId,
      description : isVoid
        ? `Adjustment (VOID: ${reason.replace(/^VOID: /, '')})`
        : isDiscountRow_(r) ? reason : `Adjustment: ${type} (${reason})`,
      debit       : 0,
      credit      : isVoid ? 0 : amount,
      is_void     : isVoid
    });
  });

  // Sort entries chronologically: Date ascending, CHARGE before PAYMENT/ADJUSTMENT on same date
  entries.sort((a, b) => {
    if (a.date < b.date) return -1;
    if (a.date > b.date) return 1;
    const priority = { CHARGE: 1, ADJUSTMENT: 2, PAYMENT: 3 };
    return (priority[a.type] || 9) - (priority[b.type] || 9);
  });

  // Calculate running balance
  let runningBalance = 0;
  entries.forEach(e => {
    runningBalance += e.debit - e.credit;
    e.running_balance = runningBalance;
  });

  const totalCharged = charges.reduce((sum, r) => sum + Number(r[COL.CHARGES.AMOUNT - 1]), 0);
  const totalAllocated = charges.reduce((sum, r) => sum + getAllocatedForCharge_(r[COL.CHARGES.CHARGE_ID - 1]), 0);
  const totalLost = adjustments
    .filter(r => r[COL.ADJUSTMENTS.TYPE - 1] === ADJUSTMENT_TYPE.LOST && !String(r[COL.ADJUSTMENTS.ADJUSTMENT_ID - 1]).startsWith('VOID'))
    .reduce((sum, r) => sum + Number(r[COL.ADJUSTMENTS.AMOUNT - 1]), 0);
  const totalCancelled = adjustments
    .filter(r => r[COL.ADJUSTMENTS.TYPE - 1] === ADJUSTMENT_TYPE.CANCELLED && !String(r[COL.ADJUSTMENTS.ADJUSTMENT_ID - 1]).startsWith('VOID'))
    .reduce((sum, r) => sum + Number(r[COL.ADJUSTMENTS.AMOUNT - 1]), 0);
  const outstanding = getOutstanding_(studentCode);

  return {
    student: {
      student_code  : student.student_code,
      full_name     : student.full_name,
      current_level : student.current_level,
      status        : student.status,
      dues_state    : student.dues_state
    },
    summary: {
      total_charged   : totalCharged,
      total_allocated : totalAllocated,
      total_lost      : totalLost,
      total_cancelled : totalCancelled,
      outstanding     : outstanding
    },
    // Flat aliases: the dashboard screen reads these names directly.
    student_code    : student.student_code,
    full_name       : student.full_name,
    total_charged   : totalCharged,
    total_paid      : totalAllocated,
    total_lost      : totalLost,
    total_cancelled : totalCancelled,
    current_balance : outstanding,
    entries         : entries.map(e => Object.assign({ ref_id: e.reference_id }, e))
  };
}
