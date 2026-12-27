// ============================================================
// Competitions.gs — Opt-in events such as the district-level competition.
//
// Unlike the annual event (everyone is charged, then some are marked "not enrolled"), here NOBODY is
// charged until the owner enters them. Each entered student has a category (Beginner, Jr1..Jr4, Level 1..)
// that may differ from their current level, and a fee = participation fee + practice paper fee.
//
// Books: one EVENT charge per entered student (Period = event name, due on the event date). Taking a student
// out, or changing the fee, cancels that charge with a CANCELLED adjustment and (for a change) adds a new one.
// Nothing is edited or deleted. A student who already paid is never touched (refund is the owner's call).
// New tab: Event_Entries. Events gets two extra columns: Participation_Fee, Paper_Fee.
// ============================================================

const SH_ENTRIES_ = 'Event_Entries';
const COMP_COL_ = { ENTRY_ID: 1, EVENT_ID: 2, STUDENT_CODE: 3, CATEGORY: 4, PARTICIPATION: 5, PAPER: 6, TOTAL: 7, CHARGE_ID: 8, STATUS: 9, CREATED_AT: 10, CREATED_BY: 11 };
const COMP_HEADERS_ = ['Entry_ID', 'Event_ID', 'Student_Code', 'Category', 'Participation_Fee', 'Paper_Fee', 'Total', 'Charge_ID', 'Status', 'Created_At', 'Created_By'];
const COMP_EVENT_COL_ = { PARTICIPATION: 8, PAPER: 9 };      // extra columns on the Events tab
const COMP_TYPE_ = 'COMPETITION';

function compCategories_() { return ['Beginner'].concat(START_LEVELS); }

/** "beginner", "jr lv 3", "level 2" -> canonical category or ''. */
function normalizeCategory_(v) {
  const t = String(v || '').trim();
  if (/^beg\w{2,7}r$/i.test(t)) return 'Beginner';
  return normalizeLevelName_(t);
}

function ensureCompetitionTabs_() {
  assertNoReadCache_();
  const ss = getSpreadsheet_();
  if (!ss.getSheetByName(SH_ENTRIES_)) {
    const sh = ss.insertSheet(SH_ENTRIES_);
    sh.getRange(1, 1, 1, COMP_HEADERS_.length).setValues([COMP_HEADERS_]).setFontWeight('bold').setBackground('#d0e0f8');
    sh.setFrozenRows(1);
  }
  const ev = ss.getSheetByName(SH.EVENTS);
  if (ev) {
    if (String(ev.getRange(1, COMP_EVENT_COL_.PARTICIPATION).getValue() || '').trim() === '') ev.getRange(1, COMP_EVENT_COL_.PARTICIPATION).setValue('Participation_Fee').setFontWeight('bold').setBackground('#d0e0f8');
    if (String(ev.getRange(1, COMP_EVENT_COL_.PAPER).getValue() || '').trim() === '') ev.getRange(1, COMP_EVENT_COL_.PAPER).setValue('Paper_Fee').setFontWeight('bold').setBackground('#d0e0f8');
  }
}

// ── Reading ──────────────────────────────────────────────────

function compEventRow_(eventId) {
  const r = getAllRows_(SH.EVENTS).find(x => x[COL.EVENTS.EVENT_ID - 1] === eventId);
  if (!r) throw new Error('Event "' + eventId + '" not found.');
  if (String(r[COL.EVENTS.TYPE - 1] || '').toUpperCase() !== COMP_TYPE_) throw new Error('"' + r[COL.EVENTS.NAME - 1] + '" is not a competition.');
  const part = Number(r[COMP_EVENT_COL_.PARTICIPATION - 1] || 0), paper = Number(r[COMP_EVENT_COL_.PAPER - 1] || 0);
  return { event_id: eventId, name: String(r[COL.EVENTS.NAME - 1]), date: fmtDate_(r[COL.EVENTS.DATE - 1]), total: Number(r[COL.EVENTS.AMOUNT - 1]), participation: part, paper: paper };
}

function getCompetitionList() {
  assertOwner_('getCompetitionList');
  return getAllRows_(SH.EVENTS).filter(r => String(r[COL.EVENTS.TYPE - 1] || '').toUpperCase() === COMP_TYPE_).map(r => ({
    event_id: r[COL.EVENTS.EVENT_ID - 1], name: String(r[COL.EVENTS.NAME - 1]), date: fmtDate_(r[COL.EVENTS.DATE - 1]), total: Number(r[COL.EVENTS.AMOUNT - 1])
  }));
}

/** paid / cancelled per charge (voided rows ignored) */
function compMoney_() {
  const alloc = {}, cancelled = {};
  getAllRows_(SH.ALLOCATIONS).forEach(r => {
    if (String(r[COL.ALLOCATIONS.ALLOCATION_ID - 1]).indexOf('VOID') === 0) return;
    const k = r[COL.ALLOCATIONS.CHARGE_ID - 1]; alloc[k] = (alloc[k] || 0) + Number(r[COL.ALLOCATIONS.AMOUNT - 1] || 0);
  });
  getAllRows_(SH.ADJUSTMENTS).forEach(r => {
    if (String(r[COL.ADJUSTMENTS.ADJUSTMENT_ID - 1]).indexOf('VOID') === 0) return;
    if (r[COL.ADJUSTMENTS.TYPE - 1] !== ADJUSTMENT_TYPE.CANCELLED) return;
    const k = r[COL.ADJUSTMENTS.CHARGE_ID - 1]; cancelled[k] = (cancelled[k] || 0) + Number(r[COL.ADJUSTMENTS.AMOUNT - 1] || 0);
  });
  return { alloc, cancelled };
}

function compEntries_(eventId) {
  const E = COMP_COL_;
  const names = {}, levels = {};
  getAllRows_(SH.STUDENTS).forEach(r => { names[r[COL.STUDENTS.STUDENT_CODE - 1]] = String(r[COL.STUDENTS.FULL_NAME - 1]); levels[r[COL.STUDENTS.STUDENT_CODE - 1]] = String(r[COL.STUDENTS.CURRENT_LEVEL - 1] || ''); });
  const chargeAmt = {};
  getAllRows_(SH.CHARGES).forEach(r => { chargeAmt[r[COL.CHARGES.CHARGE_ID - 1]] = Number(r[COL.CHARGES.AMOUNT - 1]); });
  const m = compMoney_();
  return rowsOrEmpty_(SH_ENTRIES_).map((r, i) => ({ r, i })).filter(x => x.r[E.EVENT_ID - 1] === eventId).map(x => {
    const r = x.r, cid = r[E.CHARGE_ID - 1], status = String(r[E.STATUS - 1]);
    const total = Number(r[E.TOTAL - 1]), paid = m.alloc[cid] || 0, cancelled = m.cancelled[cid] || 0;
    const owed = status === 'ACTIVE' ? Math.max(0, (chargeAmt[cid] != null ? chargeAmt[cid] : total) - paid - cancelled) : 0;
    return {
      entry_id: r[E.ENTRY_ID - 1], student_code: r[E.STUDENT_CODE - 1], full_name: names[r[E.STUDENT_CODE - 1]] || r[E.STUDENT_CODE - 1],
      current_level: levels[r[E.STUDENT_CODE - 1]] || '', category: String(r[E.CATEGORY - 1]),
      participation: Number(r[E.PARTICIPATION - 1]), paper: Number(r[E.PAPER - 1]), total, charge_id: cid, status,
      paid, owed, pay_status: status !== 'ACTIVE' ? status : (owed <= 0 ? 'PAID' : (paid > 0 ? 'PARTIAL' : 'UNPAID')), sheet_index: x.i
    };
  });
}

function getCompetitionDetails(eventId) {
  assertOwner_('getCompetitionDetails');
  return withReadCache_(() => compDetails_(eventId));
}
function compDetails_(eventId) {
  const ev = compEventRow_(eventId);
  const entries = compEntries_(eventId);
  const active = entries.filter(e => e.status === 'ACTIVE');
  const byCat = {};
  active.forEach(e => { byCat[e.category] = (byCat[e.category] || 0) + 1; });
  return {
    event: ev, entries,
    totals: {
      entrants: active.length, withdrawn: entries.length - active.length,
      expected: active.reduce((s, e) => s + e.paid + e.owed, 0), collected: active.reduce((s, e) => s + e.paid, 0),
      owed: active.reduce((s, e) => s + e.owed, 0), unpaid: active.filter(e => e.owed > 0).length, by_category: byCat
    }
  };
}

// ── Creating ─────────────────────────────────────────────────

function previewCreateCompetition(name, dateStr, participation, paper) {
  assertOwner_('previewCreateCompetition');
  if (!name || !String(name).trim()) throw new Error('Event name is required.');
  assertValidDate_(dateStr);
  participation = Number(participation); paper = Number(paper || 0);
  assertPositiveInt_(participation, 'participation fee');
  if (!Number.isInteger(paper) || paper < 0) throw new Error('Practice paper fee must be 0 or a whole number.');
  return { name: String(name).trim(), date: dateStr, participation, paper, total: participation + paper };
}

function createCompetition(name, dateStr, participation, paper, approvedBy) {
  assertOwner_('createCompetition');
  if (!approvedBy) throw new Error('approvedBy is required.');
  const pv = previewCreateCompetition(name, dateStr, participation, paper);
  ensureCompetitionTabs_();
  const lock = LockService.getScriptLock();
  try {
    lockWait_(lock, 15000);
    if (getAllRows_(SH.EVENTS).some(r => r[COL.EVENTS.NAME - 1] === pv.name)) throw new Error('DUPLICATE_EVENT: Event "' + pv.name + '" already exists.');
    const eventId = nextId_(SH.EVENTS, 'EVT');
    const sh = getSheet_(SH.EVENTS);
    const row = sh.getLastRow() + 1;
    sh.getRange(row, 1, 1, 9).setValues([[eventId, pv.name, pv.date, pv.total, new Date().toISOString(), approvedBy, COMP_TYPE_, pv.participation, pv.paper]]);
    writeAudit_('CREATE_COMPETITION', eventId, null, { name: pv.name, date: pv.date, participation: pv.participation, paper: pv.paper }, '', approvedBy);
    return { event_id: eventId, name: pv.name, date: pv.date, participation: pv.participation, paper: pv.paper, total: pv.total };
  } finally { lockRelease_(lock); }
}

// ── Entering students ────────────────────────────────────────

/**
 * entries: [{ student_code, category, fee? }]   fee = TOTAL for that student (participation + paper). Optional.
 * Returns the plan: what would be done and what is refused, with reasons. Writes nothing.
 */
function previewEnrolCompetition(eventId, entries) {
  assertOwner_('previewEnrolCompetition');
  return withReadCache_(() => compPlan_(eventId, entries));
}

function compPlan_(eventId, entries) {
  const ev = compEventRow_(eventId);
  if (!Array.isArray(entries) || !entries.length) throw new Error('Choose at least one student.');
  if (entries.length > 200) throw new Error('Too many students at once.');
  const existing = {};
  compEntries_(eventId).filter(e => e.status === 'ACTIVE').forEach(e => { existing[e.student_code] = e; });
  const todo = [], refused = [], seen = {};
  entries.forEach(x => {
    const code = String(x.student_code);
    const row = getStudentRow_(code);
    if (!row) { refused.push({ student_code: code, reason: 'student not found' }); return; }
    const s = rowToStudent_(row);
    if (seen[code]) return; seen[code] = 1;
    if (s.status === STUDENT_STATUS.DROPPED) { refused.push({ student_code: code, full_name: s.full_name, reason: 'has left (dropped)' }); return; }
    const category = normalizeCategory_(x.category);
    if (!category) { refused.push({ student_code: code, full_name: s.full_name, reason: 'unknown category "' + x.category + '"' }); return; }
    let part = ev.participation, paper = ev.paper;
    if (x.fee != null && x.fee !== '') {
      const fee = Number(x.fee);
      if (!Number.isInteger(fee) || fee <= 0) { refused.push({ student_code: code, full_name: s.full_name, reason: 'invalid fee' }); return; }
      part = Math.min(ev.participation, fee); paper = fee - part;   // the form fee is fixed; the rest is practice papers
    }
    const total = part + paper;
    const old = existing[code];
    if (old) {
      if (old.category === category && old.total === total) { refused.push({ student_code: code, full_name: s.full_name, reason: 'already entered in ' + category + ' at ' + total }); return; }
      if (old.paid > 0) { refused.push({ student_code: code, full_name: s.full_name, reason: 'already paid ' + old.paid + ', so the entry cannot be changed (refund is your call)' }); return; }
    }
    todo.push({ student_code: code, full_name: s.full_name, current_level: s.current_level, category, participation: part, paper, total, replaces: old ? { entry_id: old.entry_id, charge_id: old.charge_id, total: old.total, category: old.category, owed: old.owed, sheet_index: old.sheet_index } : null });
  });
  return { event: ev, todo, refused, total: todo.reduce((s, t) => s + t.total, 0) };
}

function enrolCompetition(eventId, entries, approvedBy) {
  assertOwner_('enrolCompetition');
  if (!approvedBy) throw new Error('approvedBy is required.');
  ensureCompetitionTabs_();
  const lock = LockService.getScriptLock();
  try {
    lockWait_(lock, 20000);
    const plan = withReadCache_(() => compPlan_(eventId, entries));
    if (plan.todo.length) {
      const today = fmtDate_(new Date()), nowIso = new Date().toISOString();
      const chSh = getSheet_(SH.CHARGES), adSh = getSheet_(SH.ADJUSTMENTS), enSh = getSheet_(SH_ENTRIES_);
      const chStart = chSh.getLastRow(), adStart = adSh.getLastRow(), enStart = enSh.getLastRow();
      const pad = n => String(n).padStart(4, '0');

      // 1) cancel the old charge of anybody being re-entered (never paid: compPlan_ checked)
      const adj = [];
      plan.todo.forEach(t => {
        if (t.replaces) adj.push([`ADJ-${pad(adStart + adj.length)}`, t.student_code, t.replaces.charge_id, ADJUSTMENT_TYPE.CANCELLED, t.replaces.owed, 'Competition entry changed', approvedBy, today]);
      });
      if (adj.length) adSh.getRange(adStart + 1, 1, adj.length, adj[0].length).setValues(adj);

      // 2) one new charge per student, due on the event date
      const charges = plan.todo.map((t, i) => { t.charge_id = `CHG-${pad(chStart + i)}`; return [t.charge_id, t.student_code, CHARGE_TYPE.EVENT, plan.event.name, t.total, plan.event.date, SOURCE.EVENT]; });
      chSh.getRange(chStart + 1, 1, charges.length, 7).setValues(charges);

      // 3) entry rows; an old entry is marked WITHDRAWN (kept as history)
      const rows = plan.todo.map((t, i) => [`ENT-${pad(enStart + i)}`, eventId, t.student_code, t.category, t.participation, t.paper, t.total, t.charge_id, 'ACTIVE', nowIso, approvedBy]);
      enSh.getRange(enStart + 1, 1, rows.length, rows[0].length).setValues(rows);
      plan.todo.filter(t => t.replaces).forEach(t => { enSh.getRange(t.replaces.sheet_index + 2, COMP_COL_.STATUS).setValue('WITHDRAWN'); });

      writeAudit_('ENROL_COMPETITION', eventId, null, { students: plan.todo.map(t => t.student_code + ':' + t.category + ':' + t.total).join(' '), count: plan.todo.length, total: plan.total }, '', approvedBy);
      const ai = withReadCache_(() => verifyAccountingIdentity());
      if (!ai.passed) throw new Error('ACCOUNTING_IDENTITY_VIOLATION after entering students: ' + ai.failures.slice(0, 3).join('; '));
    }
    return { event_id: eventId, entered: plan.todo.length, total: plan.total, changed: plan.todo.filter(t => t.replaces).length, refused: plan.refused };
  } finally { lockRelease_(lock); }
}

// ── Taking students out ──────────────────────────────────────

function previewWithdrawCompetition(eventId, studentCodes) {
  assertOwner_('previewWithdrawCompetition');
  return withReadCache_(() => compWithdrawPlan_(eventId, studentCodes));
}

function compWithdrawPlan_(eventId, studentCodes) {
  const ev = compEventRow_(eventId);
  const codes = Array.from(new Set((studentCodes || []).map(String)));
  if (!codes.length) throw new Error('Choose at least one student.');
  const by = {};
  compEntries_(eventId).filter(e => e.status === 'ACTIVE').forEach(e => { by[e.student_code] = e; });
  const todo = [], refused = [];
  codes.forEach(c => {
    const e = by[c];
    if (!e) { refused.push({ student_code: c, reason: 'not entered' }); return; }
    if (e.paid > 0) { refused.push({ student_code: c, full_name: e.full_name, reason: 'already paid ' + e.paid + ' (refund is your call)' }); return; }
    todo.push(e);
  });
  return { event: ev, todo, refused };
}

function withdrawCompetition(eventId, studentCodes, approvedBy) {
  assertOwner_('withdrawCompetition');
  if (!approvedBy) throw new Error('approvedBy is required.');
  const lock = LockService.getScriptLock();
  try {
    lockWait_(lock, 20000);
    const plan = withReadCache_(() => compWithdrawPlan_(eventId, studentCodes));
    let cancelled = 0;
    if (plan.todo.length) {
      const today = fmtDate_(new Date());
      const adSh = getSheet_(SH.ADJUSTMENTS), enSh = getSheet_(SH_ENTRIES_);
      const start = adSh.getLastRow();
      const adj = plan.todo.map((e, i) => [`ADJ-${String(start + i).padStart(4, '0')}`, e.student_code, e.charge_id, ADJUSTMENT_TYPE.CANCELLED, e.owed, 'Withdrawn from competition', approvedBy, today]);
      adSh.getRange(start + 1, 1, adj.length, adj[0].length).setValues(adj);
      plan.todo.forEach(e => { enSh.getRange(e.sheet_index + 2, COMP_COL_.STATUS).setValue('WITHDRAWN'); });
      cancelled = plan.todo.reduce((s, e) => s + e.owed, 0);
      writeAudit_('WITHDRAW_COMPETITION', eventId, null, { students: plan.todo.map(e => e.student_code).join(' '), count: plan.todo.length, cancelled }, '', approvedBy);
      const ai = withReadCache_(() => verifyAccountingIdentity());
      if (!ai.passed) throw new Error('ACCOUNTING_IDENTITY_VIOLATION after withdrawing: ' + ai.failures.slice(0, 3).join('; '));
    }
    return { event_id: eventId, withdrawn: plan.todo.length, cancelled_total: cancelled, refused: plan.refused };
  } finally { lockRelease_(lock); }
}