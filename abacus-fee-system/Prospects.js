// ============================================================
// Prospects.gs — Parent demo rounds ("open house" events).
//
// A demo round is an event where parents are shown the classes. Parents leave their details
// (a PROSPECT), some pay a small front fee (an ADVANCE), and later decide to join or not.
//
// MONEY RULES
//  - Advance money is NOT student income until the child joins. It lives in Prospect_Payments
//    (state HELD) and never touches the student Payments sheet by itself.
//  - When a prospect JOINS, a normal student payment is made through proposePayment + commit,
//    so allocation, duplicate checks and audit are exactly the same as every other payment.
//  - Refunds and mistakes change the state (REFUNDED / VOID). Rows are never deleted.
//
// Every function is guarded by assertOwner_.
// ============================================================

const PROSPECT_STATUS = {
  REGISTERED     : 'REGISTERED',      // gave details only
  INTERESTED     : 'INTERESTED',      // paid an advance / wants to join
  FOLLOW_UP      : 'FOLLOW_UP',       // call them later
  JOINED         : 'JOINED',
  NOT_INTERESTED : 'NOT_INTERESTED'
};
const ADVANCE_STATE = { HELD: 'HELD', APPLIED: 'APPLIED', REFUNDED: 'REFUNDED', VOID: 'VOID' };

/** 10-digit Indian mobile from "+91 98765 43210", "09876543210" ... Returns '' for blank. Throws if wrong. */
function normalizeMobile_(v) {
  let d = String(v === null || v === undefined ? '' : v).replace(/[^0-9]/g, '');
  if (!d) return '';
  if (d.length === 12 && d.indexOf('91') === 0) d = d.substring(2);
  if (d.length === 11 && d.indexOf('0') === 0) d = d.substring(1);
  if (!/^[6-9][0-9]{9}$/.test(d)) throw new Error('Mobile number must be 10 digits (for example 98765 43210).');
  return d;
}

function demoEventRow_(eventId) {
  const r = getAllRows_(SH.EVENTS).find(x => x[COL.EVENTS.EVENT_ID - 1] === eventId);
  if (!r) throw new Error(`Event "${eventId}" not found.`);
  if (String(r[COL.EVENTS.TYPE - 1] || '').toUpperCase() !== 'DEMO') throw new Error('That event is not a parent demo round.');
  return r;
}

function prospectRowNum_(prospectId) {
  const sh = getSheet_(SH.PROSPECTS);
  const last = sh.getLastRow();
  if (last < 2) return null;
  const ids = sh.getRange(2, COL.PROSPECTS.PROSPECT_ID, last - 1, 1).getValues().flat();
  const i = ids.indexOf(prospectId);
  return i < 0 ? null : i + 2;
}
function advanceRowNum_(advId) {
  const sh = getSheet_(SH.PROSPECT_PAYMENTS);
  const last = sh.getLastRow();
  if (last < 2) return null;
  const ids = sh.getRange(2, COL.PROSPECT_PAYMENTS.ADV_ID, last - 1, 1).getValues().flat();
  const i = ids.indexOf(advId);
  return i < 0 ? null : i + 2;
}
function getProspect_(prospectId) {
  const r = rowsOrEmpty_(SH.PROSPECTS).find(x => x[COL.PROSPECTS.PROSPECT_ID - 1] === prospectId);
  if (!r) throw new Error(`Parent record "${prospectId}" not found.`);
  return r;
}
function heldAdvances_(prospectId) {
  return rowsOrEmpty_(SH.PROSPECT_PAYMENTS).filter(a =>
    a[COL.PROSPECT_PAYMENTS.PROSPECT_ID - 1] === prospectId && a[COL.PROSPECT_PAYMENTS.STATE - 1] === ADVANCE_STATE.HELD);
}

// ── Create a demo round ──────────────────────────────────────

function createDemoEvent(name, dateStr, minAdvance, user) {
  assertOwner_('createDemoEvent');
  name = String(name || '').trim();
  if (!name) throw new Error('Give the demo round a name.');
  const d = dateStr || fmtDate_(new Date());
  assertValidDate_(d);
  const amt = minAdvance ? Number(minAdvance) : 500;
  assertPositiveInt_(amt, 'advance');
  const lock = LockService.getScriptLock();
  try {
    lockWait_(lock, 15000);
    ensureExtraTabs_();
    if (getAllRows_(SH.EVENTS).some(r => String(r[COL.EVENTS.NAME - 1]).toLowerCase() === name.toLowerCase())) {
      throw new Error(`DUPLICATE_EVENT: An event called "${name}" already exists.`);
    }
    const id = nextId_(SH.EVENTS, 'EVT');
    appendRow_(SH.EVENTS, [id, name, d, amt, new Date().toISOString(), user || currentUser_(), 'DEMO']);
    writeAudit_('CREATE_DEMO_EVENT', id, null, { name, date: d, min_advance: amt }, '', user || currentUser_());
    return { event_id: id, name, date: d, min_advance: amt };
  } finally {
    lockRelease_(lock);
  }
}

// ── Add / edit parents ───────────────────────────────────────

/**
 * addProspect({event_id, parent_name, child_name?, mobile?, notes?, advance_amount?, method?, date?, reference?, allow_duplicate?})
 */
function addProspect(p, user) {
  assertOwner_('addProspect');
  user = user || currentUser_();
  demoEventRow_(p.event_id);
  const parent = String(p.parent_name || '').trim();
  if (!parent) throw new Error('Parent name is required.');
  const child = String(p.child_name || '').trim();
  const mobile = normalizeMobile_(p.mobile);
  const adv = p.advance_amount === '' || p.advance_amount === undefined || p.advance_amount === null ? 0 : Number(p.advance_amount);
  if (adv) assertPositiveInt_(adv, 'advance amount');
  const date = p.date || fmtDate_(new Date());
  if (adv) { assertValidDate_(date); if (!p.method) throw new Error('How was the advance paid (cash, UPI ...)?'); }

  const lock = LockService.getScriptLock();
  try {
    lockWait_(lock, 15000);
    ensureExtraTabs_();
    if (mobile && !p.allow_duplicate) {
      const dup = getAllRows_(SH.PROSPECTS).find(r => r[COL.PROSPECTS.EVENT_ID - 1] === p.event_id && String(r[COL.PROSPECTS.MOBILE - 1]) === mobile);
      if (dup) throw new Error(`DUPLICATE_PROSPECT: ${dup[COL.PROSPECTS.PARENT_NAME - 1]} is already listed with ${mobile}.`);
    }
    const id = nextId_(SH.PROSPECTS, 'PRS');
    const now = new Date().toISOString();
    appendRow_(SH.PROSPECTS, [id, p.event_id, parent, child, mobile, adv ? PROSPECT_STATUS.INTERESTED : PROSPECT_STATUS.REGISTERED,
      String(p.notes || '').trim(), now, now, '']);
    let advId = '';
    if (adv) advId = addAdvanceRow_(id, adv, date, p.method, p.reference, user);
    writeAudit_('ADD_PROSPECT', id, null, { event: p.event_id, parent, child, mobile, advance: adv }, '', user);
    return { prospect_id: id, advance_id: advId };
  } finally {
    lockRelease_(lock);
  }
}

function addAdvanceRow_(prospectId, amount, date, method, reference, user) {
  const id = nextId_(SH.PROSPECT_PAYMENTS, 'ADV');
  appendRow_(SH.PROSPECT_PAYMENTS, [id, prospectId, date, amount, String(method).toUpperCase(), String(reference || '').trim(),
    ADVANCE_STATE.HELD, '', '', user]);
  return id;
}

function updateProspect(prospectId, fields, user) {
  assertOwner_('updateProspect');
  user = user || currentUser_();
  const lock = LockService.getScriptLock();
  try {
    lockWait_(lock, 10000);
    const row = prospectRowNum_(prospectId);
    if (!row) throw new Error(`Parent record "${prospectId}" not found.`);
    const before = getProspect_(prospectId);
    const C = COL.PROSPECTS;
    const next = {
      parent: fields.parent_name !== undefined ? String(fields.parent_name).trim() : before[C.PARENT_NAME - 1],
      child : fields.child_name  !== undefined ? String(fields.child_name).trim()  : before[C.CHILD_NAME - 1],
      mobile: fields.mobile      !== undefined ? normalizeMobile_(fields.mobile)   : String(before[C.MOBILE - 1] || ''),
      notes : fields.notes       !== undefined ? String(fields.notes).trim()       : before[C.NOTES - 1]
    };
    if (!next.parent) throw new Error('Parent name is required.');
    updateCell_(SH.PROSPECTS, row, C.PARENT_NAME, next.parent);
    updateCell_(SH.PROSPECTS, row, C.CHILD_NAME, next.child);
    updateCell_(SH.PROSPECTS, row, C.MOBILE, next.mobile);
    updateCell_(SH.PROSPECTS, row, C.NOTES, next.notes);
    updateCell_(SH.PROSPECTS, row, C.UPDATED_AT, new Date().toISOString());
    writeAudit_('UPDATE_PROSPECT', prospectId,
      { parent: before[C.PARENT_NAME - 1], child: before[C.CHILD_NAME - 1], mobile: before[C.MOBILE - 1] },
      { parent: next.parent, child: next.child, mobile: next.mobile }, '', user);
    return { prospect_id: prospectId };
  } finally {
    lockRelease_(lock);
  }
}

/** Decision status. JOINED can only be reached through convertProspect. */
function setProspectStatus(prospectId, status, user) {
  assertOwner_('setProspectStatus');
  user = user || currentUser_();
  const allowed = [PROSPECT_STATUS.REGISTERED, PROSPECT_STATUS.INTERESTED, PROSPECT_STATUS.FOLLOW_UP, PROSPECT_STATUS.NOT_INTERESTED];
  if (allowed.indexOf(status) < 0) throw new Error(`Status must be one of: ${allowed.join(', ')}.`);
  const lock = LockService.getScriptLock();
  try {
    lockWait_(lock, 10000);
    const row = prospectRowNum_(prospectId);
    if (!row) throw new Error(`Parent record "${prospectId}" not found.`);
    const before = getProspect_(prospectId)[COL.PROSPECTS.STATUS - 1];
    if (before === PROSPECT_STATUS.JOINED) throw new Error('This child has already joined.');
    updateCell_(SH.PROSPECTS, row, COL.PROSPECTS.STATUS, status);
    updateCell_(SH.PROSPECTS, row, COL.PROSPECTS.UPDATED_AT, new Date().toISOString());
    writeAudit_('PROSPECT_STATUS', prospectId, { status: before }, { status }, '', user);
    const held = heldAdvances_(prospectId).reduce((s, a) => s + Number(a[COL.PROSPECT_PAYMENTS.AMOUNT - 1]), 0);
    return { prospect_id: prospectId, status, advance_held: held };
  } finally {
    lockRelease_(lock);
  }
}

// ── Advance money ────────────────────────────────────────────

function recordAdvance(prospectId, amount, dateStr, method, reference, user) {
  assertOwner_('recordAdvance');
  user = user || currentUser_();
  amount = Number(amount);
  assertPositiveInt_(amount, 'amount');
  const date = dateStr || fmtDate_(new Date());
  assertValidDate_(date);
  if (!method) throw new Error('How was it paid (cash, UPI ...)?');
  const lock = LockService.getScriptLock();
  try {
    lockWait_(lock, 10000);
    const row = prospectRowNum_(prospectId);
    if (!row) throw new Error(`Parent record "${prospectId}" not found.`);
    const pr = getProspect_(prospectId);
    if (pr[COL.PROSPECTS.STATUS - 1] === PROSPECT_STATUS.JOINED) {
      throw new Error('This child has already joined. Record the payment as a normal student payment.');
    }
    const id = addAdvanceRow_(prospectId, amount, date, method, reference, user);
    if (pr[COL.PROSPECTS.STATUS - 1] !== PROSPECT_STATUS.INTERESTED) updateCell_(SH.PROSPECTS, row, COL.PROSPECTS.STATUS, PROSPECT_STATUS.INTERESTED);
    updateCell_(SH.PROSPECTS, row, COL.PROSPECTS.UPDATED_AT, new Date().toISOString());
    writeAudit_('RECORD_ADVANCE', id, null, { prospect: prospectId, amount, date, method }, '', user);
    return { advance_id: id };
  } finally {
    lockRelease_(lock);
  }
}

function changeAdvanceState_(advId, newState, reason, user, auditAction) {
  if (!String(reason || '').trim()) throw new Error('Please write a short reason.');
  const lock = LockService.getScriptLock();
  try {
    lockWait_(lock, 10000);
    const row = advanceRowNum_(advId);
    if (!row) throw new Error(`Advance "${advId}" not found.`);
    const cur = getAllRows_(SH.PROSPECT_PAYMENTS).find(a => a[COL.PROSPECT_PAYMENTS.ADV_ID - 1] === advId);
    if (cur[COL.PROSPECT_PAYMENTS.STATE - 1] !== ADVANCE_STATE.HELD) {
      throw new Error(`This advance is already ${String(cur[COL.PROSPECT_PAYMENTS.STATE - 1]).toLowerCase()}.`);
    }
    updateCell_(SH.PROSPECT_PAYMENTS, row, COL.PROSPECT_PAYMENTS.STATE, newState);
    updateCell_(SH.PROSPECT_PAYMENTS, row, COL.PROSPECT_PAYMENTS.NOTE, `${newState}: ${String(reason).trim()}`);
    writeAudit_(auditAction, advId, { state: ADVANCE_STATE.HELD }, { state: newState, amount: Number(cur[COL.PROSPECT_PAYMENTS.AMOUNT - 1]) }, String(reason).trim(), user);
    return { advance_id: advId, state: newState, amount: Number(cur[COL.PROSPECT_PAYMENTS.AMOUNT - 1]) };
  } finally {
    lockRelease_(lock);
  }
}
/** The money was given back to the parent (do the handing back yourself, this only records it). */
function refundAdvance(advId, reason, user) {
  assertOwner_('refundAdvance');
  return changeAdvanceState_(advId, ADVANCE_STATE.REFUNDED, reason, user || currentUser_(), 'REFUND_ADVANCE');
}
/** Entered by mistake. */
function voidAdvance(advId, reason, user) {
  assertOwner_('voidAdvance');
  return changeAdvanceState_(advId, ADVANCE_STATE.VOID, reason, user || currentUser_(), 'VOID_ADVANCE');
}

// ── Parent becomes a student ─────────────────────────────────

function previewConvertProspect(prospectId, startLevel) {
  assertOwner_('previewConvertProspect');
  const pr = getProspect_(prospectId);
  if (pr[COL.PROSPECTS.STATUS - 1] === PROSPECT_STATUS.JOINED) throw new Error('This child has already joined.');
  const held = heldAdvances_(prospectId).reduce((s, a) => s + Number(a[COL.PROSPECT_PAYMENTS.AMOUNT - 1]), 0);
  const total = FEE.KIT + FEE.BOOK;
  return {
    prospect_id   : prospectId,
    parent_name   : pr[COL.PROSPECTS.PARENT_NAME - 1],
    child_name    : pr[COL.PROSPECTS.CHILD_NAME - 1],
    advance_held  : held,
    joining_total : total,
    still_to_pay  : Math.max(0, total - held),
    extra_credit  : Math.max(0, held - total)
  };
}

/**
 * convertProspect({prospect_id, full_name, start_level, admission_date, batch?, instructor?, student_code?}, user)
 * Adds the student (kit + book charges, as for any new joiner), then applies every HELD advance as a
 * normal payment. If an advance cannot be applied it stays HELD and is reported, nothing is lost.
 */
function convertProspect(p, user) {
  assertOwner_('convertProspect');
  user = user || currentUser_();
  const pr = getProspect_(p.prospect_id);
  if (pr[COL.PROSPECTS.STATUS - 1] === PROSPECT_STATUS.JOINED) throw new Error('This child has already joined.');
  const lock = LockService.getScriptLock();
  try {
    lockWait_(lock, 30000);
    const stu = addStudent({
      student_code: p.student_code, full_name: p.full_name, start_level: p.start_level,
      admission_date: p.admission_date, batch: p.batch, instructor: p.instructor, user: user
    });
    const row = prospectRowNum_(p.prospect_id);
    updateCell_(SH.PROSPECTS, row, COL.PROSPECTS.STATUS, PROSPECT_STATUS.JOINED);
    updateCell_(SH.PROSPECTS, row, COL.PROSPECTS.STUDENT_CODE, stu.student_code);
    updateCell_(SH.PROSPECTS, row, COL.PROSPECTS.UPDATED_AT, new Date().toISOString());
    writeAudit_('CONVERT_PROSPECT', p.prospect_id, null, { student_code: stu.student_code }, '', user);
    const applied = applyHeldAdvances_(p.prospect_id, stu.student_code, user);
    return { student_code: stu.student_code, applied_total: applied.total, applied_count: applied.count, warnings: applied.warnings };
  } finally {
    lockRelease_(lock);
  }
}

/** Also usable later for a JOINED parent whose advance could not be applied the first time. */
function applyHeldAdvances_(prospectId, studentCode, user) {
  const out = { total: 0, count: 0, warnings: [] };
  heldAdvances_(prospectId).forEach(a => {
    const advId = a[COL.PROSPECT_PAYMENTS.ADV_ID - 1];
    const amount = Number(a[COL.PROSPECT_PAYMENTS.AMOUNT - 1]);
    try {
      const prop = proposePayment({
        student_code: studentCode, amount: amount, date: fmtDate_(a[COL.PROSPECT_PAYMENTS.DATE - 1]),
        method: a[COL.PROSPECT_PAYMENTS.METHOD - 1] || 'OTHER',
        reference: String(a[COL.PROSPECT_PAYMENTS.REFERENCE - 1] || advId), user: user
      });
      const done = commit(prop.token, user);
      updateCell_(SH.PROSPECT_PAYMENTS, advanceRowNum_(advId), COL.PROSPECT_PAYMENTS.STATE, ADVANCE_STATE.APPLIED);
      updateCell_(SH.PROSPECT_PAYMENTS, advanceRowNum_(advId), COL.PROSPECT_PAYMENTS.STUDENT_PAYMENT_ID, done.payment_id);
      updateCell_(SH.PROSPECT_PAYMENTS, advanceRowNum_(advId), COL.PROSPECT_PAYMENTS.NOTE, `APPLIED to ${studentCode}`);
      writeAudit_('APPLY_ADVANCE', advId, { state: ADVANCE_STATE.HELD }, { state: ADVANCE_STATE.APPLIED, student: studentCode, payment: done.payment_id }, '', user);
      out.total += amount; out.count++;
    } catch (e) {
      out.warnings.push(`Advance of ₹${amount} could not be applied (${e.message}). It is still held, nothing was lost.`);
    }
  });
  return out;
}

function applyProspectAdvance(prospectId, user) {
  assertOwner_('applyProspectAdvance');
  const pr = getProspect_(prospectId);
  const sc = pr[COL.PROSPECTS.STUDENT_CODE - 1];
  if (pr[COL.PROSPECTS.STATUS - 1] !== PROSPECT_STATUS.JOINED || !sc) throw new Error('This parent has not joined yet.');
  const lock = LockService.getScriptLock();
  try {
    lockWait_(lock, 30000);
    const r = applyHeldAdvances_(prospectId, sc, user || currentUser_());
    return { applied_total: r.total, applied_count: r.count, warnings: r.warnings };
  } finally {
    lockRelease_(lock);
  }
}

// ── Reading ──────────────────────────────────────────────────

function getDemoEventDetails(eventId) {
  assertOwner_('getDemoEventDetails');
  const ev = demoEventRow_(eventId);
  const C = COL.PROSPECTS, A = COL.PROSPECT_PAYMENTS;
  const advs = rowsOrEmpty_(SH.PROSPECT_PAYMENTS);
  const byP = {};
  advs.forEach(a => { (byP[a[A.PROSPECT_ID - 1]] = byP[a[A.PROSPECT_ID - 1]] || []).push(a); });
  const prospects = rowsOrEmpty_(SH.PROSPECTS).filter(r => r[C.EVENT_ID - 1] === eventId).map(r => {
    const id = r[C.PROSPECT_ID - 1];
    const mine = byP[id] || [];
    const sum = st => mine.filter(a => a[A.STATE - 1] === st).reduce((s, a) => s + Number(a[A.AMOUNT - 1]), 0);
    return {
      prospect_id: id, parent_name: r[C.PARENT_NAME - 1], child_name: r[C.CHILD_NAME - 1] || '',
      mobile: String(r[C.MOBILE - 1] || ''), status: r[C.STATUS - 1], notes: r[C.NOTES - 1] || '',
      student_code: r[C.STUDENT_CODE - 1] || '',
      advance_held: sum(ADVANCE_STATE.HELD), advance_applied: sum(ADVANCE_STATE.APPLIED), advance_refunded: sum(ADVANCE_STATE.REFUNDED),
      held_ids: mine.filter(a => a[A.STATE - 1] === ADVANCE_STATE.HELD).map(a => ({
        advance_id: a[A.ADV_ID - 1], amount: Number(a[A.AMOUNT - 1]), date: fmtDate_(a[A.DATE - 1]), method: a[A.METHOD - 1] }))
    };
  });
  const count = st => prospects.filter(p => p.status === st).length;
  return {
    event: { event_id: eventId, name: ev[COL.EVENTS.NAME - 1], date: fmtDate_(ev[COL.EVENTS.DATE - 1]), min_advance: Number(ev[COL.EVENTS.AMOUNT - 1]), type: 'DEMO' },
    prospects,
    funnel: {
      total: prospects.length,
      registered: count(PROSPECT_STATUS.REGISTERED), interested: count(PROSPECT_STATUS.INTERESTED), follow_up: count(PROSPECT_STATUS.FOLLOW_UP),
      joined: count(PROSPECT_STATUS.JOINED), not_interested: count(PROSPECT_STATUS.NOT_INTERESTED)
    },
    totals: {
      held: prospects.reduce((s, p) => s + p.advance_held, 0),
      applied: prospects.reduce((s, p) => s + p.advance_applied, 0),
      refunded: prospects.reduce((s, p) => s + p.advance_refunded, 0),
      held_for_not_interested: prospects.filter(p => p.status === PROSPECT_STATUS.NOT_INTERESTED).reduce((s, p) => s + p.advance_held, 0)
    }
  };
}