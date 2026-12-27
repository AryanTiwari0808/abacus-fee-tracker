// ============================================================
// Events.gs — One-time mandatory event fees & attendance tracking.
//
// Every function is guarded by assertOwner_.
// Never delete rows; corrections use VOID.
// ============================================================

/**
 * previewCreateEvent(name, dateStr, amount)
 *
 * Previews creating an event fee across all continuing students.
 * (ACTIVE and ON_HOLD only; DROPPED excluded).
 *
 * @param {string} name
 * @param {string} dateStr - 'YYYY-MM-DD'
 * @param {number} [amount=500]
 * @return {Object} preview
 */
function previewCreateEvent(name, dateStr, amount) {
  assertOwner_('previewCreateEvent');
  if (!name || String(name).trim() === '') throw new Error('Event name is required.');
  const evtDate = dateStr || fmtDate_(new Date());
  assertValidDate_(evtDate);
  const evtAmount = amount ? Number(amount) : 500;
  assertPositiveInt_(evtAmount, 'amount');

  const continuing = getAllRows_(SH.STUDENTS).filter(r =>
    [STUDENT_STATUS.ACTIVE, STUDENT_STATUS.ON_HOLD].includes(r[COL.STUDENTS.STATUS - 1])
  );

  return {
    name,
    date             : evtDate,
    amount           : evtAmount,
    continuing_count : continuing.length,
    total_amount     : continuing.length * evtAmount,
    students         : continuing.map(r => ({
      student_code : r[COL.STUDENTS.STUDENT_CODE - 1],
      full_name    : r[COL.STUDENTS.FULL_NAME - 1],
      batch        : r[COL.STUDENTS.BATCH - 1] || '',
      status       : r[COL.STUDENTS.STATUS - 1]
    }))
  };
}

/**
 * createEvent(name, dateStr, amount, approvedBy)
 *
 * Bulk operation to create an event and generate an EVENT charge for all continuing students.
 * Also seeds Event_Attendance with NOT_MARKED for each student.
 *
 * @param {string} name
 * @param {string} dateStr - 'YYYY-MM-DD'
 * @param {number} amount
 * @param {string} approvedBy
 * @return {Object} result
 */
function createEvent(name, dateStr, amount, approvedBy) {
  assertOwner_('createEvent');
  if (!name || String(name).trim() === '') throw new Error('Event name is required.');
  const evtDate = dateStr || fmtDate_(new Date());
  assertValidDate_(evtDate);
  const evtAmount = amount ? Number(amount) : 500;
  assertPositiveInt_(evtAmount, 'amount');
  if (!approvedBy) throw new Error('approvedBy is required for createEvent.');

  const lock = LockService.getScriptLock();
  try {
    lockWait_(lock, 15000);

    // Prevent duplicate event by name
    const existing = getAllRows_(SH.EVENTS).some(r => r[COL.EVENTS.NAME - 1] === name);
    if (existing) {
      throw new Error(`DUPLICATE_EVENT: Event "${name}" already exists.`);
    }

    const eventId = nextId_(SH.EVENTS, 'EVT');
    const nowIso = new Date().toISOString();

    appendRow_(SH.EVENTS, [
      eventId, name, evtDate, evtAmount, nowIso, approvedBy
    ]);

    const continuing = getAllRows_(SH.STUDENTS).filter(r =>
      [STUDENT_STATUS.ACTIVE, STUDENT_STATUS.ON_HOLD].includes(r[COL.STUDENTS.STATUS - 1])
    );

    let createdCharges = 0;
    continuing.forEach(r => {
      const sc = r[COL.STUDENTS.STUDENT_CODE - 1];
      const chargeId = nextId_(SH.CHARGES, 'CHG');
      appendRow_(SH.CHARGES, [
        chargeId, sc, CHARGE_TYPE.EVENT, name, evtAmount, evtDate, SOURCE.EVENT
      ]);

      const attId = nextId_(SH.EVENT_ATTENDANCE, 'ATT');
      appendRow_(SH.EVENT_ATTENDANCE, [
        attId, eventId, sc, chargeId, EVENT_ATTENDANCE_STATUS.NOT_MARKED, nowIso, approvedBy
      ]);
      createdCharges++;
    });

    writeAudit_('CREATE_EVENT', eventId, null, {
      name, date: evtDate, amount: evtAmount, charges_created: createdCharges
    }, '', approvedBy);

    return {
      event_id        : eventId,
      name,
      date            : evtDate,
      amount          : evtAmount,
      charges_created : createdCharges
    };

  } finally {
    lockRelease_(lock);
  }
}

/**
 * getEventList()
 * Returns all recorded events.
 */
function getEventList() {
  assertOwner_('getEventList');
  // For parent demo rounds: how many parents still need a decision or still have advance money held.
  const heldFor = {};
  rowsOrEmpty_(SH.PROSPECT_PAYMENTS).forEach(a => {
    if (a[COL.PROSPECT_PAYMENTS.STATE - 1] === 'HELD') heldFor[a[COL.PROSPECT_PAYMENTS.PROSPECT_ID - 1]] = true;
  });
  const open = {};
  rowsOrEmpty_(SH.PROSPECTS).forEach(p => {
    const st = p[COL.PROSPECTS.STATUS - 1];
    if (st === 'REGISTERED' || st === 'INTERESTED' || st === 'FOLLOW_UP' || heldFor[p[COL.PROSPECTS.PROSPECT_ID - 1]]) {
      const ev = p[COL.PROSPECTS.EVENT_ID - 1];
      open[ev] = (open[ev] || 0) + 1;
    }
  });
  return getAllRows_(SH.EVENTS).map(r => {
    const id = r[COL.EVENTS.EVENT_ID - 1];
    return {
      event_id   : id,
      name       : r[COL.EVENTS.NAME - 1],
      date       : fmtDate_(r[COL.EVENTS.DATE - 1]),
      amount     : Number(r[COL.EVENTS.AMOUNT - 1]),
      created_at : r[COL.EVENTS.CREATED_AT - 1],
      created_by : r[COL.EVENTS.CREATED_BY - 1],
      type       : (function (t) { return t === 'DEMO' || t === 'COMPETITION' ? t : 'ANNUAL'; })(String(r[COL.EVENTS.TYPE - 1] || 'ANNUAL').toUpperCase()),
      open_count : open[id] || 0
    };
  });
}

/**
 * getEventDetails(eventId)
 *
 * Returns complete event details with per-student attendance and payment status.
 */
function getEventDetails(eventId) {
  assertOwner_('getEventDetails');
  if (!eventId) throw new Error('eventId is required.');

  const evtRows = getAllRows_(SH.EVENTS);
  const evtRow = evtRows.find(r => r[COL.EVENTS.EVENT_ID - 1] === eventId);
  if (!evtRow) throw new Error(`Event "${eventId}" not found.`);
  if (String(evtRow[COL.EVENTS.TYPE - 1] || '').toUpperCase() === 'DEMO') throw new Error('This is a parent demo round. Use getDemoEventDetails.');
  if (String(evtRow[COL.EVENTS.TYPE - 1] || '').toUpperCase() === 'COMPETITION') throw new Error('This is a competition. Manage it from Telegram (or use getCompetitionDetails).');

  const event = {
    event_id   : evtRow[COL.EVENTS.EVENT_ID - 1],
    name       : evtRow[COL.EVENTS.NAME - 1],
    date       : fmtDate_(evtRow[COL.EVENTS.DATE - 1]),
    amount     : Number(evtRow[COL.EVENTS.AMOUNT - 1]),
    created_at : evtRow[COL.EVENTS.CREATED_AT - 1],
    created_by : evtRow[COL.EVENTS.CREATED_BY - 1]
  };

  const studentMap = {};
  getAllRows_(SH.STUDENTS).forEach(r => {
    studentMap[r[COL.STUDENTS.STUDENT_CODE - 1]] = {
      student_code : r[COL.STUDENTS.STUDENT_CODE - 1],
      full_name    : r[COL.STUDENTS.FULL_NAME - 1],
      batch        : r[COL.STUDENTS.BATCH - 1] || '',
      instructor   : r[COL.STUDENTS.INSTRUCTOR - 1] || '',
      status       : r[COL.STUDENTS.STATUS - 1]
    };
  });

  const attRows = getAllRows_(SH.EVENT_ATTENDANCE).filter(r =>
    r[COL.EVENT_ATTENDANCE.EVENT_ID - 1] === eventId
  );

  const charges = getAllRows_(SH.CHARGES);
  const chargeMap = {};
  charges.forEach(r => {
    chargeMap[r[COL.CHARGES.CHARGE_ID - 1]] = {
      charge_id : r[COL.CHARGES.CHARGE_ID - 1],
      amount    : Number(r[COL.CHARGES.AMOUNT - 1])
    };
  });

  let totalExpected = 0;
  let totalCollected = 0;
  let totalOutstanding = 0;
  let numberAbsent = 0;
  let presentUnpaid = 0;

  const students = attRows.map(r => {
    const sc = r[COL.EVENT_ATTENDANCE.STUDENT_CODE - 1];
    const chgId = r[COL.EVENT_ATTENDANCE.CHARGE_ID - 1];
    const attStatus = r[COL.EVENT_ATTENDANCE.STATUS - 1];
    const sInfo = studentMap[sc] || { student_code: sc, full_name: sc, batch: '', instructor: '', status: '' };
    const chg = chargeMap[chgId] || { charge_id: chgId, amount: event.amount };

    const allocated = getAllocatedForCharge_(chgId);
    const cancelled = getCancelledForCharge_(chgId);
    const outstanding = Math.max(0, chg.amount - allocated - cancelled);

    // A lowered fee is a partial cancellation, so compare against what is still really charged.
    const netFee = chg.amount - cancelled;
    let paymentStatus = 'UNPAID';
    if (netFee <= 0) {
      paymentStatus = 'CANCELLED';
    } else if (allocated >= netFee) {
      paymentStatus = 'PAID';
    } else if (allocated > 0) {
      paymentStatus = 'PARTIAL';
    }

    if (attStatus === EVENT_ATTENDANCE_STATUS.ABSENT) {
      numberAbsent++;
    } else {
      // Expected from PRESENT and NOT_MARKED
      totalExpected += netFee;
      totalOutstanding += outstanding;
      if (attStatus === EVENT_ATTENDANCE_STATUS.PRESENT && outstanding > 0) {
        presentUnpaid++;
      }
    }
    totalCollected += allocated;

    return {
      attendance_id  : r[COL.EVENT_ATTENDANCE.ATTENDANCE_ID - 1],
      student_code   : sc,
      student_name   : sInfo.full_name,
      full_name      : sInfo.full_name,
      attendance_status : attStatus,
      batch          : sInfo.batch,
      instructor     : sInfo.instructor,
      charge_id      : chgId,
      attendance     : attStatus,
      payment_status : paymentStatus,
      charge_amount  : chg.amount,
      allocated,
      cancelled,
      outstanding
    };
  });

  const eventTotals = {
    expected       : totalExpected,
    collected      : totalCollected,
    outstanding    : totalOutstanding,
    number_absent  : numberAbsent,
    present_unpaid : presentUnpaid
  };
  return {
    event,
    summary: eventTotals,
    totals : eventTotals,   // the dashboard screen reads "totals"
    students
  };
}

/**
 * previewMarkAbsent(eventId, studentCode)
 *
 * Previews marking a student absent for an event.
 * Checks whether any payment has been applied toward this event charge.
 * If payment exists, BLOCKS and throws an error asking the owner for refund/credit decision.
 */
function previewMarkAbsent(eventId, studentCode) {
  assertOwner_('previewMarkAbsent');
  const details = withReadCache_(() => getEventDetails(eventId));   // one read per sheet instead of hundreds
  const st = details.students.find(s => s.student_code === studentCode);
  if (!st) throw new Error(`Student "${studentCode}" is not registered for event "${eventId}".`);

  if (st.allocated > 0) {
    throw new Error(
      `CANNOT_MARK_ABSENT_WITH_PAYMENTS: Student "${st.student_name}" (${studentCode}) has paid ₹${st.allocated} ` +
      `toward this event. Owner confirmation required on refund or credit before marking absent.`
    );
  }

  return {
    event_id         : eventId,
    event_name       : details.event.name,
    student_code     : studentCode,
    student_name     : st.student_name,
    charge_id        : st.charge_id,
    amount_to_cancel : st.charge_amount - st.cancelled,   // part of it may be discounted already
    reason           : 'Not enrolled'
  };
}

/**
 * markAbsent(eventId, studentCode, approvedBy)
 *
 * Marks student absent (no-show) and cancels their event charge via a CANCELLED adjustment.
 * Blocks if any payment was made toward this event charge.
 */
function markAbsent(eventId, studentCode, approvedBy) {
  assertOwner_('markAbsent');
  if (!approvedBy) throw new Error('approvedBy is required for markAbsent.');

  const lock = LockService.getScriptLock();
  try {
    lockWait_(lock, 10000);

    const now = getAllRows_(SH.EVENT_ATTENDANCE).find(r => r[COL.EVENT_ATTENDANCE.EVENT_ID - 1] === eventId && r[COL.EVENT_ATTENDANCE.STUDENT_CODE - 1] === studentCode);
    if (now && now[COL.EVENT_ATTENDANCE.STATUS - 1] === EVENT_ATTENDANCE_STATUS.ABSENT) throw new Error('This student is already marked not enrolled.');
    const prev = previewMarkAbsent(eventId, studentCode);
    const chargeId = prev.charge_id;
    const amount = prev.amount_to_cancel;
    const today = fmtDate_(new Date());

    // 1. Create CANCELLED adjustment
    const adjId = nextId_(SH.ADJUSTMENTS, 'ADJ');
    appendRow_(SH.ADJUSTMENTS, [
      adjId, studentCode, chargeId, ADJUSTMENT_TYPE.CANCELLED,
      amount, 'Not enrolled', approvedBy, today
    ]);

    // 2. Update Event_Attendance row to ABSENT
    const attSheet = getSheet_(SH.EVENT_ATTENDANCE);
    const attValues = attSheet.getDataRange().getValues();
    let attRowNum = -1;

    for (let i = 1; i < attValues.length; i++) {
      if (attValues[i][COL.EVENT_ATTENDANCE.EVENT_ID - 1] === eventId &&
          attValues[i][COL.EVENT_ATTENDANCE.STUDENT_CODE - 1] === studentCode) {
        attRowNum = i + 1;
        break;
      }
    }

    if (attRowNum !== -1) {
      attSheet.getRange(attRowNum, COL.EVENT_ATTENDANCE.STATUS).setValue(EVENT_ATTENDANCE_STATUS.ABSENT);
      attSheet.getRange(attRowNum, COL.EVENT_ATTENDANCE.UPDATED_AT).setValue(new Date().toISOString());
      attSheet.getRange(attRowNum, COL.EVENT_ATTENDANCE.UPDATED_BY).setValue(approvedBy);
    }

    // 3. Write audit log
    writeAudit_('MARK_EVENT_ABSENT', chargeId,
      EVENT_ATTENDANCE_STATUS.NOT_MARKED, EVENT_ATTENDANCE_STATUS.ABSENT,
      `Cancelled ₹${amount} event fee: Not enrolled`, approvedBy);

    // 4. Verify accounting identity
    const ai = verifyAccountingIdentity(studentCode);
    if (!ai.passed) {
      throw new Error(`ACCOUNTING_IDENTITY_VIOLATION after marking absent: ${ai.failures.join('; ')}`);
    }

    return {
      event_id       : eventId,
      student_code   : studentCode,
      attendance     : EVENT_ATTENDANCE_STATUS.ABSENT,
      cancelled_fee  : amount,
      adjustment_id  : adjId
    };

  } finally {
    lockRelease_(lock);
  }
}

/**
 * markPresent(eventId, studentCode, approvedBy)
 *
 * Marks student present for an event.
 * If student was marked absent by mistake, reverses the CANCELLED adjustment without deleting rows,
 * restoring the charge.
 */
function markPresent(eventId, studentCode, approvedBy) {
  assertOwner_('markPresent');
  if (!approvedBy) throw new Error('approvedBy is required for markPresent.');

  const lock = LockService.getScriptLock();
  try {
    lockWait_(lock, 10000);

    const attSheet = getSheet_(SH.EVENT_ATTENDANCE);
    const attValues = attSheet.getDataRange().getValues();
    let attRowNum = -1;
    let attRow = null;

    for (let i = 1; i < attValues.length; i++) {
      if (attValues[i][COL.EVENT_ATTENDANCE.EVENT_ID - 1] === eventId &&
          attValues[i][COL.EVENT_ATTENDANCE.STUDENT_CODE - 1] === studentCode) {
        attRowNum = i + 1;
        attRow = attValues[i];
        break;
      }
    }

    if (attRowNum === -1) {
      throw new Error(`Attendance record for student "${studentCode}" in event "${eventId}" not found.`);
    }

    const currentStatus = attRow[COL.EVENT_ATTENDANCE.STATUS - 1];
    const chargeId = attRow[COL.EVENT_ATTENDANCE.CHARGE_ID - 1];

    // If previously ABSENT, reverse the absent cancellation adjustment
    if (currentStatus === EVENT_ATTENDANCE_STATUS.ABSENT) {
      const adjSheet = getSheet_(SH.ADJUSTMENTS);
      const adjValues = adjSheet.getDataRange().getValues();

      for (let i = 1; i < adjValues.length; i++) {
        if (adjValues[i][COL.ADJUSTMENTS.CHARGE_ID - 1] === chargeId &&
            adjValues[i][COL.ADJUSTMENTS.TYPE - 1] === ADJUSTMENT_TYPE.CANCELLED && !isDiscountRow_(adjValues[i]) &&
            (String(adjValues[i][COL.ADJUSTMENTS.REASON - 1]).includes('Not enrolled') ||
             String(adjValues[i][COL.ADJUSTMENTS.REASON - 1]).includes('Absent – no show'))) {
          const adjRowNum = i + 1;
          const origAdjId = adjValues[i][COL.ADJUSTMENTS.ADJUSTMENT_ID - 1];
          // Mark adjustment VOID without deleting row
          adjSheet.getRange(adjRowNum, COL.ADJUSTMENTS.ADJUSTMENT_ID).setValue(`VOID_${origAdjId}`);
          adjSheet.getRange(adjRowNum, COL.ADJUSTMENTS.TYPE).setValue('VOID');
          adjSheet.getRange(adjRowNum, COL.ADJUSTMENTS.AMOUNT).setValue(0);
          adjSheet.getRange(adjRowNum, COL.ADJUSTMENTS.REASON).setValue(
            `VOID: Restored by markPresent (by ${approvedBy} at ${fmtDate_(new Date())})`
          );
          break;
        }
      }

      writeAudit_('RESTORE_EVENT_CHARGE', chargeId,
        'CANCELLED', 'ACTIVE', 'Reversing the cancellation — student is enrolled again', approvedBy);
    }

    // Update Event_Attendance to PRESENT
    attSheet.getRange(attRowNum, COL.EVENT_ATTENDANCE.STATUS).setValue(EVENT_ATTENDANCE_STATUS.PRESENT);
    attSheet.getRange(attRowNum, COL.EVENT_ATTENDANCE.UPDATED_AT).setValue(new Date().toISOString());
    attSheet.getRange(attRowNum, COL.EVENT_ATTENDANCE.UPDATED_BY).setValue(approvedBy);

    // Verify accounting identity
    const ai = verifyAccountingIdentity(studentCode);
    if (!ai.passed) {
      throw new Error(`ACCOUNTING_IDENTITY_VIOLATION after marking present: ${ai.failures.join('; ')}`);
    }

    return {
      event_id     : eventId,
      student_code : studentCode,
      attendance   : EVENT_ATTENDANCE_STATUS.PRESENT
    };

  } finally {
    lockRelease_(lock);
  }
}

/**
 * markNotEnrolledBulk(eventId, studentCodes, approvedBy)
 *
 * Marks many students "Not enrolled" in one go (fast: reads each sheet once, writes in batches).
 * Same accounting as markAbsent: the event fee is cancelled with a CANCELLED adjustment.
 * A student who has ALREADY PAID toward this event is skipped and reported (refund/credit is the owner's call).
 * Students already marked not enrolled are skipped. Everyone else in the list is processed.
 */
function markNotEnrolledBulk(eventId, studentCodes, approvedBy) {
  assertOwner_('markNotEnrolledBulk');
  if (!approvedBy) throw new Error('approvedBy is required.');
  if (!Array.isArray(studentCodes) || !studentCodes.length) throw new Error('Choose at least one student.');
  const codes = Array.from(new Set(studentCodes.map(String)));
  if (codes.length > 300) throw new Error('Too many students at once.');

  const lock = LockService.getScriptLock();
  try {
    lockWait_(lock, 20000);
    const details = withReadCache_(() => getEventDetails(eventId));
    const byCode = {};
    details.students.forEach(s => { byCode[s.student_code] = s; });

    const todo = [], already = [], blocked = [];
    codes.forEach(c => {
      const st = byCode[c];
      if (!st) throw new Error(`Student "${c}" is not registered for this event.`);
      if (st.attendance_status === EVENT_ATTENDANCE_STATUS.ABSENT) { already.push(c); return; }
      if (st.allocated > 0) { blocked.push({ student_code: c, full_name: st.full_name, paid: st.allocated }); return; }
      const amt = st.charge_amount - st.cancelled;
      todo.push({ st, amt });
    });

    let cancelledTotal = 0;
    if (todo.length) {
      const today = fmtDate_(new Date());
      const nowIso = new Date().toISOString();
      // 1) all adjustments in ONE write
      const adjSh = getSheet_(SH.ADJUSTMENTS);
      const start = adjSh.getLastRow();
      const out = todo.map((t, i) => [
        `ADJ-${String(start + i).padStart(4, '0')}`, t.st.student_code, t.st.charge_id, ADJUSTMENT_TYPE.CANCELLED,
        t.amt, 'Not enrolled', approvedBy, today
      ]);
      adjSh.getRange(start + 1, 1, out.length, out[0].length).setValues(out);
      // 2) attendance rows (status, updated_at, updated_by are adjacent columns)
      const attSh = getSheet_(SH.EVENT_ATTENDANCE);
      const vals = attSh.getDataRange().getValues();
      const want = {};
      todo.forEach(t => { want[t.st.student_code] = true; });
      for (let i = 1; i < vals.length; i++) {
        if (vals[i][COL.EVENT_ATTENDANCE.EVENT_ID - 1] === eventId && want[vals[i][COL.EVENT_ATTENDANCE.STUDENT_CODE - 1]]) {
          attSh.getRange(i + 1, COL.EVENT_ATTENDANCE.STATUS, 1, 3).setValues([[EVENT_ATTENDANCE_STATUS.ABSENT, nowIso, approvedBy]]);
        }
      }
      cancelledTotal = todo.reduce((s, t) => s + t.amt, 0);
      writeAudit_('MARK_EVENT_NOT_ENROLLED_BULK', eventId, null,
        { students: todo.map(t => t.st.student_code).join(' '), count: todo.length, cancelled_total: cancelledTotal },
        'Event fee cancelled: Not enrolled', approvedBy);
      const ai = withReadCache_(() => verifyAccountingIdentity());
      if (!ai.passed) throw new Error('ACCOUNTING_IDENTITY_VIOLATION after bulk update: ' + ai.failures.slice(0, 3).join('; '));
    }
    return { event_id: eventId, marked: todo.length, cancelled_total: cancelledTotal, already: already.length, blocked };
  } finally {
    lockRelease_(lock);
  }
}

/**
 * lowerEventFeeBulk(eventId, studentCodes, newAmount, approvedBy)
 *
 * Gives some students a LOWER fee for this event (the rest keep the normal fee).
 * Accounting: the difference is cancelled with a CANCELLED adjustment, so nothing is edited or deleted.
 * Skipped and reported: students not enrolled, students whose fee is already at or below the new amount,
 * and students who have already paid more than the new amount (refund/credit is the owner's call).
 */
function lowerEventFeeBulk(eventId, studentCodes, newAmount, approvedBy) {
  assertOwner_('lowerEventFeeBulk');
  if (!approvedBy) throw new Error('approvedBy is required.');
  assertPositiveInt_(Number(newAmount), 'newAmount');
  newAmount = Number(newAmount);
  if (!Array.isArray(studentCodes) || !studentCodes.length) throw new Error('Choose at least one student.');
  const codes = Array.from(new Set(studentCodes.map(String)));
  if (codes.length > 300) throw new Error('Too many students at once.');

  const lock = LockService.getScriptLock();
  try {
    lockWait_(lock, 20000);
    const details = withReadCache_(() => getEventDetails(eventId));
    const byCode = {};
    details.students.forEach(s => { byCode[s.student_code] = s; });

    const todo = [], unchanged = [], notEnrolled = [], blocked = [];
    codes.forEach(c => {
      const st = byCode[c];
      if (!st) throw new Error(`Student "${c}" is not registered for this event.`);
      if (st.attendance_status === EVENT_ATTENDANCE_STATUS.ABSENT) { notEnrolled.push({ student_code: c, full_name: st.full_name }); return; }
      const net = st.charge_amount - st.cancelled;
      if (net <= newAmount) { unchanged.push({ student_code: c, full_name: st.full_name, fee: net }); return; }
      if (st.allocated > newAmount) { blocked.push({ student_code: c, full_name: st.full_name, paid: st.allocated }); return; }
      todo.push({ st, cut: net - newAmount });
    });

    let cutTotal = 0;
    if (todo.length) {
      const today = fmtDate_(new Date());
      const adjSh = getSheet_(SH.ADJUSTMENTS);
      const start = adjSh.getLastRow();
      const out = todo.map((t, i) => [
        `ADJ-${String(start + i).padStart(4, '0')}`, t.st.student_code, t.st.charge_id, ADJUSTMENT_TYPE.CANCELLED,
        t.cut, `Event fee lowered to ${newAmount}`, approvedBy, today
      ]);
      adjSh.getRange(start + 1, 1, out.length, out[0].length).setValues(out);
      cutTotal = todo.reduce((s, t) => s + t.cut, 0);
      writeAudit_('EVENT_FEE_LOWERED_BULK', eventId, null,
        { students: todo.map(t => t.st.student_code).join(' '), count: todo.length, new_fee: newAmount, cut_total: cutTotal },
        'Event fee lowered', approvedBy);
      const ai = withReadCache_(() => verifyAccountingIdentity());
      if (!ai.passed) throw new Error('ACCOUNTING_IDENTITY_VIOLATION after fee change: ' + ai.failures.slice(0, 3).join('; '));
    }
    return { event_id: eventId, changed: todo.length, cut_total: cutTotal, unchanged, not_enrolled: notEnrolled, blocked };
  } finally {
    lockRelease_(lock);
  }
}