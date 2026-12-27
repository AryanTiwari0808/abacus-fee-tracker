// ============================================================
// FreshStart.gs — Replace ALL student data with one clean list.
//
// Reads one tab that you add to this spreadsheet (File > Import > Insert new sheet):
//   New_Data : one row per student. Same columns as Students, plus "Owes" (total rupees still owed).
//
// Steps:  previewNewData()  changes nothing, shows what would happen, and unlocks the next step
//         applyNewData()    1) makes a full backup copy in Drive  2) clears the old students, dues,
//                           payments and events  3) loads New_Data  4) checks the totals
//
// The Audit_Log and Levels tabs are kept. If the backup fails, nothing is cleared.
// "Owes" becomes one OPENING charge: in LAST month for active students, or in the leaving month for
// students who left. It must not be this month: an OPENING charge blocks tuition for its month, and
// this month's fee is charged separately when the next month starts.
// ============================================================

const NEW_DATA_TAB_ = 'New_Data';

/** Check every row of New_Data. Changes nothing. */
function planNewData_() {
  const students = [], balances = [], problems = [], seen = {}, names = {}, warnings = [];
  const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s);
  const lastMonth = fmtPeriod_(addMonths_(new Date(), -1));
  readImportTab_(NEW_DATA_TAB_).forEach(r => {
    const code = importCellText_(r.Student_Code), name = importCellText_(r.Full_Name);
    if (!code && !name) return;
    const bad = msg => problems.push(`Row ${r._row} (${name || code}): ${msg}`);
    if (!code || !name) return bad('Student_Code and Full_Name are both needed.');
    if (seen[code]) return bad(`code ${code} appears twice.`);
    seen[code] = true;
    if (names[name.toLowerCase()]) warnings.push(`"${name}" appears twice (${names[name.toLowerCase()]} and ${code}).`);
    names[name.toLowerCase()] = code;

    const dob = importCellText_(r.DOB), adm = importCellText_(r.Admission_Date), drop = importCellText_(r.Drop_Date);
    const start = importCellText_(r.Start_Level), cur = importCellText_(r.Current_Level);
    const status = importCellText_(r.Status);
    const owesText = importCellText_(r.Owes) || '0', owes = Number(owesText);
    if (dob && !isDate(dob)) return bad(`DOB "${dob}" must be YYYY-MM-DD.`);
    if (!isDate(adm)) return bad(`Admission_Date "${adm}" must be YYYY-MM-DD.`);
    if (START_LEVELS.indexOf(start) < 0 || START_LEVELS.indexOf(cur) < 0) return bad(`unknown level "${start}" / "${cur}".`);
    if ([STUDENT_STATUS.ACTIVE, STUDENT_STATUS.DROPPED].indexOf(status) < 0) return bad(`Status "${status}" must be ACTIVE or DROPPED.`);
    if (!Number.isInteger(owes) || owes < 0) return bad(`Owes "${owesText}" must be whole rupees.`);
    const left = status === STUDENT_STATUS.DROPPED;
    if (left !== isDate(drop)) return bad(left ? 'Drop_Date is needed for a student who left.' : 'an ACTIVE student cannot have a Drop_Date.');

    students.push([code, name, dob, importCellText_(r.Batch), importCellText_(r.Instructor), adm, start, cur, status,
      drop, left ? (owes > 0 ? DUES_STATE.OPEN : DUES_STATE.CLEARED) : '']);
    if (owes > 0) balances.push({ student_code: code, period: left ? drop.substring(0, 7) : lastMonth, amount: owes });
  });
  if (!students.length && !problems.length) problems.push(`${NEW_DATA_TAB_} has no students.`);
  return { students, balances, problems, warnings, total: balances.reduce((s, b) => s + b.amount, 0) };
}

/** Fingerprint of the plan and of the data it would replace, so apply only runs on what was previewed. */
function newDataHash_(plan) {
  const counts = NEW_DATA_CLEAR_().map(n => rowsOrEmpty_(n).length);
  const text = JSON.stringify([getSpreadsheet_().getId(), plan.students, plan.balances, counts]);
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8));
}

/** Tabs whose rows are replaced. Audit_Log and Levels are not here on purpose. */
function NEW_DATA_CLEAR_() {
  return [SH.STUDENTS, SH.CHARGES, SH.PAYMENTS, SH.ALLOCATIONS, SH.ADJUSTMENTS, SH.EVENTS, SH.EVENT_ATTENDANCE,
    SH.PROSPECTS, SH.PROSPECT_PAYMENTS, SH.PAYER_ALIASES, 'Event_Entries'];
}

/** Step 1. Changes no records. */
function previewNewData() {
  assertOwner_('previewNewData');
  const p = planNewData_();
  const n = st => p.students.filter(s => s[8] === st).length;
  Logger.log('=== PREVIEW (no records were changed) ===');
  Logger.log('Spreadsheet: ' + getSpreadsheet_().getName());
  Logger.log('WILL BE CLEARED (after a backup):');
  NEW_DATA_CLEAR_().forEach(t => { const c = rowsOrEmpty_(t).length; if (c) Logger.log(`  ${t}: ${c} rows`); });
  Logger.log(`WILL BE LOADED: ${n('ACTIVE')} active + ${n('DROPPED')} left = ${p.students.length} students`);
  Logger.log(`Dues: ${p.balances.length} students, total Rs ${p.total}`);
  const nameOf = {}; p.students.forEach(s => { nameOf[s[0]] = s[1]; });
  p.balances.forEach(b => Logger.log(`  ${nameOf[b.student_code]}: Rs ${b.amount}`));
  p.warnings.forEach(w => Logger.log('warning: ' + w));
  if (p.problems.length) { Logger.log('FIX THESE FIRST:'); p.problems.forEach(x => Logger.log('  ' + x)); }
  else {
    PropertiesService.getScriptProperties().setProperty('NEW_DATA_PREVIEWED', newDataHash_(p));
    Logger.log('No problems. If this looks right, run applyNewData().');
  }
  return { students: p.students.length, total: p.total, problems: p.problems.length };
}

/** Step 2. Backs up, clears, loads and checks. */
function applyNewData() {
  assertOwner_('applyNewData');
  const props = PropertiesService.getScriptProperties();
  const lock = LockService.getScriptLock();
  lockWait_(lock, 30000);
  try {
    const p = planNewData_();
    if (p.problems.length) throw new Error('Fix these first:\n' + p.problems.slice(0, 8).join('\n'));
    if (props.getProperty('NEW_DATA_PREVIEWED') !== newDataHash_(p)) throw new Error('Run previewNewData() first and read it. (It also unlocks this step.)');

    backupSheet();   // throws if the copy fails, so nothing below runs without a backup

    const ss = getSpreadsheet_();
    props.getKeys().filter(k => k.indexOf('TOKEN_') === 0).forEach(k => props.deleteProperty(k)); // old approval cards
    NEW_DATA_CLEAR_().forEach(name => {
      const sh = ss.getSheetByName(name);
      const last = sh ? sh.getLastRow() : 0;
      if (last >= 2) sh.getRange(2, 1, last - 1, sh.getLastColumn()).clearContent();
    });
    SpreadsheetApp.flush();

    getSheet_(SH.STUDENTS).getRange(2, 1, p.students.length, p.students[0].length).setValues(p.students);
    SpreadsheetApp.flush();
    if (p.balances.length) importPendingBalances(p.balances);

    const rows = getAllRows_(SH.STUDENTS);
    const owed = withReadCache_(() => rows.reduce((s, r) => s + getOutstanding_(r[COL.STUDENTS.STUDENT_CODE - 1]), 0));
    if (rows.length !== p.students.length || owed !== p.total) {
      throw new Error(`CHECK FAILED: ${rows.length} students and Rs ${owed} in the sheet, expected ${p.students.length} and Rs ${p.total}. Restore from the ${BACKUP_FOLDER_NAME} folder.`);
    }
    writeAudit_('FRESH_START', 'BULK', null, { students: rows.length, owed }, 'All student data replaced from New_Data', currentUser_());
    props.deleteProperty('NEW_DATA_PREVIEWED');
    Logger.log(`DONE. ${rows.length} students, Rs ${owed} owed. Numbers match. The old data is in the Drive folder ${BACKUP_FOLDER_NAME}.`);
    return { students: rows.length, owed };
  } finally { lockRelease_(lock); }
}
