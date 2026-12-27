// ============================================================
// Adjustments.gs — markLost (write-off of irrecoverable dues).
//
// Only LOST type is implemented now (brief section 6 table).
// Table designed for extensibility: other types can be added later.
// ============================================================

/**
 * markLost(studentCode, amount, reason, approvedBy)
 *
 * Write off outstanding dues as irrecoverable.
 * Requirements (all enforced in code):
 *  - Student must be DROPPED.
 *  - Dues_State must be OPEN.
 *  - amount must exactly equal current outstanding (be explicit; no partial write-offs).
 *  - approvedBy is mandatory.
 *
 * Creates one Adjustment row (Type=LOST), then sets Dues_State → LOST.
 * The student remains in history. Use getLossReport() to view.
 *
 * Accounting: outstanding = Charged - Allocated - Lost (all three summed).
 * After markLost, outstanding = 0.
 *
 * @param {string} studentCode
 * @param {number} amount        - Must equal current outstanding (positive integer).
 * @param {string} reason        - Free text.
 * @param {string} approvedBy    - Mandatory approver.
 * @return {Object} - { adjustment_id, amount_written_off, new_dues_state }
 */
function markLost(studentCode, amount, reason, approvedBy) {
  assertOwner_('markLost');
  if (!approvedBy) throw new Error('approvedBy is required for markLost.');
  if (!reason)     throw new Error('reason is required for markLost.');
  assertPositiveInt_(amount, 'amount');

  const lock = LockService.getScriptLock();
  try {
    lockWait_(lock, 10000);
    const row = getStudentRow_(studentCode);
    if (!row) throw new Error(`Student "${studentCode}" not found.`);
    const student = rowToStudent_(row);

    if (student.status !== STUDENT_STATUS.DROPPED) {
      throw new Error(`markLost only applies to DROPPED students. Current status: ${student.status}.`);
    }
    if (student.dues_state !== DUES_STATE.OPEN) {
      throw new Error(`Dues state is "${student.dues_state}", not OPEN. Cannot write off.`);
    }

    const outstanding = getOutstanding_(studentCode);
    if (amount !== outstanding) {
      throw new Error(
        `Amount ${amount} does not match outstanding balance ${outstanding}. ` +
        `markLost requires an exact match. Check the balance first.`
      );
    }

    const adjId = nextId_(SH.ADJUSTMENTS, 'ADJ');
    appendRow_(SH.ADJUSTMENTS, [
      adjId,
      studentCode,
      '',           // Charge_ID — not linked to a specific charge for full write-offs
      'LOST',
      amount,
      reason,
      approvedBy,
      fmtDate_(new Date())
    ]);

    const shRow = getStudentSheetRow_(studentCode);
    updateCell_(SH.STUDENTS, shRow, COL.STUDENTS.DUES_STATE, DUES_STATE.LOST);

    writeAudit_('MARK_LOST', studentCode,
      { dues_state: DUES_STATE.OPEN, outstanding },
      { dues_state: DUES_STATE.LOST, adjustment: adjId, amount },
      reason, approvedBy);

    return { adjustment_id: adjId, amount_written_off: amount, new_dues_state: DUES_STATE.LOST };

  } finally {
    lockRelease_(lock);
  }
}
