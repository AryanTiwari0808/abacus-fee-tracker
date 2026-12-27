// ============================================================
// Config.gs — Named constants, column indices, level data,
//             and low-level sheet helpers.
//             All other modules MUST use these constants only.
//             Never hard-code column numbers anywhere else.
// ============================================================

// ----- Sheet names -----
const SH = {
  STUDENTS         : 'Students',
  LEVELS           : 'Levels',
  CHARGES          : 'Charges',
  PAYMENTS         : 'Payments',
  ALLOCATIONS      : 'Allocations',
  ADJUSTMENTS      : 'Adjustments',
  AUDIT_LOG        : 'Audit_Log',
  EVENTS           : 'Events',
  EVENT_ATTENDANCE : 'Event_Attendance',
  PROSPECTS        : 'Prospects',
  PROSPECT_PAYMENTS: 'Prospect_Payments',
  PAYER_ALIASES    : 'Payer_Aliases'
};

// ----- Column indices (1-based, matching physical sheet columns) -----
const COL = {
  STUDENTS: {
    STUDENT_CODE   : 1,
    FULL_NAME      : 2,
    DOB            : 3,
    BATCH          : 4,
    INSTRUCTOR     : 5,
    ADMISSION_DATE : 6,
    START_LEVEL    : 7,
    CURRENT_LEVEL  : 8,
    STATUS         : 9,
    DROP_DATE      : 10,
    DUES_STATE     : 11,
    MONTHLY_FEE    : 12   // blank = FEE.TUITION
  },
  LEVELS: {
    LEVEL_NO      : 1,
    NAME          : 2,
    COMPANY_NAME  : 3,
    MONTHS        : 4,
    BOOK_PRICE    : 5,
    NEXT_LEVEL_NO : 6
  },
  CHARGES: {
    CHARGE_ID    : 1,
    STUDENT_CODE : 2,
    TYPE         : 3,
    PERIOD       : 4,
    AMOUNT       : 5,
    DUE_DATE     : 6,
    SOURCE       : 7
  },
  PAYMENTS: {
    PAYMENT_ID         : 1,
    STUDENT_CODE       : 2,
    DATE               : 3,
    AMOUNT             : 4,
    METHOD             : 5,
    REFERENCE          : 6,
    UNALLOCATED_AMOUNT : 7,
    RECORDED_BY        : 8,
    NOTES              : 9
  },
  ALLOCATIONS: {
    ALLOCATION_ID : 1,
    PAYMENT_ID    : 2,
    CHARGE_ID     : 3,
    AMOUNT        : 4
  },
  ADJUSTMENTS: {
    ADJUSTMENT_ID : 1,
    STUDENT_CODE  : 2,
    CHARGE_ID     : 3,
    TYPE          : 4,
    AMOUNT        : 5,
    REASON        : 6,
    APPROVED_BY   : 7,
    DATE          : 8
  },
  AUDIT_LOG: {
    CHANGE_ID      : 1,
    TIMESTAMP      : 2,
    USER           : 3,
    ACTION         : 4,
    RECORD_ID      : 5,
    PREVIOUS_VALUE : 6,
    NEW_VALUE      : 7,
    REASON         : 8
  },
  EVENTS: {
    EVENT_ID   : 1,
    NAME       : 2,
    DATE       : 3,
    AMOUNT     : 4,
    CREATED_AT : 5,
    CREATED_BY : 6,
    TYPE       : 7      // ANNUAL (everyone pays) or DEMO (parent demo round). Blank = ANNUAL.
  },
  EVENT_ATTENDANCE: {
    ATTENDANCE_ID : 1,
    EVENT_ID      : 2,
    STUDENT_CODE  : 3,
    CHARGE_ID     : 4,
    STATUS        : 5,
    UPDATED_AT    : 6,
    UPDATED_BY    : 7
  },
  PROSPECTS: {
    PROSPECT_ID  : 1,
    EVENT_ID     : 2,
    PARENT_NAME  : 3,
    CHILD_NAME   : 4,
    MOBILE       : 5,
    STATUS       : 6,
    NOTES        : 7,
    CREATED_AT   : 8,
    UPDATED_AT   : 9,
    STUDENT_CODE : 10
  },
  PROSPECT_PAYMENTS: {
    ADV_ID             : 1,
    PROSPECT_ID        : 2,
    DATE               : 3,
    AMOUNT             : 4,
    METHOD             : 5,
    REFERENCE          : 6,
    STATE              : 7,   // HELD, APPLIED, REFUNDED, VOID
    STUDENT_PAYMENT_ID : 8,
    NOTE               : 9,
    RECORDED_BY        : 10
  },
  PAYER_ALIASES: {
    ALIAS_ID     : 1,
    TYPE         : 2,         // NAME, UPI or MOBILE
    VALUE        : 3,         // normalised
    STUDENT_CODE : 4,
    RELATION     : 5,
    CREATED_AT   : 6,
    CREATED_BY   : 7
  }
};

// ----- Enumerated values (use these constants; never type raw strings) -----
const CHARGE_TYPE = { KIT: 'KIT', BOOK: 'BOOK', TUITION: 'TUITION', OPENING: 'OPENING', EVENT: 'EVENT' };

// Priority within the same due-date: lower number = paid first
// Default allocation tie-break: KIT, then BOOK, then TUITION, then EVENT
const CHARGE_TYPE_PRIORITY = { KIT: 1, BOOK: 2, TUITION: 3, EVENT: 4, OPENING: 5 };

const STUDENT_STATUS = { ACTIVE: 'ACTIVE', ON_HOLD: 'ON_HOLD', DROPPED: 'DROPPED' };
const DUES_STATE     = { OPEN: 'OPEN', CLEARED: 'CLEARED', LOST: 'LOST' };
const ADJUSTMENT_TYPE = { LOST: 'LOST', CANCELLED: 'CANCELLED' };

const SOURCE = {
  ADMISSION      : 'ADMISSION',
  MONTHLY_GEN    : 'MONTHLY_GEN',
  LEVEL_COMPLETE : 'LEVEL_COMPLETE',
  IMPORT         : 'IMPORT',
  ADVANCE        : 'ADVANCE',
  EVENT          : 'EVENT'
};

const EVENT_ATTENDANCE_STATUS = {
  NOT_MARKED : 'NOT_MARKED',
  PRESENT    : 'PRESENT',
  ABSENT     : 'ABSENT'
};

// ----- Fee schedule (INR, whole integers) -----
const FEE = {
  KIT     : 2750,
  BOOK    :  775,
  TUITION : 1000
};

/** One student's monthly fee: their own amount from the Students tab, or the normal fee when that cell is blank. */
function monthlyFee_(studentRow) {
  const v = studentRow[COL.STUDENTS.MONTHLY_FEE - 1];
  if (v === undefined || v === null || v === '') return FEE.TUITION;
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new Error(`Monthly_Fee "${v}" of ${studentRow[COL.STUDENTS.FULL_NAME - 1]} must be a whole number like 800.`);
  return n;
}

/** The same, but null when the cell is mistyped. For screens that only show the fee, so one bad cell cannot break them. */
function monthlyFeeOrNull_(studentRow) { try { return monthlyFee_(studentRow); } catch (e) { return null; } }

// ----- Tuition due day of month -----
const TUITION_DUE_DAY = 5;

// ----- Valid starting levels (owner's choice at admission) -----
// Any level can be a starting level (transfers from other centres join mid-way).
const START_LEVELS = ['Jr1','Jr2','Jr3','Jr4','Level 1','Level 2','Level 3','Level 4','Level 5','Level 6','Level 7','Level 8','Level 9','Level 10','Level 11'];

// ----- Advance payment cap -----
const ADVANCE_CAP_MONTHS = 12;

// ----- Commit token expiry (ms) -----
const TOKEN_EXPIRY_MS = 10 * 60 * 1000; // 10 minutes

// ----- Level data (15 levels, confirmed).
//       next_level_no: null means terminal (Level 11).
//       Jr4 (level_no=4) → Level 2 (level_no=6) — Level 1 is skipped.
//       Level 1 (level_no=5) → Level 2 (level_no=6). -----
const LEVELS_DATA = [
  { level_no:  1, name: 'Jr1',      company_name: 'Junior Level 1',     months: 4, book_price: 775, next_level_no:  2 },
  { level_no:  2, name: 'Jr2',      company_name: 'Junior Level 2',     months: 4, book_price: 775, next_level_no:  3 },
  { level_no:  3, name: 'Jr3',      company_name: 'Junior Level 3',     months: 4, book_price: 775, next_level_no:  4 },
  { level_no:  4, name: 'Jr4',      company_name: 'Junior Level 4',     months: 4, book_price: 775, next_level_no:  6 },
  { level_no:  5, name: 'Level 1',  company_name: 'Foundation Level 1', months: 4, book_price: 775, next_level_no:  6 },
  { level_no:  6, name: 'Level 2',  company_name: 'Foundation Level 2', months: 3, book_price: 775, next_level_no:  7 },
  { level_no:  7, name: 'Level 3',  company_name: 'Foundation Level 3', months: 3, book_price: 775, next_level_no:  8 },
  { level_no:  8, name: 'Level 4',  company_name: 'Foundation Level 4', months: 3, book_price: 775, next_level_no:  9 },
  { level_no:  9, name: 'Level 5',  company_name: 'Advance Level 1',    months: 3, book_price: 775, next_level_no: 10 },
  { level_no: 10, name: 'Level 6',  company_name: 'Advance Level 2',    months: 3, book_price: 775, next_level_no: 11 },
  { level_no: 11, name: 'Level 7',  company_name: 'Advance Level 3',    months: 3, book_price: 775, next_level_no: 12 },
  { level_no: 12, name: 'Level 8',  company_name: 'Advance Level 4',    months: 3, book_price: 775, next_level_no: 13 },
  { level_no: 13, name: 'Level 9',  company_name: 'Advance Level 5',    months: 4, book_price: 775, next_level_no: 14 },
  { level_no: 14, name: 'Level 10', company_name: 'Advance Level 6',    months: 4, book_price: 775, next_level_no: 15 },
  { level_no: 15, name: 'Level 11', company_name: 'Advance Level 7',    months: 4, book_price: 775, next_level_no: null }
];

// Quick lookups built at load time
const LEVEL_BY_NAME = {};
const LEVEL_BY_NO   = {};
LEVELS_DATA.forEach(l => {
  LEVEL_BY_NAME[l.name]     = l;
  LEVEL_BY_NO[l.level_no]   = l;
});

// ============================================================
// Low-level sheet helpers (all private, suffix _)
// ============================================================

/**
 * Return the bound Spreadsheet.
 * Set SS_ID in Script Properties to use standalone (testing); leave blank when bound.
 */
function getSpreadsheet_() {
  return onceInRead_('#spreadsheet', () => {
    const id = PropertiesService.getScriptProperties().getProperty('SS_ID');
    return id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
  });
}

/**
 * Return a named sheet; throws a clear error if it doesn't exist.
 */
function getSheet_(name) {
  const sh = getSpreadsheet_().getSheetByName(name);
  if (!sh) throw new Error(`Sheet "${name}" not found. Has the workbook been initialised?`);
  return sh;
}

/** Like getAllRows_ but returns [] when the tab does not exist yet (the newer tabs are created on first use). */
function rowsOrEmpty_(sheetName) {
  if (_readCache_ && _readCache_[sheetName]) return _readCache_[sheetName];
  const sh = getSpreadsheet_().getSheetByName(sheetName);
  return sh ? getAllRows_(sheetName, sh) : [];
}

/**
 * Create the newer tabs (Prospects, Prospect_Payments, Payer_Aliases) and the Events "Type" column
 * if an older workbook does not have them yet. Safe to call any time, never touches existing data.
 */
function ensureExtraTabs_() {
  assertNoReadCache_();
  const ss = getSpreadsheet_();
  const heads = {
    [SH.PROSPECTS]        : ['Prospect_ID','Event_ID','Parent_Name','Child_Name','Mobile','Status','Notes','Created_At','Updated_At','Student_Code'],
    [SH.PROSPECT_PAYMENTS]: ['Adv_ID','Prospect_ID','Date','Amount','Method','Reference','State','Student_Payment_ID','Note','Recorded_By'],
    [SH.PAYER_ALIASES]    : ['Alias_ID','Type','Value','Student_Code','Relation','Created_At','Created_By']
  };
  Object.keys(heads).forEach(name => {
    if (ss.getSheetByName(name)) return;
    const sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, heads[name].length).setValues([heads[name]]);
    sh.getRange(1, 1, 1, heads[name].length).setFontWeight('bold').setBackground('#d0e0f8');
    sh.setFrozenRows(1);
    (TEXT_COLUMNS[name] || []).forEach(L => sh.getRange(`${L}:${L}`).setNumberFormat('@'));
  });
  const ev = ss.getSheetByName(SH.EVENTS);
  if (ev && String(ev.getRange(1, COL.EVENTS.TYPE).getValue() || '').trim() === '') {
    ev.getRange(1, COL.EVENTS.TYPE).setValue('Type').setFontWeight('bold').setBackground('#d0e0f8');
  }
}

/**
 * Read all data rows (skipping header row 1). Returns 2-D array.
 * Returns [] if sheet has only a header.
 * Pass the tab itself as sheet if you already have it (saves looking it up again).
 */
function getAllRows_(sheetName, sheet) {
  // Inside a read-only scope (see withReadCache_) each sheet is read from Google only once.
  if (_readCache_ && _readCache_[sheetName]) return _readCache_[sheetName];
  const sh = sheet || getSheet_(sheetName);
  const rows = normalizeRows_(sheetName, sh.getDataRange().getValues().slice(1));   // one read, then drop the header
  if (_readCache_) _readCache_[sheetName] = rows;
  return rows;
}

/**
 * SPEED: Every Sheets call takes ~0.1 s. Without a cache, building the dashboard re-read the
 * same sheets ~16,000 times (minutes). Wrap READ-ONLY screens in withReadCache_(() => ...):
 * each sheet is then read once and reused. The cache exists only during that one call, and any
 * write while it is active throws, so a stale cache can never reach the money data.
 */
let _readCache_ = null;
function withReadCache_(fn) {
  if (_readCache_) return fn();          // already inside a read-only scope
  _readCache_ = {};
  try { return fn(); } finally { _readCache_ = null; }
}
/** Ask Google for something once per read-only scope. Outside a scope it is asked every time. Keys start with # so they can't be a tab name. */
function onceInRead_(key, fn) {
  if (!_readCache_) return fn();
  if (!(key in _readCache_)) _readCache_[key] = fn();
  return _readCache_[key];
}
function assertNoReadCache_() {
  if (_readCache_) throw new Error('INTERNAL: attempted to write inside a read-only (cached) scope.');
}

/**
 * Google Sheets may auto-convert text like "2026-08" or "2026-08-05" into real
 * Date cells (or "4012345678" into a number) even when we wrote a string.
 * Convert them back to the exact strings the code expects, so every comparison
 * works whether or not the plain-text column format took effect.
 * kind: 'P' = period yyyy-MM, 'D' = date yyyy-MM-dd, 'T' = text.
 */
const NORMALIZE_COLUMNS_ = {
  [SH.STUDENTS]   : { 3: 'D', 6: 'D', 10: 'D' },   // DOB, Admission_Date, Drop_Date
  [SH.CHARGES]    : { 4: 'P', 6: 'D' },    // Period, Due_Date
  [SH.PAYMENTS]   : { 3: 'D', 6: 'T' },    // Date, Reference
  [SH.ADJUSTMENTS]: { 8: 'D' },            // Date
  [SH.EVENTS]     : { 3: 'D' },            // Date
  [SH.PROSPECTS]  : { 5: 'T' },            // Mobile
  [SH.PROSPECT_PAYMENTS]: { 3: 'D', 6: 'T' },   // Date, Reference
  [SH.PAYER_ALIASES]: { 3: 'T' }           // Value
};

function normalizeRows_(sheetName, rows) {
  const spec = NORMALIZE_COLUMNS_[sheetName];
  if (!spec) return rows;
  const tz = onceInRead_('#timezone', () => Session.getScriptTimeZone() || 'Asia/Kolkata');
  rows.forEach(r => {
    Object.keys(spec).forEach(k => {
      const i = Number(k) - 1;
      const v = r[i];
      if (v === '' || v === null || v === undefined) return;
      const kind = spec[k];
      if (v instanceof Date) {
        r[i] = Utilities.formatDate(v, tz, kind === 'P' ? 'yyyy-MM' : 'yyyy-MM-dd');
      } else if (kind === 'T' && typeof v === 'number') {
        r[i] = String(v);
      }
    });
  });
  return rows;
}

/**
 * SPEED: load every tab the dashboard reads in ONE Google call, straight into the read cache.
 * Call it first thing inside withReadCache_. If anything fails, nothing is kept and each tab is read the usual way.
 */
function preloadDashboardTabs_() {
  try {
    const names = [SH.STUDENTS, SH.CHARGES, SH.ALLOCATIONS, SH.ADJUSTMENTS, SH.PAYMENTS, SH.PROSPECT_PAYMENTS, SH.PROSPECTS, SH.EVENTS];
    SpreadsheetApp.flush();   // the Sheets API does not see writes that are still waiting
    const res = Sheets.Spreadsheets.Values.batchGet(getSpreadsheet_().getId(), {
      ranges: names.map(n => `'${n}'`), valueRenderOption: 'UNFORMATTED_VALUE', dateTimeRenderOption: 'SERIAL_NUMBER'
    });
    const loaded = {};
    names.forEach((name, t) => {
      const values = res.valueRanges[t].values || [];   // an empty tab has no values
      const width = values.reduce((w, r) => Math.max(w, r.length), 0);
      const spec = NORMALIZE_COLUMNS_[name] || {};
      const rows = values.slice(1).map(r => Array.from({ length: width }, (_, i) => {
        const v = r[i] === undefined ? '' : r[i];   // Google leaves out blank cells at the end of a row
        const kind = spec[i + 1];
        if (typeof v !== 'number' || v < 10000 || (kind !== 'D' && kind !== 'P')) return v;   // under 10000 is a name like "2026", not a date
        // A real date arrives as the number of days since 1899-12-30.
        return new Date(Date.UTC(1899, 11, 30 + Math.floor(v))).toISOString().slice(0, kind === 'P' ? 7 : 10);
      }));
      loaded[name] = normalizeRows_(name, rows);
    });
    Object.assign(_readCache_, loaded);   // only when every tab worked
  } catch (e) {
    console.warn('Fast load failed, reading tabs one by one: ' + e.message);
  }
}

/**
 * diagnoseFormats(): run once from the editor and send the log to your developer.
 * Shows whether Google kept our text format and what it does to "2026-08".
 */
function diagnoseFormats() {
  assertOwner_('diagnoseFormats');
  const sh = getSheet_(SH.CHARGES);
  Logger.log('Charges!D2 number format: ' + JSON.stringify(sh.getRange('D2').getNumberFormat()));
  Logger.log('Charges!F2 number format: ' + JSON.stringify(sh.getRange('F2').getNumberFormat()));
  const r = sh.getLastRow() + 1;
  sh.appendRow(['DIAG', 'DIAG', 'TUITION', '2026-08', 1, '2026-08-05', 'diag']);
  const v = sh.getRange(r, 4).getValue();
  Logger.log('After appendRow "2026-08": type=' + Object.prototype.toString.call(v) + ' value=' + v +
             ' format=' + JSON.stringify(sh.getRange(r, 4).getNumberFormat()));
  sh.deleteRow(r);
  Logger.log('Diagnostic row removed.');
}

/**
 * Append a single row array to the bottom of a sheet.
 * Returns the 1-based row number that was written.
 */
function appendRow_(sheetName, rowArray) {
  assertNoReadCache_();
  const sh = getSheet_(sheetName);
  sh.appendRow(rowArray);
  return sh.getLastRow();
}

/**
 * Update a specific cell. Used ONLY during commit verification rollback.
 * (Correction of STATUS / DUES_STATE fields only — not for financial data.)
 */
function updateCell_(sheetName, row, col, value) {
  assertNoReadCache_();
  getSheet_(sheetName).getRange(row, col).setValue(value);
}

/**
 * Mark a row VOID on failed commit verification (NEVER delete rows).
 * For Payments: sets Payment_ID to VOID_..., Amount to 0, Method to VOID, Unallocated to 0, Notes to reason.
 * For Allocations: sets Allocation_ID to VOID_..., Payment_ID to VOID, Amount to 0.
 */
function markRowVoid_(sheetName, rowNum, id, reason) {
  assertNoReadCache_();
  const sh = getSheet_(sheetName);
  if (sheetName === SH.PAYMENTS) {
    sh.getRange(rowNum, COL.PAYMENTS.PAYMENT_ID).setValue(`VOID_${id}`);
    sh.getRange(rowNum, COL.PAYMENTS.AMOUNT).setValue(0);
    sh.getRange(rowNum, COL.PAYMENTS.METHOD).setValue('VOID');
    sh.getRange(rowNum, COL.PAYMENTS.UNALLOCATED_AMOUNT).setValue(0);
    sh.getRange(rowNum, COL.PAYMENTS.NOTES).setValue(`VOID: ${reason}`);
  } else if (sheetName === SH.ALLOCATIONS) {
    sh.getRange(rowNum, COL.ALLOCATIONS.ALLOCATION_ID).setValue(`VOID_${id}`);
    sh.getRange(rowNum, COL.ALLOCATIONS.PAYMENT_ID).setValue('VOID');
    sh.getRange(rowNum, COL.ALLOCATIONS.AMOUNT).setValue(0);
  }
}

/**
 * Generate the next sequential ID for a sheet.
 * e.g. nextId_('Charges', 'CHG') → 'CHG-0042'
 * The sequence number = number of existing data rows + 1 (header not counted).
 */
function nextId_(sheetName, prefix) {
  const sh = getSheet_(sheetName);
  const seq = sh.getLastRow(); // row 1 = header, so lastRow = header+data, next seq = lastRow
  return `${prefix}-${String(seq).padStart(4, '0')}`;
}

/**
 * Format a JS Date as 'YYYY-MM-DD'.
 */
function fmtDate_(d) {
  if (!d) return '';
  const dt = (d instanceof Date) ? d : new Date(d);
  return `${dt.getFullYear()}-${pad_(dt.getMonth() + 1)}-${pad_(dt.getDate())}`;
}

/**
 * Format a JS Date as 'YYYY-MM'.
 */
function fmtPeriod_(d) {
  const dt = (d instanceof Date) ? d : new Date(d);
  return `${dt.getFullYear()}-${pad_(dt.getMonth() + 1)}`;
}

/**
 * Parse 'YYYY-MM' → { year, month } (month 1-based).
 */
function parsePeriod_(s) {
  const parts = s.split('-');
  return { year: parseInt(parts[0]), month: parseInt(parts[1]) };
}

/**
 * Add n months to a Date and return a new Date.
 * Day is clamped to the last day of the resulting month.
 */
function addMonths_(d, n) {
  const result = new Date(d.getFullYear(), d.getMonth() + n, 1);
  return result;
}

/**
 * Return the due date for a given period: YYYY-MM-05.
 */
function tuitionDueDate_(periodStr) {
  const { year, month } = parsePeriod_(periodStr);
  return `${periodStr}-${pad_(TUITION_DUE_DAY)}`;
}

/** Zero-pad a number to 2 digits. */
function pad_(n) { return String(n).padStart(2, '0'); }

/**
 * Return the current user's email, or 'SYSTEM'.
 */
function currentUser_() {
  try { return Session.getActiveUser().getEmail() || 'SYSTEM'; } catch (e) { return 'SYSTEM'; }
}

/**
 * Trusted-run flag. The "Anyone" web link runs as the owner's account, so an unknown visitor
 * looks the same as a timer (no active email). Such runs are trusted only after doPost has
 * checked the Telegram secret, or after a real project timer started this run.
 */
let _trustedRun_ = false;

/** True (and marks the run trusted) only if e is the event of one of this project's own timers. */
function trustTimerRun_(e) {
  const uid = (e && typeof e === 'object' && e.triggerUid) ? String(e.triggerUid) : '';
  if (!uid || !ScriptApp.getProjectTriggers().some(t => t.getUniqueId() === uid)) return false;
  _trustedRun_ = true;
  return true;
}

/** True for the owner, or for a Google account the owner listed in Script Property FAMILY_EMAILS (separated by commas). */
function isAllowedEmail_(email, ownerEmail) {
  const family = onceInRead_('#family', () =>
    (PropertiesService.getScriptProperties().getProperty('FAMILY_EMAILS') || '').toLowerCase().split(',').map(x => x.trim()).filter(Boolean));
  return email === ownerEmail || family.indexOf(email) >= 0;
}

/**
 * Verify that the current execution is authorized as the owner (or a family member, see isAllowedEmail_).
 * Access is strictly restricted to OWNER_EMAIL and FAMILY_EMAILS stored in ScriptProperties.
 * Throws ACCESS_DENIED if OWNER_EMAIL is missing or caller does not match.
 * Inside a read-only scope OWNER_EMAIL and the two emails are looked up once, but the decision is made fresh on every call.
 *
 * @param {string} [actionName] - Name of the action being guarded (for logging).
 * @return {string} - The verified owner email.
 */
function assertOwner_(actionName) {
  const ownerEmail = onceInRead_('#owner', () =>
    (PropertiesService.getScriptProperties().getProperty('OWNER_EMAIL') || '').trim().toLowerCase());

  if (!ownerEmail) {
    throw new Error(
      `ACCESS_DENIED: OWNER_EMAIL is not configured in Script Properties. Action "${actionName || 'write'}" blocked.`
    );
  }

  let activeEmail = '';
  try {
    activeEmail = onceInRead_('#active', () => (Session.getActiveUser().getEmail() || '').trim().toLowerCase());
  } catch (e) {
    activeEmail = '';
  }

  // 1. If activeEmail is available (Web App visitor or user in GAS editor), it MUST be an allowed one.
  if (activeEmail) {
    if (!isAllowedEmail_(activeEmail, ownerEmail)) {
      throw new Error(
        `ACCESS_DENIED: Caller "${activeEmail}" is not authorized for "${actionName || 'write'}".`
      );
    }
    return activeEmail;
  }

  // 2. If activeEmail is empty (e.g. time-driven triggers such as generateMonthlyCharges or backupSheet):
  // Verify that the effective user (script deployer / owner) matches ownerEmail.
  let effectiveEmail = '';
  try {
    effectiveEmail = onceInRead_('#effective', () => (Session.getEffectiveUser().getEmail() || '').trim().toLowerCase());
  } catch (e) {
    effectiveEmail = '';
  }
  if (_trustedRun_ && effectiveEmail && effectiveEmail === ownerEmail) {
    return effectiveEmail;
  }

  // 3. Otherwise (unauthenticated visitor or mismatched effective user), deny access.
  throw new Error(
    `ACCESS_DENIED: Unauthenticated caller cannot execute "${actionName || 'write'}".`
  );
}

/**
 * Validate that a value is a positive integer (INR whole rupees).
 * Throws if not.
 */
function assertPositiveInt_(val, fieldName) {
  if (typeof val !== 'number' || !Number.isInteger(val) || val <= 0) {
    throw new Error(`${fieldName} must be a positive integer. Got: ${JSON.stringify(val)}`);
  }
}

/**
 * Validate a YYYY-MM string. Throws if invalid.
 */
function assertValidPeriod_(s) {
  if (!/^\d{4}-\d{2}$/.test(s)) throw new Error(`Invalid period "${s}". Expected YYYY-MM.`);
  const { year, month } = parsePeriod_(s);
  if (month < 1 || month > 12) throw new Error(`Invalid month in period "${s}".`);
}

/**
 * Validate a YYYY-MM-DD string. Throws if invalid.
 */
function assertValidDate_(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new Error(`Invalid date "${s}". Expected YYYY-MM-DD.`);
  const [y, m, d] = s.split('-').map(Number);
  // A day that does not exist (like 2026-02-30) rolls over to another date, so it no longer matches.
  if (new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10) !== s) throw new Error(`Invalid date "${s}". That day does not exist.`);
}

// ============================================================
// Re-entrant script lock (PATCH). Writers call each other (e.g. every write
// calls writeAudit_ while holding the lock). Depth counter is per execution.
// ============================================================
let _lockDepth_ = 0;
function lockWait_(lock, ms) { if (_lockDepth_ === 0) lock.waitLock(ms); _lockDepth_++; }
function lockRelease_(lock)  {
  if (_lockDepth_ > 0) _lockDepth_--;
  if (_lockDepth_ > 0) return;
  try { SpreadsheetApp.flush(); } finally { lock.releaseLock(); }   // save first, so the next person reads the new rows
}

// Columns that must stay plain text: Google Sheets turns strings like
// "2026-10-05" or "2026-10" into real dates, which breaks every string comparison.
const TEXT_COLUMNS = {
  [SH.STUDENTS]   : ['C', 'F', 'J'],   // DOB, Admission_Date, Drop_Date
  [SH.CHARGES]    : ['D', 'F'],   // Period, Due_Date
  [SH.PAYMENTS]   : ['C', 'F'],   // Date, Reference
  [SH.ADJUSTMENTS]: ['H'],        // Date
  [SH.EVENTS]     : ['C'],        // Date
  [SH.PROSPECTS]  : ['E'],        // Mobile
  [SH.PROSPECT_PAYMENTS]: ['C', 'F'],   // Date, Reference
  [SH.PAYER_ALIASES]: ['C']       // Value
};

/**
 * Format a human-readable label for a charge.
 * Labels: "Registration kit", "Book – Jr1", "Tuition – Oct 2026", "Event – <name>"
 */
function formatChargeLabel_(c) {
  if (!c) return '';
  const type = c.type || (Array.isArray(c) ? c[COL.CHARGES.TYPE - 1] : '');
  const period = c.period || (Array.isArray(c) ? String(c[COL.CHARGES.PERIOD - 1]) : '');

  if (type === CHARGE_TYPE.KIT) return 'Registration kit';
  if (type === CHARGE_TYPE.BOOK) return `Book – ${period || ''}`.trim();
  if (type === CHARGE_TYPE.TUITION) {
    if (period && period.includes('-')) {
      const parts = period.split('-');
      const y = parts[0];
      const m = parseInt(parts[1], 10);
      const monthNames = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
      const mName = monthNames[m - 1] || m;
      return `Tuition – ${mName} ${y}`;
    }
    return `Tuition – ${period}`;
  }
  if (type === CHARGE_TYPE.EVENT) return `Event – ${period || 'Event'}`;
  return `${type || 'Charge'} – ${period || ''}`.trim();
}

// ============================================================
// Sheet initialisation (run once when creating the workbook)
// ============================================================

/**
 * initWorkbook(): Create all 9 tabs with headers, seed Levels data,
 * and protect structural rows/columns.
 * IDEMPOTENT: safe to run again; skips existing sheets.
 */
function initWorkbook() {
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('OWNER_EMAIL')) {
    const deployer = (Session.getEffectiveUser().getEmail() || '').trim();
    const active = (Session.getActiveUser().getEmail() || '').trim();
    if (deployer && active && deployer.toLowerCase() === active.toLowerCase()) {
      props.setProperty('OWNER_EMAIL', deployer);
      Logger.log(`Auto-configured OWNER_EMAIL: ${deployer}`);
    }
  }
  assertOwner_('initWorkbook');

  const ss = getSpreadsheet_();

  const headers = {
    [SH.STUDENTS]         : ['Student_Code','Full_Name','DOB','Batch','Instructor',
                              'Admission_Date','Start_Level','Current_Level','Status',
                              'Drop_Date','Dues_State','Monthly_Fee'],
    [SH.LEVELS]           : ['Level_No','Name','Company_Name','Months','Book_Price','Next_Level_No'],
    [SH.CHARGES]          : ['Charge_ID','Student_Code','Type','Period','Amount','Due_Date','Source'],
    [SH.PAYMENTS]         : ['Payment_ID','Student_Code','Date','Amount','Method','Reference',
                              'Unallocated_Amount','Recorded_By','Notes'],
    [SH.ALLOCATIONS]      : ['Allocation_ID','Payment_ID','Charge_ID','Amount'],
    [SH.ADJUSTMENTS]      : ['Adjustment_ID','Student_Code','Charge_ID','Type','Amount',
                              'Reason','Approved_By','Date'],
    [SH.AUDIT_LOG]        : ['Change_ID','Timestamp','User','Action','Record_ID',
                              'Previous_Value','New_Value','Reason'],
    [SH.EVENTS]           : ['Event_ID','Name','Date','Amount','Created_At','Created_By','Type'],
    [SH.EVENT_ATTENDANCE] : ['Attendance_ID','Event_ID','Student_Code','Charge_ID','Status','Updated_At','Updated_By'],
    [SH.PROSPECTS]        : ['Prospect_ID','Event_ID','Parent_Name','Child_Name','Mobile','Status','Notes','Created_At','Updated_At','Student_Code'],
    [SH.PROSPECT_PAYMENTS]: ['Adv_ID','Prospect_ID','Date','Amount','Method','Reference','State','Student_Payment_ID','Note','Recorded_By'],
    [SH.PAYER_ALIASES]    : ['Alias_ID','Type','Value','Student_Code','Relation','Created_At','Created_By']
  };

  Object.entries(headers).forEach(([name, cols]) => {
    let sh = ss.getSheetByName(name);
    if (!sh) {
      sh = ss.insertSheet(name);
      sh.getRange(1, 1, 1, cols.length).setValues([cols]);
      sh.getRange(1, 1, 1, cols.length)
        .setFontWeight('bold')
        .setBackground('#d0e0f8');
      sh.setFrozenRows(1);
      Logger.log(`Created sheet: ${name}`);
    } else {
      Logger.log(`Sheet already exists, skipping: ${name}`);
    }
  });

  // Force plain-text format on date/period/reference columns (idempotent)
  Object.entries(TEXT_COLUMNS).forEach(([name, letters]) => {
    const s = ss.getSheetByName(name);
    if (s) {
      letters.forEach(L => s.getRange(`${L}:${L}`).setNumberFormat('@'));
    }
  });

  // Seed Levels data (idempotent: only if Levels sheet is empty)
  const levSheet = ss.getSheetByName(SH.LEVELS);
  if (levSheet && levSheet.getLastRow() < 2) {
    const rows = LEVELS_DATA.map(l =>
      [l.level_no, l.name, l.company_name, l.months, l.book_price, l.next_level_no || '']
    );
    levSheet.getRange(2, 1, rows.length, 6).setValues(rows);
    Logger.log(`Seeded ${rows.length} level rows.`);
  }

  Logger.log('initWorkbook() complete.');
}

/**
 * resetTestData(): wipes all data rows (keeps headers and Levels) so the test
 * suite can be run again on a clean sheet. SAFETY: refuses to run if any student
 * code does not start with "TST", so it can never erase real data.
 */
function resetTestData() {
  assertOwner_('resetTestData');
  const students = getAllRows_(SH.STUDENTS);
  const real = students.filter(r => !String(r[COL.STUDENTS.STUDENT_CODE - 1]).startsWith('TST'));
  if (real.length > 0) {
    throw new Error('REFUSED: found ' + real.length + ' student(s) whose code does not start with TST. resetTestData only works on test data.');
  }
  [SH.STUDENTS, SH.CHARGES, SH.PAYMENTS, SH.ALLOCATIONS, SH.ADJUSTMENTS, SH.AUDIT_LOG, SH.EVENTS, SH.EVENT_ATTENDANCE,
   SH.PROSPECTS, SH.PROSPECT_PAYMENTS, SH.PAYER_ALIASES].forEach(name => {
    const sh = getSpreadsheet_().getSheetByName(name);   // the newer tabs may not exist yet
    if (sh) {
      const last = sh.getLastRow();
      if (last >= 2) sh.deleteRows(2, last - 1);
    }
  });
  PropertiesService.getScriptProperties().getKeys()
    .filter(k => k.indexOf('TOKEN_') === 0 || k.indexOf('token') === 0)
    .forEach(k => PropertiesService.getScriptProperties().deleteProperty(k));
  Logger.log('resetTestData(): all test rows removed.');
}