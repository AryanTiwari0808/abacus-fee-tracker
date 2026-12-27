// ============================================================
// RealImport.gs — one-time load of the real student list and pending balances.
//
// Reads two tabs that you add to this spreadsheet (File → Import → Insert new sheet):
//   Import_Students : one row per student (same columns as the Students sheet)
//   Import_Balances : one row per student, a column per month (2026-06 ...), amount STILL OWED
//
// Steps:  previewRealImport()  (changes nothing, shows what would happen)
//         runRealImport()      (does it; refuses if the Students sheet is not empty)
//
// Existing students get NO kit/book charge (they paid long ago). Tuition is generated
// from the next month by the normal monthly job. Pending money comes in as OPENING charges.
// ============================================================

const IMPORT_STUDENTS_TAB_ = 'Import_Students';
const IMPORT_BALANCES_TAB_ = 'Import_Balances';

function importCellText_(v) {
  if (v === null || v === undefined) return '';
  if (Object.prototype.toString.call(v) === '[object Date]') return fmtDate_(v);   // Google turns "2026-01-05" into a Date
  return String(v).trim();
}

/** Read a tab into [{header: value}] using the first row as headers. */
function readImportTab_(name) {
  const sh = getSpreadsheet_().getSheetByName(name);
  if (!sh) throw new Error(`Tab "${name}" is missing. Add it with File → Import → Insert new sheet(s).`);
  const last = sh.getLastRow(), lastCol = sh.getLastColumn();
  if (last < 2) return [];
  const vals = sh.getRange(1, 1, last, lastCol).getValues();
  // A header typed as 2026-06 may arrive as a Date: turn it back into 2026-06.
  const head = vals[0].map(h => (Object.prototype.toString.call(h) === '[object Date]') ? fmtPeriod_(h) : String(h).trim());
  return vals.slice(1).map((r, i) => {
    const o = { _row: i + 2 };
    head.forEach((h, j) => { if (h) o[h] = r[j]; });
    return o;
  });
}

/** Validate both tabs. Returns { students, balances, problems, warnings }. */
function planRealImport_() {
  const problems = [], warnings = [];
  const students = [], balances = [];
  const seen = {};
  readImportTab_(IMPORT_STUDENTS_TAB_).forEach(r => {
    const code = importCellText_(r.Student_Code), name = importCellText_(r.Full_Name);
    if (!code && !name) return;                                   // blank line
    const where = `${IMPORT_STUDENTS_TAB_} row ${r._row}`;
    if (!code) { problems.push(`${where}: Student_Code is empty.`); return; }
    if (!name) { problems.push(`${where}: Full_Name is empty.`); return; }
    if (seen[code]) { problems.push(`${where}: code ${code} appears twice.`); return; }
    seen[code] = true;
    const adm = importCellText_(r.Admission_Date), cur = importCellText_(r.Current_Level);
    const start = importCellText_(r.Start_Level) || cur;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(adm)) { problems.push(`${where} (${name}): Admission_Date must be YYYY-MM-DD, got "${adm}".`); return; }
    if (START_LEVELS.indexOf(cur) < 0) { problems.push(`${where} (${name}): Current_Level "${cur}" is not a known level.`); return; }
    if (START_LEVELS.indexOf(start) < 0) { problems.push(`${where} (${name}): Start_Level "${start}" is not a known level.`); return; }
    const status = (importCellText_(r.Status) || 'ACTIVE').toUpperCase();
    if (status !== STUDENT_STATUS.ACTIVE && status !== STUDENT_STATUS.ON_HOLD) { problems.push(`${where} (${name}): Status must be ACTIVE or ON_HOLD (dropped students are not imported here).`); return; }
    const dob = importCellText_(r.DOB);
    if (dob && !/^\d{4}-\d{2}-\d{2}$/.test(dob)) warnings.push(`${where} (${name}): DOB "${dob}" is not YYYY-MM-DD, left empty.`);
    students.push([code, name, /^\d{4}-\d{2}-\d{2}$/.test(dob) ? dob : '', importCellText_(r.Batch), importCellText_(r.Instructor), adm, start, cur, status, '', '']);
  });

  readImportTab_(IMPORT_BALANCES_TAB_).forEach(r => {
    const code = importCellText_(r.Student_Code);
    if (!code || code.toUpperCase() === 'TOTAL') return;
    if (!seen[code]) { problems.push(`${IMPORT_BALANCES_TAB_} row ${r._row}: code ${code} is not in ${IMPORT_STUDENTS_TAB_}.`); return; }
    Object.keys(r).forEach(h => {
      if (!/^\d{4}-\d{2}$/.test(h)) return;
      const raw = r[h];
      if (raw === '' || raw === null || raw === undefined) return;
      const amt = Number(String(raw).replace(/[,₹\s]/g, ''));
      if (!isFinite(amt) || amt < 0 || Math.floor(amt) !== amt) { problems.push(`${IMPORT_BALANCES_TAB_} row ${r._row}, ${h}: "${raw}" is not a whole rupee amount.`); return; }
      if (amt === 0) return;
      if (amt > 20000) warnings.push(`${IMPORT_BALANCES_TAB_} row ${r._row}, ${h}: ₹${amt} is large, please double-check.`);
      balances.push({ student_code: code, period: h, amount: amt });
    });
  });
  return { students, balances, problems, warnings };
}

/** Dry run. Changes nothing. */
function previewRealImport() {
  assertOwner_('previewRealImport');
  const p = planRealImport_();
  const total = p.balances.reduce((s, b) => s + b.amount, 0);
  const owing = {}; p.balances.forEach(b => owing[b.student_code] = true);
  Logger.log('=== REAL IMPORT PREVIEW (nothing was changed) ===');
  Logger.log(`Students ready: ${p.students.length}`);
  Logger.log(`Pending lines: ${p.balances.length} for ${Object.keys(owing).length} students, total ₹${total.toLocaleString('en-IN')}`);
  const existing = getAllRows_(SH.STUDENTS).length;
  if (existing > 0) Logger.log(`⚠️ The Students sheet already has ${existing} rows. runRealImport() will refuse. Run resetTestData() first if those are test students.`);
  p.warnings.forEach(w => Logger.log('warning: ' + w));
  if (p.problems.length) { Logger.log(`${p.problems.length} PROBLEM(S) to fix first:`); p.problems.forEach(x => Logger.log('  ✗ ' + x)); }
  else Logger.log('No problems found. Next: run runRealImport().');
  return { students: p.students.length, balance_lines: p.balances.length, total, problems: p.problems.length };
}

/** The real import. */
function runRealImport() {
  assertOwner_('runRealImport');
  const existing = getAllRows_(SH.STUDENTS).length;
  if (existing > 0) throw new Error(`REFUSED: the Students sheet already has ${existing} rows. This import is only for an empty system (run resetTestData() to clear test students).`);
  const p = planRealImport_();
  if (p.problems.length) throw new Error(`Fix these first (run previewRealImport to see all):\n` + p.problems.slice(0, 8).join('\n'));
  if (p.students.length === 0) throw new Error(`${IMPORT_STUDENTS_TAB_} has no students.`);

  const lock = LockService.getScriptLock();
  try {
    lockWait_(lock, 20000);
    p.students.forEach(s => appendRow_(SH.STUDENTS, s));
    writeAudit_('IMPORT_STUDENTS', 'BULK', null, { count: p.students.length }, 'Real data import', currentUser_());
  } finally {
    lockRelease_(lock);
  }
  let bal = { created: 0, skipped: 0 };
  if (p.balances.length) bal = importPendingBalances(p.balances);   // takes its own lock

  const dash = withReadCache_(() => {
    const cont = getContinuingStudents();
    return { count: cont.length, outstanding: cont.reduce((s, x) => s + x.outstanding, 0) };
  });
  const expected = p.balances.reduce((s, b) => s + b.amount, 0);
  Logger.log('=== REAL IMPORT DONE ===');
  Logger.log(`Students imported: ${p.students.length}`);
  Logger.log(`Pending lines created: ${bal.created} (skipped ${bal.skipped})`);
  Logger.log(`Outstanding in the system: ₹${dash.outstanding.toLocaleString('en-IN')} (the Import_Balances sheet totals ₹${expected.toLocaleString('en-IN')})`);
  if (dash.outstanding !== expected) Logger.log('⚠️ These two numbers differ. Do not use the system yet. Send me this log.');
  else Logger.log('✓ Numbers match. Open the dashboard.');
  return { students: p.students.length, balance_lines: bal.created, outstanding: dash.outstanding, expected };
}

/**
 * Use this when the 90 students are ALREADY in the Students sheet but the pending amounts never went in
 * (no OPENING rows in Charges). It adds only the pending amounts from Import_Balances.
 * It never touches students, and running it twice does no harm (already-imported lines are skipped).
 */
function finishRealImport() {
  assertOwner_('finishRealImport');
  const p = planRealImport_();
  if (p.problems.length) throw new Error('Fix these first (run previewRealImport to see all):\n' + p.problems.slice(0, 8).join('\n'));
  const have = {};
  getAllRows_(SH.STUDENTS).forEach(r => { have[String(r[COL.STUDENTS.STUDENT_CODE - 1])] = true; });
  const missing = p.students.filter(s => !have[s[0]]).map(s => s[0] + ' ' + s[1]);
  if (missing.length) throw new Error(`REFUSED: ${missing.length} students in Import_Students are not in the Students sheet yet (${missing.slice(0, 5).join('; ')}). Nothing was changed.`);
  if (!p.balances.length) throw new Error('Import_Balances has no pending amounts. Fill Sep/Oct first.');
  const bal = importPendingBalances(p.balances);
  const dash = withReadCache_(() => {
    const cont = getContinuingStudents();
    return { count: cont.length, outstanding: cont.reduce((s, x) => s + x.outstanding, 0) };
  });
  const expected = p.balances.reduce((s, b) => s + b.amount, 0);
  Logger.log('=== PENDING AMOUNTS IMPORTED ===');
  Logger.log(`Pending lines created: ${bal.created} (already there, skipped: ${bal.skipped})`);
  Logger.log(`Outstanding in the system: ₹${dash.outstanding.toLocaleString('en-IN')} (Import_Balances totals ₹${expected.toLocaleString('en-IN')})`);
  Logger.log(dash.outstanding === expected ? '✓ Numbers match. Open the dashboard.' : '⚠️ These two numbers differ. Send me this log before using the system.');
  return { created: bal.created, skipped: bal.skipped, outstanding: dash.outstanding, expected };
}