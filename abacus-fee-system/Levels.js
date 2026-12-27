// ============================================================
// Levels.gs — Level lifecycle: completeLevel, setHold, releaseHold.
// ============================================================

/**
 * previewCompleteLevel(studentCode)
 * Read-only: what completeLevel would do. Used by the dashboard to show
 * "Jr1 -> Jr2, Rs 775 book due today" before the owner confirms.
 */
function previewCompleteLevel(studentCode) {
  assertOwner_('previewCompleteLevel');
  const row = getStudentRow_(studentCode);
  if (!row) throw new Error(`Student "${studentCode}" not found.`);
  const student = rowToStudent_(row);
  if (student.status === STUDENT_STATUS.DROPPED) throw new Error('Cannot complete level for a DROPPED student.');
  const levelData = LEVEL_BY_NAME[student.current_level];
  if (!levelData) throw new Error(`Unknown level: "${student.current_level}".`);
  if (levelData.next_level_no === null) {
    throw new Error(`TERMINAL_LEVEL: ${student.full_name} is already at the highest level (${student.current_level}).`);
  }
  const nextLevel = LEVEL_BY_NO[levelData.next_level_no];
  return {
    student_code : studentCode,
    full_name    : student.full_name,
    from_level   : student.current_level,
    to_level     : nextLevel.name,
    book_amount  : nextLevel.book_price,
    status       : student.status
  };
}

/**
 * completeLevel(studentCode, approvedBy, dateStr?)
 *
 * Confirms that the student has finished their current level book.
 *  1. Find next level (using LEVEL_BY_NAME lookup).
 *  2. Create a BOOK charge (Rs 775) for the next level, due today.
 *  3. Advance Current_Level to the next level.
 *  4. If student was ON_HOLD, clear to ACTIVE.
 *  5. Write audit.
 *
 * Special paths confirmed by owner:
 *  - Jr4 → Level 2 (skips Level 1)
 *  - Level 1 → Level 2
 *  - Level N → Level N+1 for all others
 *  - Level 11 is terminal → throws error
 *
 * @param {string} studentCode
 * @param {string} approvedBy
 * @param {string} [dateStr]   - 'YYYY-MM-DD'; defaults to today.
 * @param {string} [fromLevel] - the level shown when this was asked. If it changed since, nothing is done.
 * @return {Object} - { previous_level, new_level, book_charge_id, book_amount, due_date }
 */
function completeLevel(studentCode, approvedBy, dateStr, fromLevel) {
  assertOwner_('completeLevel');
  if (!approvedBy) throw new Error('approvedBy is required for completeLevel.');
  const today = dateStr || fmtDate_(new Date());
  assertValidDate_(today);

  const lock = LockService.getScriptLock();
  try {
    lockWait_(lock, 10000);
    return completeLevelLocked_(studentCode, approvedBy, today, fromLevel);
  } finally {
    lockRelease_(lock);
  }
}

/** The body of completeLevel(). Call only while holding the script lock. */
function completeLevelLocked_(studentCode, approvedBy, today, fromLevel) {
  const row = getStudentRow_(studentCode);
  if (!row) throw new Error(`Student "${studentCode}" not found.`);
  const student = rowToStudent_(row);

  if (fromLevel && student.current_level !== fromLevel) {
    throw new Error(`${student.full_name} is already in ${student.current_level}.`);
  }
  if (student.status === STUDENT_STATUS.DROPPED) {
    throw new Error('Cannot complete level for a DROPPED student.');
  }

  const currentLevelName = student.current_level;
  const levelData = LEVEL_BY_NAME[currentLevelName];
  if (!levelData) throw new Error(`Unknown level: "${currentLevelName}".`);
  if (levelData.next_level_no === null) {
    throw new Error(`TERMINAL_LEVEL: Student "${studentCode}" is at "${currentLevelName}" (Level 11), the highest level. Cannot auto-advance — graduation or completion requires owner confirmation.`);
  }

  const nextLevel = LEVEL_BY_NO[levelData.next_level_no];
  if (!nextLevel) throw new Error(`Level data missing for level_no=${levelData.next_level_no}.`);

  // ── Create BOOK charge due today ──
  const bookId = nextId_(SH.CHARGES, 'CHG');
  appendRow_(SH.CHARGES, [
    bookId, studentCode, CHARGE_TYPE.BOOK,
    nextLevel.name, nextLevel.book_price, today, SOURCE.LEVEL_COMPLETE
  ]);

  // ── Update Current_Level and clear hold if applicable ──
  const shRow = getStudentSheetRow_(studentCode);
  if (!shRow) throw new Error(`Row not found for student ${studentCode}.`);
  const newStatus = student.status === STUDENT_STATUS.ON_HOLD
    ? STUDENT_STATUS.ACTIVE
    : student.status;

  updateCell_(SH.STUDENTS, shRow, COL.STUDENTS.CURRENT_LEVEL, nextLevel.name);
  updateCell_(SH.STUDENTS, shRow, COL.STUDENTS.STATUS,        newStatus);

  writeAudit_('COMPLETE_LEVEL', studentCode,
    { level: currentLevelName, status: student.status },
    { level: nextLevel.name,   status: newStatus, book_charge: bookId },
    '', approvedBy);

  return {
    previous_level  : currentLevelName,
    new_level       : nextLevel.name,
    book_charge_id  : bookId,
    book_amount     : nextLevel.book_price,
    due_date        : today
  };
}

/**
 * setHold(studentCode, approvedBy)
 *
 * Mark an ACTIVE student as ON_HOLD.
 * Tuition continues to be generated while on hold.
 *
 * @param {string} studentCode
 * @param {string} approvedBy
 * @return {Object} - { student_code, status }
 */
function setHold(studentCode, approvedBy) {
  assertOwner_('setHold');
  if (!approvedBy) throw new Error('approvedBy is required for setHold.');

  const row = getStudentRow_(studentCode);
  if (!row) throw new Error(`Student "${studentCode}" not found.`);
  const student = rowToStudent_(row);

  if (student.status !== STUDENT_STATUS.ACTIVE) {
    throw new Error(`setHold requires status ACTIVE; current: ${student.status}.`);
  }

  const lock = LockService.getScriptLock();
  try {
    lockWait_(lock, 10000);
    const shRow = getStudentSheetRow_(studentCode);
    updateCell_(SH.STUDENTS, shRow, COL.STUDENTS.STATUS, STUDENT_STATUS.ON_HOLD);
    writeAudit_('SET_HOLD', studentCode,
      STUDENT_STATUS.ACTIVE, STUDENT_STATUS.ON_HOLD, '', approvedBy);
    return { student_code: studentCode, status: STUDENT_STATUS.ON_HOLD };
  } finally {
    lockRelease_(lock);
  }
}

/**
 * releaseHold(studentCode, approvedBy)
 *
 * Release an ON_HOLD student back to ACTIVE.
 * Use this without completeLevel when the hold is temporary (e.g. illness).
 * Use completeLevel when the book is finished — that function also clears the hold.
 *
 * @param {string} studentCode
 * @param {string} approvedBy
 * @return {Object} - { student_code, status }
 */
function releaseHold(studentCode, approvedBy) {
  assertOwner_('releaseHold');
  if (!approvedBy) throw new Error('approvedBy is required for releaseHold.');

  const row = getStudentRow_(studentCode);
  if (!row) throw new Error(`Student "${studentCode}" not found.`);
  const student = rowToStudent_(row);

  if (student.status !== STUDENT_STATUS.ON_HOLD) {
    throw new Error(`releaseHold requires status ON_HOLD; current: ${student.status}.`);
  }

  const lock = LockService.getScriptLock();
  try {
    lockWait_(lock, 10000);
    const shRow = getStudentSheetRow_(studentCode);
    updateCell_(SH.STUDENTS, shRow, COL.STUDENTS.STATUS, STUDENT_STATUS.ACTIVE);
    writeAudit_('RELEASE_HOLD', studentCode,
      STUDENT_STATUS.ON_HOLD, STUDENT_STATUS.ACTIVE, '', approvedBy);
    return { student_code: studentCode, status: STUDENT_STATUS.ACTIVE };
  } finally {
    lockRelease_(lock);
  }
}