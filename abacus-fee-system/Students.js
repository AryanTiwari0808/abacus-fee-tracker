// ============================================================
// Students.gs — Student CRUD: findStudent, addStudent, markDropped.
// ============================================================

// ── Internal helpers ────────────────────────────────────────

/**
 * Devanagari transliteration table for Marathi / Hindi names.
 * Maps consonants, vowels, and matras to Latin phonetic equivalents.
 */
const DEVANAGARI_TRANSLIT_TABLE_ = {
  'अ':'a', 'आ':'a', 'इ':'i', 'ई':'i', 'उ':'u', 'ऊ':'u', 'ऋ':'ru', 'ए':'e', 'ऐ':'ai', 'ओ':'o', 'औ':'au', 'अं':'an',
  'क':'k', 'ख':'kh', 'ग':'g', 'घ':'gh', 'ङ':'ng',
  'च':'ch', 'छ':'chh', 'ज':'j', 'झ':'jh', 'ञ':'ny',
  'ट':'t', 'ठ':'th', 'ड':'d', 'ढ':'dh', 'ण':'n',
  'त':'t', 'थ':'th', 'द':'d', 'ध':'dh', 'न':'n',
  'प':'p', 'फ':'ph', 'ब':'b', 'भ':'bh', 'म':'m',
  'य':'y', 'र':'r', 'ल':'l', 'व':'v', 'श':'sh', 'ष':'sh', 'स':'s', 'ह':'h', 'ळ':'l',
  'ा':'a', 'ि':'i', 'ी':'i', 'ु':'u', 'ू':'u', 'ृ':'ru', 'े':'e', 'ै':'ai', 'ो':'o', 'ौ':'au', 'ं':'n', '्':''
};

/**
 * Transliterate a Devanagari string to Latin.
 * Handles schwa deletion at word ends and before spaces.
 */
function transliterateDevanagari_(str) {
  if (!str) return '';
  const consonants = new Set(['क','ख','ग','घ','ङ','च','छ','ज','झ','ञ','ट','ठ','ड','ढ','ण','त','थ','द','ध','न','प','फ','ब','भ','म','य','र','ल','व','श','ष','स','ह','ळ']);
  const matras = new Set(['ा','ि','ी','ु','ू','ृ','े','ै','ो','ौ','ं','्']);

  const chars = Array.from(String(str));
  const res = [];
  let i = 0;
  while (i < chars.length) {
    const c = chars[i];
    if (consonants.has(c)) {
      let lat = DEVANAGARI_TRANSLIT_TABLE_[c] || '';
      if (i + 1 < chars.length && matras.has(chars[i + 1])) {
        const nextC = chars[i + 1];
        i++;
        if (nextC !== '्') {
          lat += (nextC === 'ं' ? 'a' : '') + (DEVANAGARI_TRANSLIT_TABLE_[nextC] || '');   // सं = san
        }
      } else {
        // Inherent vowel 'a' if followed by consonant
        if (i + 1 < chars.length && chars[i + 1] !== ' ' && chars[i + 1] !== '\t' && consonants.has(chars[i + 1])) {
          lat += 'a';
        }
      }
      res.push(lat);
    } else {
      res.push(c === 'ं' && chars[i + 1] === 'ह' ? 'ng' : (DEVANAGARI_TRANSLIT_TABLE_[c] || c));   // सिंह = singh
    }
    i++;
  }
  return res.join('');
}

/**
 * Normalize a string for fuzzy matching:
 * Transliterates Devanagari to Latin if present, lower-cases,
 * collapses whitespace, and trims.
 */
function normalizeName_(s) {
  if (!s) return '';
  let str = String(s);
  if (/[\u0900-\u097F]/.test(str)) {
    str = transliterateDevanagari_(str);
  }
  return str.toLowerCase().replace(/\s+/g, ' ').trim();
}

/**
 * Find a student row by Student_Code. Returns the row array or null.
 */
function getStudentRow_(studentCode) {
  const rows = getAllRows_(SH.STUDENTS);
  return rows.find(r => r[COL.STUDENTS.STUDENT_CODE - 1] === studentCode) || null;
}

/**
 * Return the 1-based sheet row number for a Student_Code (null if not found).
 */
function getStudentSheetRow_(studentCode) {
  const sh = getSheet_(SH.STUDENTS);
  const last = sh.getLastRow();
  if (last < 2) return null;
  const codes = sh.getRange(2, COL.STUDENTS.STUDENT_CODE, last - 1, 1).getValues().flat();
  const idx = codes.indexOf(studentCode);
  return idx === -1 ? null : idx + 2; // +2: 1-based + skip header
}

/**
 * Return a student object from a raw row array.
 */
function rowToStudent_(row) {
  const C = COL.STUDENTS;
  return {
    student_code   : row[C.STUDENT_CODE   - 1],
    full_name      : row[C.FULL_NAME      - 1],
    dob            : row[C.DOB            - 1],
    batch          : row[C.BATCH          - 1],
    instructor     : row[C.INSTRUCTOR     - 1],
    admission_date : fmtDate_(row[C.ADMISSION_DATE - 1]),
    start_level    : row[C.START_LEVEL    - 1],
    current_level  : row[C.CURRENT_LEVEL  - 1],
    status         : row[C.STATUS         - 1],
    drop_date      : row[C.DROP_DATE      - 1] ? fmtDate_(row[C.DROP_DATE - 1]) : '',
    dues_state     : row[C.DUES_STATE     - 1] || ''
  };
}

// ── Public API ───────────────────────────────────────────────

/**
 * findStudent(query)
 *
 * Fuzzy search on Full_Name (Latin and Devanagari, token and substring).
 * Returns an array of student objects.
 *  - 0 results → student not found
 *  - 1 result  → unambiguous match
 *  - 2+ results → caller must ask the owner to disambiguate
 *
 * @param  {string} query - Partial or full name, any script.
 * @return {Object[]}     - Array of student objects.
 */
function findStudent(query) {
  assertOwner_('findStudent');
  if (!query || String(query).trim() === '') throw new Error('findStudent: query must not be empty.');
  const qNorm = normalizeName_(query);
  const qTokens = qNorm.split(' ').filter(Boolean);
  const rows = getAllRows_(SH.STUDENTS);

  return rows
    .filter(r => {
      const rawName = String(r[COL.STUDENTS.FULL_NAME - 1]);
      const normName = normalizeName_(rawName);

      // Direct substring match (raw or normalized)
      if (rawName.includes(query) || normName.includes(qNorm)) return true;

      // Token-based matching: all words in query must appear in student's name
      if (qTokens.length > 0 && qTokens.every(tok => normName.includes(tok))) return true;

      return false;
    })
    .map(rowToStudent_);
}

/**
 * previewAddStudent(p)
 *
 * Previews adding a student:
 *  - Validates fields (student_code, full_name, admission_date, start_level).
 *  - Checks for duplicate Student_Code (throws if exists).
 *  - Checks for similar existing student names (returns warning if found).
 *  - Calculates joining fees: "Registration kit ₹2,750 + Book ₹775 = ₹3,525; tuition starts next month".
 *
 * @param {Object} p
 * @return {Object} preview
 */
function previewAddStudent(p) {
  assertOwner_('previewAddStudent');
  p.student_code = String(p.student_code || '').trim();
  if (!p.full_name)    throw new Error('full_name is required.');
  if (!p.admission_date) throw new Error('admission_date is required.');
  assertValidDate_(p.admission_date);
  if (!START_LEVELS.includes(p.start_level)) {
    throw new Error(`start_level must be one of: ${START_LEVELS.join(', ')}. Got: "${p.start_level}"`);
  }

  // Duplicate code check (a blank code is fine: the app assigns a temporary one)
  if (p.student_code && getStudentRow_(p.student_code)) {
    throw new Error(`DUPLICATE_STUDENT_CODE: Student "${p.student_code}" already exists.`);
  }

  // Similar name check
  const allStudents = getAllRows_(SH.STUDENTS).map(rowToStudent_);
  const normNew = normalizeName_(p.full_name);
  const newTokens = normNew.split(' ').filter(Boolean);

  const similar = allStudents.filter(s => {
    const normExisting = normalizeName_(s.full_name);
    if (normExisting === normNew) return true;
    const existingTokens = normExisting.split(' ').filter(Boolean);
    const overlap = newTokens.filter(t => existingTokens.includes(t));
    return (newTokens.length === 1 && overlap.length === 1) || overlap.length >= 2;
  });

  const warnings = [];
  if (similar.length > 0) {
    warnings.push(
      `Similar student name(s) already exist: ${similar.map(s => `${s.full_name} (${s.student_code})`).join(', ')}. Please verify this is a new student.`
    );
  }

  const reviewText = `Registration kit ₹2,750 + Book ₹775 = ₹3,525; tuition starts next month.` +
    (p.student_code ? '' : ' No company ID yet: a temporary ID is assigned and you can set the real one later.');

  return {
    student_code     : p.student_code,
    code_auto        : !p.student_code,
    full_name        : p.full_name,
    batch            : p.batch || '',
    instructor       : p.instructor || '',
    admission_date   : p.admission_date,
    start_level      : p.start_level,
    kit_fee          : FEE.KIT,
    book_fee         : FEE.BOOK,
    total_joining_due: FEE.KIT + FEE.BOOK,
    review_text      : reviewText,
    warnings,
    similar_students : similar.map(s => ({ student_code: s.student_code, full_name: s.full_name }))
  };
}

/** Next free temporary code: NEW001, NEW002, ... */
function nextTempStudentCode_() {
  let max = 0;
  getAllRows_(SH.STUDENTS).forEach(r => {
    const m = String(r[COL.STUDENTS.STUDENT_CODE - 1]).match(/^NEW(\d+)$/);
    if (m) max = Math.max(max, Number(m[1]));
  });
  return 'NEW' + String(max + 1).padStart(3, '0');
}

/**
 * setStudentCode(oldCode, newCode, approvedBy)
 *
 * Replaces a temporary code (NEWnnn) with the real company ID everywhere it is used.
 * Only temporary codes can be changed, so real company IDs are never rewritten by accident.
 */
function setStudentCode(oldCode, newCode, approvedBy) {
  assertOwner_('setStudentCode');
  newCode = String(newCode || '').trim();
  if (!/^NEW\d+$/.test(String(oldCode))) throw new Error('Only a temporary ID (NEW001, NEW002 ...) can be replaced.');
  if (!newCode) throw new Error('Enter the company ID.');
  if (newCode.length > 30) throw new Error('That ID is too long.');
  if (!getStudentRow_(oldCode)) throw new Error(`Student "${oldCode}" not found.`);
  if (getStudentRow_(newCode)) throw new Error(`The ID "${newCode}" is already used by ${rowToStudent_(getStudentRow_(newCode)).full_name}.`);
  const lock = LockService.getScriptLock();
  try {
    lockWait_(lock, 10000);
    const targets = [
      [SH.STUDENTS, COL.STUDENTS.STUDENT_CODE], [SH.CHARGES, COL.CHARGES.STUDENT_CODE],
      [SH.PAYMENTS, COL.PAYMENTS.STUDENT_CODE], [SH.ADJUSTMENTS, COL.ADJUSTMENTS.STUDENT_CODE],
      [SH.EVENT_ATTENDANCE, COL.EVENT_ATTENDANCE.STUDENT_CODE]
    ];
    // newer tabs exist only after the parent-round / screenshot features are first used
    [[SH.PROSPECTS, COL.PROSPECTS.STUDENT_CODE], [SH.PAYER_ALIASES, COL.PAYER_ALIASES.STUDENT_CODE], [SH_ENTRIES_, COMP_COL_.STUDENT_CODE]]
      .forEach(x => { if (x[1] && getSpreadsheet_().getSheetByName(x[0])) targets.push(x); });
    let changed = 0;
    targets.forEach(t => {
      const sh = getSheet_(t[0]);
      const last = sh.getLastRow();
      if (last < 2) return;
      const rng = sh.getRange(2, t[1], last - 1, 1);
      const vals = rng.getValues();
      let hit = false;
      const out = vals.map(r => { if (String(r[0]) === oldCode) { hit = true; changed++; return [newCode]; } return r; });
      if (hit) rng.setValues(out);
    });
    writeAudit_('SET_STUDENT_CODE', newCode, { student_code: oldCode }, { student_code: newCode, rows: changed }, '', approvedBy || currentUser_());
    return { old_code: oldCode, new_code: newCode, rows_updated: changed };
  } finally {
    lockRelease_(lock);
  }
}

/**
 * addStudent(params)
 *
 * Creates the student row, a KIT charge (Rs 2,750) and a BOOK charge (Rs 775),
 * both due on admission_date.
 * NO tuition is generated for the joining month (generateMonthlyCharges skips it).
 *
 * @param {Object} p
 * @param {string} [p.student_code]  - Company ID (primary key). Blank = temporary NEWnnn code.
 * @param {string} p.full_name       - Full name (Latin or Devanagari).
 * @param {string} [p.dob]           - Date of birth YYYY-MM-DD (optional).
 * @param {string} [p.batch]         - Batch label (optional).
 * @param {string} [p.instructor]    - Instructor name (optional).
 * @param {string} p.admission_date  - YYYY-MM-DD.
 * @param {string} p.start_level     - Any level name (Jr1 ... Level 11).
 * @param {string} [p.user]          - Recorded by (defaults to current user).
 * @return {Object} - { student_code, kit_charge_id, book_charge_id }
 */
function addStudent(p) {
  assertOwner_('addStudent');

  // ── Validation ── (student_code is optional: a temporary NEWnnn code is assigned)
  p.student_code = String(p.student_code || '').trim();
  if (!p.full_name)    throw new Error('full_name is required.');
  if (!p.admission_date) throw new Error('admission_date is required.');
  assertValidDate_(p.admission_date);
  if (!START_LEVELS.includes(p.start_level)) {
    throw new Error(`start_level must be one of: ${START_LEVELS.join(', ')}. Got: "${p.start_level}"`);
  }

  // Duplicate check
  if (p.student_code && getStudentRow_(p.student_code)) {
    throw new Error(`Student "${p.student_code}" already exists.`);
  }

  const user = p.user || currentUser_();
  const lock = LockService.getScriptLock();
  try {
    lockWait_(lock, 10000);
    // Two people may add the same child at the same time
    const same = getAllRows_(SH.STUDENTS).map(rowToStudent_).find(s => s.status !== STUDENT_STATUS.DROPPED &&
      normalizeName_(s.full_name) === normalizeName_(p.full_name) && s.admission_date === p.admission_date);
    if (same) throw new Error(`${same.full_name} was already added with the same joining date (${same.student_code}).`);
    if (!p.student_code) p.student_code = nextTempStudentCode_();

    // ── Student row ──
    appendRow_(SH.STUDENTS, [
      p.student_code,
      p.full_name,
      p.dob || '',
      p.batch || '',
      p.instructor || '',
      p.admission_date,
      p.start_level,
      p.start_level,   // Current_Level = Start_Level at admission
      STUDENT_STATUS.ACTIVE,
      '',               // Drop_Date
      ''                // Dues_State
    ]);

    // ── KIT charge ──
    const kitId = nextId_(SH.CHARGES, 'CHG');
    appendRow_(SH.CHARGES, [
      kitId, p.student_code, CHARGE_TYPE.KIT,
      p.start_level, FEE.KIT, p.admission_date, SOURCE.ADMISSION
    ]);

    // ── BOOK charge ──
    const bookId = nextId_(SH.CHARGES, 'CHG');
    appendRow_(SH.CHARGES, [
      bookId, p.student_code, CHARGE_TYPE.BOOK,
      p.start_level, FEE.BOOK, p.admission_date, SOURCE.ADMISSION
    ]);

    writeAudit_('ADD_STUDENT', p.student_code, null,
      { full_name: p.full_name, start_level: p.start_level,
        kit_charge: kitId, book_charge: bookId }, '', user);

    return { student_code: p.student_code, kit_charge_id: kitId, book_charge_id: bookId };

  } finally {
    lockRelease_(lock);
  }
}

/**
 * markDropped(studentCode, dropDate, approvedBy)
 *
 * Sets Status → DROPPED, records Drop_Date.
 * Sets Dues_State = OPEN if outstanding > 0, else CLEARED.
 * No new charges will be generated after the drop month
 * (generateMonthlyCharges skips DROPPED students).
 *
 * @param {string} studentCode
 * @param {string} dropDate    - YYYY-MM-DD
 * @param {string} approvedBy  - Approver name or email
 * @return {Object} - { dues_state, outstanding }
 */
function markDropped(studentCode, dropDate, approvedBy) {
  assertOwner_('markDropped');
  assertValidDate_(dropDate);
  if (!approvedBy) throw new Error('approvedBy is required for markDropped.');

  const lock = LockService.getScriptLock();
  try {
    lockWait_(lock, 10000);

    // Read only after the lock: a payment or discount saved a moment ago must be seen.
    const row = getStudentRow_(studentCode);
    if (!row) throw new Error(`Student "${studentCode}" not found.`);
    const student = rowToStudent_(row);
    if (student.status === STUDENT_STATUS.DROPPED) {
      throw new Error(`Student "${studentCode}" is already DROPPED.`);
    }

    const dropMonth = dropDate.substring(0, 7);
    const studentCharges = getChargesForStudent_(studentCode);

    // 1. Block if student has any payments on charges after drop month
    const paidPostDrop = studentCharges.filter(c =>
      /^\d{4}-\d{2}$/.test(c.period) && c.period > dropMonth && c.allocated > 0
    );
    if (paidPostDrop.length > 0) {
      throw new Error(
        `CANNOT_DROP_WITH_PAYMENTS: Student "${studentCode}" has payments on charges after drop month ${dropMonth} ` +
        `(${paidPostDrop.map(c => c.period).join(', ')}). ` +
        `Owner confirmation required on refund or adjustment before dropping.`
      );
    }

    // 2. Identify unpaid charges after drop month that must be cancelled (never deleted)
    const unpaidPostDrop = studentCharges.filter(c =>
      /^\d{4}-\d{2}$/.test(c.period) && c.period > dropMonth && c.outstanding > 0
    );

    // Cancel unpaid post-drop charges through approved Adjustments entries
    unpaidPostDrop.forEach(c => {
      const adjId = nextId_(SH.ADJUSTMENTS, 'ADJ');
      appendRow_(SH.ADJUSTMENTS, [
        adjId,
        studentCode,
        c.charge_id,
        ADJUSTMENT_TYPE.CANCELLED,
        c.outstanding,
        `Backdated drop to ${dropDate}: cancelled post-drop charge for ${c.period}`,
        approvedBy,
        fmtDate_(new Date())
      ]);
      writeAudit_('CANCEL_CHARGE', studentCode,
        { charge_id: c.charge_id, period: c.period, amount: c.outstanding },
        { adjustment_id: adjId, status: 'CANCELLED' },
        `Backdated drop cancellation`, approvedBy);
    });

    const outstanding = getOutstanding_(studentCode);
    const duesState = outstanding > 0 ? DUES_STATE.OPEN : DUES_STATE.CLEARED;

    const shRow = getStudentSheetRow_(studentCode);
    if (!shRow) throw new Error(`Could not locate row for student ${studentCode}.`);
    updateCell_(SH.STUDENTS, shRow, COL.STUDENTS.STATUS,     STUDENT_STATUS.DROPPED);
    updateCell_(SH.STUDENTS, shRow, COL.STUDENTS.DROP_DATE,  dropDate);
    updateCell_(SH.STUDENTS, shRow, COL.STUDENTS.DUES_STATE, duesState);

    writeAudit_('MARK_DROPPED', studentCode,
      { status: student.status },
      { status: STUDENT_STATUS.DROPPED, drop_date: dropDate, dues_state: duesState, cancelled_charges: unpaidPostDrop.length },
      '', approvedBy);

    return { dues_state: duesState, outstanding, cancelled_charges: unpaidPostDrop.length };
  } finally {
    lockRelease_(lock);
  }
}