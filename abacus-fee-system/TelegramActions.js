// ============================================================
// TelegramActions.gs — everything except payments, by buttons and short typed lines.
//
//   /menu       main buttons         /events   annual events (enrol, not enrolled, lower a fee, who owes)
//   /newevent   create an event      /undo     cancel a recent payment
//   /pending    who owes             /student  find a student (hold, level up, drop, write off, company ID)
//   /addstudent add a student        /cancel   forget the question the bot is waiting on
//
// Same rule as everywhere: the bot only PREPARES. Each change shows a card, and the books change only
// after the owner taps "Yes, do it". All writes go through the existing, tested functions.
// ============================================================

const TG_STATE_KEY_ = 'tg_state';

function tgSetState_(o) { CacheService.getScriptCache().put(TG_STATE_KEY_ + _tgChat_, JSON.stringify(o), 900); }
function tgGetState_() { return tgCacheGet_(TG_STATE_KEY_ + _tgChat_); }
function tgClearState_() { CacheService.getScriptCache().remove(TG_STATE_KEY_ + _tgChat_); }
function tgToday_() { return fmtDate_(new Date()); }

function tgMenuKeyboard_() {
  return [
    [{ text: '🔎 Find student', callback_data: 'mn:find' }, { text: '➕ Add student', callback_data: 'mn:add' }],
    [{ text: '⏳ Who owes', callback_data: 'mn:pending' }, { text: '📊 Report', callback_data: 'mn:report' }],
    [{ text: '🎉 Events', callback_data: 'mn:events' }, { text: '🏆 Competition', callback_data: 'mn:comp' }],
    [{ text: '↩ Undo a payment', callback_data: 'mn:undo' }]
  ];
}
function tgSendMenu_(chatId) {
  tgSend_(chatId, 'What do you want to do?\nTo record a payment, just type it ("Rahul paid 1000") or send the screenshot.', tgMenuKeyboard_());
}

// ── Routing ──────────────────────────────────────────────────

/** Returns true when the message was handled here. */
function tgActionsRoute_(chatId, t) {
  const cmd = /^\/(\w+)/.exec(t);
  if (cmd) {
    const c = cmd[1].toLowerCase(), arg = t.slice(cmd[0].length).trim();
    if (['start', 'help', 'clear', 'report'].indexOf(c) >= 0) { tgClearState_(); return false; }
    tgClearState_();
    switch (c) {
      case 'menu': tgSendMenu_(chatId); return true;
      case 'events': tgShowEvents_(chatId); return true;
      case 'competition': case 'comp': if (arg) tgStartNewComp_(chatId, arg); else tgShowComps_(chatId); return true;
      case 'newevent': tgStartNewEvent_(chatId, arg); return true;
      case 'undo': tgShowUndo_(chatId); return true;
      case 'pending': tgShowPending_(chatId); return true;
      case 'cancel': tgSend_(chatId, 'OK, forgotten.'); return true;
      case 'addstudent': tgStartAddStudent_(chatId, arg); return true;
      case 'student': tgStartFind_(chatId, arg); return true;
      default: return false;
    }
  }
  const st = tgGetState_();
  if (st) { tgHandleState_(chatId, t, st); return true; }
  return false;
}

function tgHandleState_(chatId, t, st) {
  switch (st.kind) {
    case 'find': tgClearState_(); return tgFind_(chatId, t, true);
    case 'add_student': return tgStartAddStudent_(chatId, t);
    case 'new_event': return tgStartNewEvent_(chatId, t);
    case 'ev_not': case 'ev_back': case 'ev_fee': return tgEventNames_(chatId, st, t);
    case 'comp_new': case 'comp_add': case 'comp_out': case 'comp_need': return tgCompState_(chatId, st, t);
    case 'set_code': return tgSetCodeAsk_(chatId, st, t);
    case 'discount': return tgDiscountConfirm_(chatId, st, t);
    default: tgClearState_();
  }
}

// ── Callbacks ────────────────────────────────────────────────

/** Returns true when the tap was handled here. */
function tgActionsCallback_(chatId, msgId, data) {
  let m;
  if ((m = /^mn:(\w+)$/.exec(data))) {
    tgClearState_();
    ({ find: () => tgStartFind_(chatId, ''), add: () => tgStartAddStudent_(chatId, ''), pending: () => tgShowPending_(chatId),
       report: () => tgSendReport_(chatId, fmtPeriod_(new Date())), events: () => tgShowEvents_(chatId), undo: () => tgShowUndo_(chatId), newevent: () => tgStartNewEvent_(chatId, ''), comp: () => tgShowComps_(chatId), newcomp: () => tgStartNewComp_(chatId, '') }[m[1]] || (() => {}))();
    return true;
  }
  if ((m = /^ac:([yn]):([a-z0-9]+)$/.exec(data))) { tgConfirmTap_(chatId, msgId, m[1] === 'y', m[2]); return true; }
  if (tgCompCallback_(chatId, data)) return true;
  if ((m = /^ev:(.+)$/.exec(data))) { tgShowEvent_(chatId, m[1]); return true; }
  if ((m = /^en:(not|back|fee|due):(.+)$/.exec(data))) { tgEventAction_(chatId, m[1], m[2]); return true; }
  if ((m = /^up:(.+)$/.exec(data))) { tgUndoPreview_(chatId, m[1]); return true; }
  if ((m = /^df:([^:]+)(?::(\d+))?$/.exec(data))) { tgDiscountAsk_(chatId, m[1], Number(m[2] || 0)); return true; }
  if ((m = /^du:(.+)$/.exec(data))) { tgDiscountUndo_(chatId, m[1]); return true; }
  if ((m = /^sa:(view|hold|rel|lv|drop|lost|disc|cid):(.+)$/.exec(data))) { tgStudentAction_(chatId, m[1], m[2]); return true; }
  return false;
}

// ── Confirm cards ────────────────────────────────────────────

function tgConfirm_(chatId, text, action) {
  const id = Utilities.getUuid().replace(/-/g, '').substring(0, 10).toLowerCase();
  tgCachePut_('tg_act_' + id, action, 3600);
  tgSend_(chatId, text + '\n\nNothing changes until you tap Yes.', [[
    { text: '✅ Yes, do it', callback_data: 'ac:y:' + id }, { text: '❌ Cancel', callback_data: 'ac:n:' + id }]]);
}

function tgConfirmTap_(chatId, msgId, yes, id) {
  const act = tgCacheGet_('tg_act_' + id);
  if (!act) { tgEdit_(chatId, msgId, 'This request has expired. Please ask again.'); return; }
  if (!tgClaim_('tg_actc_' + id, 3600)) return;                  // double tap
  if (!yes) { tgEdit_(chatId, msgId, '❌ Cancelled. Nothing was changed.'); return; }
  let res;
  try { res = tgExecute_(act); }
  catch (e) { tgEdit_(chatId, msgId, 'Could not do that. Nothing was changed.\n(' + String(e.message).replace(/^Error:\s*/, '').substring(0, 300) + ')'); return; }
  tgEdit_(chatId, msgId, '✅ ' + res);
  if (act.kind === 'add_student') tgShowStudent_(chatId, act.new_code);   // its buttons include the discount and the company ID
  if (typeof tgAfterConfirm_ === 'function') tgAfterConfirm_();
}

/** The only place these actions write. Each call is an existing, tested function. */
function tgExecute_(a) {
  const by = tgOwnerEmail_(), x = a.args || {};
  switch (a.kind) {
    case 'add_student': {
      const r = addStudent({ student_code: '', full_name: x.full_name, admission_date: tgToday_(), start_level: x.start_level, user: by });
      a.new_code = r.student_code;
      return 'Added ' + x.full_name + ' (' + r.student_code + '), ' + x.start_level + '. Registration kit + book (' + tgInr_(FEE.KIT + FEE.BOOK) + ') are now pending; tuition starts next month.';
    }
    case 'hold': setHold(x.code, by); return x.name + ' is now ON HOLD.';
    case 'rel': releaseHold(x.code, by); return x.name + ' is active again.';
    case 'lv': completeLevel(x.code, by, tgToday_(), x.from); return x.name + ' moved from ' + x.from + ' to ' + x.to + '. The new book is now due.';
    case 'drop': {
      const r = markDropped(x.code, tgToday_(), by);
      return x.name + ' is marked DROPPED.' + (r.outstanding > 0 ? ' ' + tgInr_(r.outstanding) + ' stays on record as pending.' : ' Nothing was pending.');
    }
    case 'lost': markLost(x.code, x.amount, 'Written off by owner (Telegram)', by); return tgInr_(x.amount) + ' written off for ' + x.name + '.';
    case 'disc': {
      const r = giveDiscount(x.code, x.charge_id, x.amount, x.reason, by, x.owed);
      return tgInr_(r.amount) + ' discount for ' + r.full_name + ' (' + r.label + '). Now owes ' + tgInr_(r.owes) + ' in all.';
    }
    case 'disc_undo': {
      const r = cancelDiscount(x.id, by);
      return 'Discount of ' + tgInr_(r.amount) + ' for ' + r.full_name + ' taken back. Now owes ' + tgInr_(r.owes) + ' in all.';
    }
    case 'cid': setStudentCode(x.old, x.neu, by); return x.name + ' now has company ID ' + x.neu + '.';
    case 'undo': cancelPayment(x.payment_id, 'Cancelled by owner (Telegram)', by); return 'Payment ' + x.payment_id + ' (' + tgInr_(x.amount) + ', ' + x.name + ') cancelled. The fees are pending again.';
    case 'new_event': {
      const r = createEvent(x.name, x.date, x.amount, by);
      return 'Event "' + r.name + '" created: ' + r.charges_created + ' students charged ' + tgInr_(r.amount) + ' each. Everyone starts as enrolled. Use /events to mark who is not taking part.';
    }
    case 'ev_not': {
      const r = markNotEnrolledBulk(x.event_id, x.codes, by);
      return r.marked + ' marked NOT enrolled; ' + tgInr_(r.cancelled_total) + ' of event fees cancelled.' +
        (r.already ? ' ' + r.already + ' were already not enrolled.' : '') +
        (r.blocked.length ? '\nNot changed because they already paid: ' + r.blocked.map(b => b.full_name + ' (' + tgInr_(b.paid) + ')').join(', ') : '');
    }
    case 'ev_back': {
      x.codes.forEach(c => markPresent(x.event_id, c, by));
      return x.codes.length + ' enrolled again; their event fee is back.';
    }
    case 'ev_fee': {
      const r = lowerEventFeeBulk(x.event_id, x.codes, x.amount, by);
      return r.changed + ' fees lowered to ' + tgInr_(x.amount) + ' (' + tgInr_(r.cut_total) + ' less in total).' +
        (r.unchanged.length ? '\nAlready at or below that: ' + r.unchanged.map(u => u.full_name).join(', ') : '') +
        (r.not_enrolled.length ? '\nNot enrolled, skipped: ' + r.not_enrolled.map(u => u.full_name).join(', ') : '') +
        (r.blocked.length ? '\nAlready paid more than that, not changed: ' + r.blocked.map(b => b.full_name + ' (' + tgInr_(b.paid) + ')').join(', ') : '');
    }
    default: return tgExecuteComp_(a);
  }
}

// ── Names typed by the owner ─────────────────────────────────

/** "Rahul, Aarav Patil\nSunita" -> { ok:[{code,name}], notFound:[...], ambiguous:[{q,names}] } (dropped students ignored). */
function tgResolveNames_(text) {
  const out = { ok: [], notFound: [], ambiguous: [] }, seen = {};
  String(text).split(/[,\n;]+/).map(s => s.replace(/^\s*(?:[-•*]|\d+[.)])\s*/, '').trim()).filter(Boolean).forEach(q => {
    let found = findStudent(q).filter(s => s.status !== STUDENT_STATUS.DROPPED);
    if (found.length > 1) {
      const exact = found.filter(s => normalizeName_(s.full_name) === normalizeName_(q));
      if (exact.length === 1) found = exact;
    }
    if (found.length === 1) { if (!seen[found[0].student_code]) { seen[found[0].student_code] = 1; out.ok.push({ code: found[0].student_code, name: found[0].full_name }); } }
    else if (!found.length) out.notFound.push(q);
    else out.ambiguous.push({ q, names: found.slice(0, 4).map(s => s.full_name) });
  });
  return out;
}

function tgProblemsText_(r, extra) {
  const L = [];
  if (r.notFound.length) L.push('Not found: ' + r.notFound.join(', '));
  r.ambiguous.forEach(a => L.push('More than one "' + a.q + '": ' + a.names.join(' / ') + ' (send the fuller name)'));
  (extra || []).forEach(e => L.push(e));
  return L.join('\n');
}

// ── Find a student ───────────────────────────────────────────

function tgStartFind_(chatId, arg) {
  if (arg) return tgFind_(chatId, arg);
  tgSetState_({ kind: 'find' });
  tgSend_(chatId, 'Send the student\'s name (or part of it).');
}

function tgFind_(chatId, q, viaState) {
  // If the owner answered my "send a name" question with a real question, just answer it.
  if (viaState && (/[?]/.test(q) || /\b(how|what|who|which|total|owe|owes|pending|outstanding|collected|report|paid|pay)\b/i.test(q))) { tgHandleText_(chatId, q); return; }
  const res = findStudent(q);
  if (!res.length) {
    if (viaState) { tgHandleText_(chatId, q); return; }
    tgSend_(chatId, 'No student found for "' + q + '".'); return;
  }
  if (res.length === 1) { tgShowStudent_(chatId, res[0].student_code); return; }
  tgSend_(chatId, res.length + ' students match. Which one?', res.slice(0, 10).map(s => [{ text: s.full_name + ' · ' + s.current_level + (s.status === 'DROPPED' ? ' (dropped)' : ''), callback_data: 'sa:view:' + s.student_code }]));
}

function tgShowStudent_(chatId, code) {
  const row = getStudentRow_(code);
  if (!row) { tgSend_(chatId, 'Student not found.'); return; }
  const s = rowToStudent_(row);
  const items = withReadCache_(() => getPendingItemsForStudent(code));
  const total = items.reduce((a, i) => a + i.outstanding, 0);
  const L = [s.full_name + ' (' + s.student_code + ')', s.current_level + ' · ' + s.status + (s.status === 'DROPPED' ? ' · dues ' + (s.dues_state || 'none') : '')];
  if (s.status !== 'DROPPED') {
    const fee = monthlyFeeOrNull_(row);
    L.push(fee ? 'Monthly fee ' + tgInr_(fee) : '⚠ The Monthly_Fee cell in the Students tab is mistyped. It must be a whole number like 800.');
  }
  L.push(total > 0 ? 'Owes ' + tgInr_(total) + ':' : 'Nothing pending.');
  items.slice(0, 10).forEach(i => L.push('• ' + i.label + ': ' + tgInr_(i.outstanding)));
  if (items.length > 10) L.push('… and ' + (items.length - 10) + ' more');
  if (total > 0 && s.status !== 'DROPPED') L.push('\nTo record a payment type e.g. "' + s.full_name.split(' ')[0] + ' paid 1000".');
  const kb = [];
  if (s.status === 'ACTIVE') kb.push([{ text: '⏸ Put on hold', callback_data: 'sa:hold:' + code }, { text: '⬆ Level up', callback_data: 'sa:lv:' + code }]);
  if (s.status === 'ON_HOLD') kb.push([{ text: '▶ Release hold', callback_data: 'sa:rel:' + code }, { text: '⬆ Level up', callback_data: 'sa:lv:' + code }]);
  if (s.status !== 'DROPPED' && total > 0) kb.push([{ text: '🎁 Give discount', callback_data: 'sa:disc:' + code }]);
  if (s.status !== 'DROPPED') kb.push([{ text: '🚪 Drop student', callback_data: 'sa:drop:' + code }]);
  if (s.status === 'DROPPED' && total > 0) kb.push([{ text: '🧾 Write off dues', callback_data: 'sa:lost:' + code }]);
  if (/^NEW\d+$/.test(code)) kb.push([{ text: '🆔 Set company ID', callback_data: 'sa:cid:' + code }]);
  tgSend_(chatId, L.join('\n'), kb);
}

function tgStudentAction_(chatId, what, code) {
  const row = getStudentRow_(code);
  if (!row) { tgSend_(chatId, 'Student not found.'); return; }
  const s = rowToStudent_(row);
  const owed = withReadCache_(() => getOutstanding_(code));
  switch (what) {
    case 'view': return tgShowStudent_(chatId, code);
    case 'hold':
      if (s.status !== 'ACTIVE') { tgSend_(chatId, s.full_name + ' is not active (' + s.status + ').'); return; }
      return tgConfirm_(chatId, 'Put ' + s.full_name + ' on HOLD? Tuition keeps being charged while on hold.', { kind: 'hold', args: { code, name: s.full_name } });
    case 'rel':
      if (s.status !== 'ON_HOLD') { tgSend_(chatId, s.full_name + ' is not on hold.'); return; }
      return tgConfirm_(chatId, 'Release the hold on ' + s.full_name + '?', { kind: 'rel', args: { code, name: s.full_name } });
    case 'lv': {
      const pv = withReadCache_(() => previewCompleteLevel(code));
      return tgConfirm_(chatId, 'Level up ' + pv.full_name + ': ' + pv.from_level + ' → ' + pv.to_level + '.\nThe next book (' + tgInr_(FEE.BOOK) + ') becomes due now.', { kind: 'lv', args: { code, name: pv.full_name, from: pv.from_level, to: pv.to_level } });
    }
    case 'drop':
      if (s.status === 'DROPPED') { tgSend_(chatId, s.full_name + ' is already dropped.'); return; }
      return tgConfirm_(chatId, 'Drop ' + s.full_name + ' from today (' + tgToday_() + ')?\n' + (owed > 0 ? 'Pending ' + tgInr_(owed) + ' stays on record. Fees for later months are cancelled.' : 'Nothing is pending. Fees for later months are cancelled.'), { kind: 'drop', args: { code, name: s.full_name } });
    case 'lost':
      if (owed <= 0) { tgSend_(chatId, 'Nothing pending for ' + s.full_name + '.'); return; }
      return tgConfirm_(chatId, 'Write off ' + tgInr_(owed) + ' that ' + s.full_name + ' owes? It is recorded as a loss (not deleted).', { kind: 'lost', args: { code, name: s.full_name, amount: owed } });
    case 'disc': {
      if (s.status === 'DROPPED') { tgSend_(chatId, s.full_name + ' has left. Use "Write off dues" instead.'); return; }
      const fees = withReadCache_(() => getPendingItemsForStudent(code));
      if (!fees.length) { tgSend_(chatId, s.full_name + ' owes nothing, so there is nothing to discount.'); return; }
      if (fees.length === 1) return tgDiscountAsk_(chatId, fees[0].charge_id);
      tgSend_(chatId, 'Discount for ' + s.full_name + '. Which fee?', fees.slice(0, 20).map(f => [{ text: f.label + ' · ' + tgInr_(f.outstanding) + ' unpaid', callback_data: 'df:' + f.charge_id }]));
      return;
    }
    case 'cid':
      tgSetState_({ kind: 'set_code', code, name: s.full_name });
      tgSend_(chatId, 'Send the real company ID for ' + s.full_name + '.');
      return;
  }
}

// ── Discount on one fee ──────────────────────────────────────

/** Asked for in a typed message: whatever is already known is not asked again. */
function tgDiscountFromChat_(chatId, pf) {
  if (!pf.amount) { if (pf.charge_id) tgDiscountAsk_(chatId, pf.charge_id); else tgStudentAction_(chatId, 'disc', pf.student_code); return; }
  tgCachePut_('tg_dr_' + pf.student_code + '_' + pf.amount, pf.reason || '', 900);
  if (pf.charge_id) { tgDiscountAsk_(chatId, pf.charge_id, pf.amount); return; }
  const fees = withReadCache_(() => getPendingItemsForStudent(pf.student_code)).filter(f => f.outstanding >= pf.amount);
  tgSend_(chatId, tgInr_(pf.amount) + ' discount for ' + rowToStudent_(getStudentRow_(pf.student_code)).full_name + '. On which fee?',
    fees.slice(0, 20).map(f => [{ text: f.label + ' · ' + tgInr_(f.outstanding) + ' unpaid', callback_data: 'df:' + f.charge_id + ':' + pf.amount }]));
}

function tgDiscountAsk_(chatId, chargeId, amount) {
  const row = getAllRows_(SH.CHARGES).find(r => r[COL.CHARGES.CHARGE_ID - 1] === chargeId);
  const code = row && row[COL.CHARGES.STUDENT_CODE - 1];
  const fee = row && withReadCache_(() => getPendingItemsForStudent(code)).find(f => f.charge_id === chargeId);
  if (!fee) { tgSend_(chatId, 'That fee is already settled.'); return; }
  const s = rowToStudent_(getStudentRow_(code)), name = s.full_name;
  if (s.status === 'DROPPED') { tgSend_(chatId, name + ' has left. Use "Write off dues" instead.'); return; }
  const st = { kind: 'discount', code, name, charge_id: chargeId, label: fee.label, owed: fee.outstanding };
  if (amount && amount <= fee.outstanding) { tgClearState_(); tgDiscountCard_(chatId, st, amount, tgCacheGet_('tg_dr_' + code + '_' + amount) || 'not given'); return; }
  tgSetState_(st);
  tgSend_(chatId, name + ' · ' + fee.label + ': ' + tgInr_(fee.outstanding) + ' unpaid.\nSend the discount amount and the reason, like:\n' + fee.outstanding + ' with us for years');
}

function tgDiscountConfirm_(chatId, st, t) {
  if (/[?]/.test(t) || /^(who|report|pending)\b/i.test(t)) { tgClearState_(); tgHandleMessage_({ chat: { id: chatId }, text: t }); return; }   // a real question: just answer it
  if (/\bpaid\b/i.test(t)) { tgSend_(chatId, 'Is that a payment? Send /cancel first, then the payment. For the discount, send the amount and a reason without the word "paid".'); return; }
  const m = /^(?:₹|rs\.?)?\s*(\d[\d,]*)\s*(?:rs\.?|rupees|\/-)?\s+(?!(?:rs\.?|rupees|\/-)$|lakh|hazaar|hazar)([^\d\s%,].*)$/i.exec(String(t).trim().replace(/\s+/g, ' '));
  const amount = m ? Number(m[1].replace(/,/g, '')) : 0;
  if (!(amount > 0)) { tgSend_(chatId, 'I need the amount first, then the reason. Example: ' + st.owed + ' with us for years\n(or send /cancel)'); return; }
  if (amount > st.owed) { tgSend_(chatId, 'Only ' + tgInr_(st.owed) + ' is unpaid on ' + st.label + '. Send a smaller amount, or /cancel.'); return; }
  tgClearState_();
  tgDiscountCard_(chatId, st, amount, m[2]);
}

function tgDiscountCard_(chatId, st, amount, reason) {
  tgConfirm_(chatId, 'Give ' + st.name + ' a discount of ' + tgInr_(amount) + '?\n' + st.label + ': ' + tgInr_(st.owed) + ' → ' + tgInr_(st.owed - amount) + ' unpaid\nReason: ' + reason.substring(0, 100),
    { kind: 'disc', args: { code: st.code, charge_id: st.charge_id, amount, reason, owed: st.owed } });
}

function tgDiscountUndo_(chatId, id) {
  const d = withReadCache_(() => getDiscounts()).find(x => x.adjustment_id === id);
  if (!d) { tgSend_(chatId, 'That discount is already cancelled.'); return; }
  tgConfirm_(chatId, 'Take back the ' + tgInr_(d.amount) + ' discount for ' + d.student_name + '?\n' + d.label + ' · ' + d.reason + '\nThey will owe this amount again.', { kind: 'disc_undo', args: { id } });
}

function tgSetCodeAsk_(chatId, st, t) {
  tgClearState_();
  const neu = String(t).trim();
  if (!neu || /\s/.test(neu) || neu.length > 30) { tgSend_(chatId, 'That does not look like an ID (no spaces, up to 30 characters). Tap the button again to retry.'); return; }
  if (getStudentRow_(neu)) { tgSend_(chatId, 'The ID ' + neu + ' is already used by ' + rowToStudent_(getStudentRow_(neu)).full_name + '.'); return; }
  tgConfirm_(chatId, 'Set ' + st.name + '\'s company ID to ' + neu + '?', { kind: 'cid', args: { old: st.code, neu, name: st.name } });
}

// ── Add student ──────────────────────────────────────────────

/** "Rohan Patil Jr1", "Aarav Level 3", "Sia jr lv 2" -> { name, level } */
function tgParseNameLevel_(text) {
  const tok = String(text).trim().split(/\s+/);
  for (let n = Math.min(3, tok.length - 1); n >= 1; n--) {
    const lv = normalizeLevelName_(tok.slice(-n).join(' '));
    if (lv) return { name: tok.slice(0, tok.length - n).join(' '), level: lv };
  }
  return null;
}

function tgStartAddStudent_(chatId, arg) {
  if (!arg) {
    tgSetState_({ kind: 'add_student' });
    tgSend_(chatId, 'Send the new student\'s name and starting level, like:\nRohan Patil Jr1\nor\nSia Sharma Level 3');
    return;
  }
  const p = tgParseNameLevel_(arg);
  if (!p || p.name.length < 2) {
    tgSetState_({ kind: 'add_student' });
    tgSend_(chatId, 'I need the name and the level at the end, like "Rohan Patil Jr1" or "Sia Sharma Level 3". Levels: Jr1-Jr4, Level 1-Level 11.');
    return;
  }
  tgClearState_();
  tgAddStudentConfirm_(chatId, p.name, p.level);
}

function tgAddStudentConfirm_(chatId, name, level) {
  const pv = previewAddStudent({ full_name: name, admission_date: tgToday_(), start_level: level });
  const warn = (pv.warnings || []).map(w => '\n⚠ ' + w).join('');
  tgConfirm_(chatId, 'Add student: ' + name + ', starting at ' + level + '.\n' + pv.review_text + warn, { kind: 'add_student', args: { full_name: name, start_level: level } });
}

// ── Chat form actions (the assistant understood a request) ───

function tgActionsFromForm_(chatId, fa) {
  const pf = fa.prefill || {};
  switch (fa.kind) {
    case 'add_student':
      if (pf.full_name && pf.start_level) { tgAddStudentConfirm_(chatId, pf.full_name, pf.start_level); return true; }
      tgSetState_({ kind: 'add_student' });
      tgSend_(chatId, 'Send the student\'s name and starting level, like "Rohan Patil Jr1".');
      return true;
    case 'hold': case 'release_hold': case 'complete_level': case 'drop': case 'mark_lost':
      tgStudentAction_(chatId, { hold: 'hold', release_hold: 'rel', complete_level: 'lv', drop: 'drop', mark_lost: 'lost' }[fa.kind], pf.student_code);
      return true;
    case 'discount': tgDiscountFromChat_(chatId, pf); return true;
    case 'set_company_id':
      if (pf.new_code) { tgConfirm_(chatId, 'Set the company ID of ' + rowToStudent_(getStudentRow_(pf.student_code)).full_name + ' to ' + pf.new_code + '?', { kind: 'cid', args: { old: pf.student_code, neu: pf.new_code, name: rowToStudent_(getStudentRow_(pf.student_code)).full_name } }); }
      else tgStudentAction_(chatId, 'cid', pf.student_code);
      return true;
    case 'event_attendance': tgShowEvents_(chatId); return true;
    case 'create_competition': case 'competition_entries': return tgCompFromForm_(chatId, fa);
    case 'add_due': return tgAddDueCard_(chatId, pf);
    case 'add_prospect':
      tgSend_(chatId, 'Parent demo rounds are still done on the dashboard.');
      return true;
  }
  return false;
}

// ── Who owes ─────────────────────────────────────────────────

function tgShowPending_(chatId) {
  const items = withReadCache_(() => pendingRows_(null));
  const by = {};
  items.forEach(i => { const e = by[i.student_code] || (by[i.student_code] = { name: i.student_name, dropped: i.student_status === 'DROPPED', total: 0 }); e.total += i.outstanding; });
  const list = Object.keys(by).map(k => by[k]).sort((a, b) => b.total - a.total);
  if (!list.length) { tgSend_(chatId, 'Nobody owes anything. 🎉'); return; }
  const total = list.reduce((s, e) => s + e.total, 0);
  const L = [list.length + ' students owe ' + tgInr_(total) + ' in all:'];
  list.slice(0, 40).forEach((e, i) => L.push((i + 1) + '. ' + e.name + (e.dropped ? ' (dropped)' : '') + ' — ' + tgInr_(e.total)));
  if (list.length > 40) L.push('… and ' + (list.length - 40) + ' more (say "report" for the full PDF).');
  tgSend_(chatId, L.join('\n'));
}

// ── Undo a payment ───────────────────────────────────────────

function tgShowUndo_(chatId) {
  const names = {};
  getAllRows_(SH.STUDENTS).forEach(r => { names[r[COL.STUDENTS.STUDENT_CODE - 1]] = r[COL.STUDENTS.FULL_NAME - 1]; });
  const pays = getAllRows_(SH.PAYMENTS).filter(r => !String(r[COL.PAYMENTS.PAYMENT_ID - 1]).startsWith('VOID') && Number(r[COL.PAYMENTS.AMOUNT - 1]) > 0).slice(-8).reverse();
  const discounts = withReadCache_(() => getDiscounts()).slice(0, 4);
  if (!pays.length && !discounts.length) { tgSend_(chatId, 'No payments recorded yet.'); return; }
  tgSend_(chatId, 'Which payment' + (discounts.length ? ' or discount' : '') + ' was a mistake? (latest first)', pays.map(r => [{
    text: (names[r[COL.PAYMENTS.STUDENT_CODE - 1]] || r[COL.PAYMENTS.STUDENT_CODE - 1]) + ' · ' + tgInr_(r[COL.PAYMENTS.AMOUNT - 1]) + ' · ' + fmtDate_(r[COL.PAYMENTS.DATE - 1]),
    callback_data: 'up:' + r[COL.PAYMENTS.PAYMENT_ID - 1] }]).concat(discounts.map(d => [{ text: '🎁 ' + d.student_name + ' · ' + tgInr_(d.amount) + ' discount · ' + d.date, callback_data: 'du:' + d.adjustment_id }])));
}

function tgUndoPreview_(chatId, paymentId) {
  const pv = previewCancelPayment(paymentId);
  const L = ['Cancel payment ' + pv.payment_id + '?', pv.student_name + ' · ' + tgInr_(pv.amount) + ' · ' + pv.method + ' · ' + pv.date];
  (pv.charges_restored || []).forEach(c => L.push('• ' + c.label + ' becomes pending again: ' + tgInr_(c.amount_freed)));
  L.push('Owed by ' + pv.student_name.split(' ')[0] + ': ' + tgInr_(pv.current_outstanding) + ' → ' + tgInr_(pv.new_outstanding));
  tgConfirm_(chatId, L.join('\n'), { kind: 'undo', args: { payment_id: pv.payment_id, amount: pv.amount, name: pv.student_name } });
}

// ── Events ───────────────────────────────────────────────────

function tgShowEvents_(chatId) {
  const evs = withReadCache_(() => getEventList());
  const annual = evs.filter(e => e.type === 'ANNUAL').slice(-8).reverse();
  const demo = evs.filter(e => e.type === 'DEMO').length;
  const kb = annual.map(e => [{ text: '🎉 ' + e.name + ' · ' + e.date + ' · ' + tgInr_(e.amount), callback_data: 'ev:' + e.event_id }]);
  kb.push([{ text: '➕ New event', callback_data: 'mn:newevent' }, { text: '🏆 Competitions', callback_data: 'mn:comp' }]);
  tgSend_(chatId, (annual.length ? 'Events (tap one):' : 'No events yet.') + (demo ? '\n(' + demo + ' parent demo round(s) are on the dashboard.)' : ''), kb);
}

function tgStartNewEvent_(chatId, arg) {
  if (!arg) {
    tgSetState_({ kind: 'new_event' });
    tgSend_(chatId, 'Send the event name, date and fee, like:\nAnnual Day 2026-12-20 500\n(everyone is charged the fee; you then mark who is not taking part.)');
    return;
  }
  const m = /^(.*?)\s+(\d{4}-\d{2}-\d{2}|today)\s+(?:₹|rs\.?\s*)?(\d{2,6})\s*$/i.exec(arg.trim());
  if (!m || m[1].trim().length < 2) {
    tgSetState_({ kind: 'new_event' });
    tgSend_(chatId, 'I need: name, date (YYYY-MM-DD or "today") and fee. Example: Annual Day 2026-12-20 500');
    return;
  }
  tgClearState_();
  const date = /today/i.test(m[2]) ? tgToday_() : m[2];
  const pv = previewCreateEvent(m[1].trim(), date, Number(m[3]));
  tgConfirm_(chatId, 'Create event "' + pv.name + '" on ' + pv.date + '?\nFee ' + tgInr_(pv.amount) + ' for each of ' + pv.continuing_count + ' students = ' + tgInr_(pv.total_amount) + '.\nEveryone starts as enrolled; you mark the ones not taking part afterwards.',
    { kind: 'new_event', args: { name: pv.name, date: pv.date, amount: pv.amount } });
}

function tgShowEvent_(chatId, eventId) {
  const d = withReadCache_(() => getEventDetails(eventId));
  const taking = d.students.filter(s => s.attendance_status !== 'ABSENT').length;
  const unpaid = d.students.filter(s => s.attendance_status !== 'ABSENT' && s.outstanding > 0).length;
  tgSend_(chatId, [
    '🎉 ' + d.event.name + ' · ' + d.event.date + ' · fee ' + tgInr_(d.event.amount),
    'Taking part: ' + taking + ' · Not enrolled: ' + d.totals.number_absent,
    'Expected ' + tgInr_(d.totals.expected) + ' · Collected ' + tgInr_(d.totals.collected) + ' · Still owed ' + tgInr_(d.totals.outstanding),
    unpaid + ' students have not paid yet.',
    '\nTo collect a fee just type it: "Rahul paid 500 for event".'
  ].join('\n'), [
    [{ text: '🚫 Mark not enrolled', callback_data: 'en:not:' + eventId }, { text: '↩ Enrol back', callback_data: 'en:back:' + eventId }],
    [{ text: '💸 Lower a fee', callback_data: 'en:fee:' + eventId }, { text: '📋 Who has not paid', callback_data: 'en:due:' + eventId }]
  ]);
}

function tgEventAction_(chatId, what, eventId) {
  if (what === 'due') {
    const d = withReadCache_(() => getEventDetails(eventId));
    const L = d.students.filter(s => s.attendance_status !== 'ABSENT' && s.outstanding > 0).sort((a, b) => String(a.full_name).localeCompare(String(b.full_name)));
    tgSend_(chatId, L.length ? (L.length + ' students have not paid for ' + d.event.name + ':\n' + L.map(s => '• ' + s.full_name + ' — ' + tgInr_(s.outstanding)).join('\n')) : 'Everyone taking part has paid. 🎉');
    return;
  }
  const kind = { not: 'ev_not', back: 'ev_back', fee: 'ev_fee' }[what];
  tgSetState_({ kind, event_id: eventId });
  tgSend_(chatId, {
    not: 'Send the names of students who are NOT taking part, separated by commas or new lines.',
    back: 'Send the names of students to enrol again (their fee comes back).',
    fee: 'Send the lower fee and the names, like:\n300 Rahul, Aarav Patil, Sunita\n(only lowering is possible here.)'
  }[what]);
}

function tgEventNames_(chatId, st, t) {
  let amount = null, namesText = t;
  if (st.kind === 'ev_fee') {
    const m = /^\s*(?:₹|rs\.?\s*)?(\d{1,6})\b[\s:,-]*([\s\S]*)$/i.exec(t);
    if (!m || !m[2].trim()) { tgSend_(chatId, 'Please start with the fee, then the names. Example: 300 Rahul, Aarav'); return; }
    amount = Number(m[1]); namesText = m[2];
    if (amount <= 0) { tgSend_(chatId, 'The fee must be more than 0.'); return; }
  }
  tgClearState_();
  const d = withReadCache_(() => getEventDetails(st.event_id));
  const inEvent = {}; d.students.forEach(s => { inEvent[s.student_code] = s; });
  const r = tgResolveNames_(namesText);
  const extra = [], codes = [], shown = [];
  r.ok.forEach(o => {
    const es = inEvent[o.code];
    if (!es) { extra.push(o.name + ' is not part of this event.'); return; }
    if (st.kind === 'ev_not') {
      if (es.attendance_status === 'ABSENT') { extra.push(o.name + ' is already not enrolled.'); return; }
      if (es.allocated > 0) { extra.push(o.name + ' already paid ' + tgInr_(es.allocated) + ', so I cannot mark them (refund is your call).'); return; }
    } else if (st.kind === 'ev_back') {
      if (es.attendance_status !== 'ABSENT') { extra.push(o.name + ' is already enrolled.'); return; }
    } else {
      if (es.attendance_status === 'ABSENT') { extra.push(o.name + ' is not enrolled, skipped.'); return; }
      const net = es.charge_amount - es.cancelled;
      if (net <= amount) { extra.push(o.name + ' already pays ' + tgInr_(net) + ' (not more than ' + tgInr_(amount) + ').'); return; }
      if (es.allocated > amount) { extra.push(o.name + ' already paid ' + tgInr_(es.allocated) + ', more than the new fee.'); return; }
    }
    codes.push(o.code); shown.push(o.name);
  });
  const problems = tgProblemsText_(r, extra);
  if (!codes.length) { tgSend_(chatId, 'Nothing to change.' + (problems ? '\n' + problems : '')); return; }
  const head = {
    ev_not: 'Mark ' + codes.length + ' students NOT enrolled in ' + d.event.name + '? Their event fee is cancelled (recorded, not deleted).',
    ev_back: 'Enrol ' + codes.length + ' students again in ' + d.event.name + '? Their event fee comes back.',
    ev_fee: 'Lower the ' + d.event.name + ' fee to ' + tgInr_(amount) + ' for ' + codes.length + ' students? The difference is cancelled (recorded, not deleted).'
  }[st.kind];
  tgConfirm_(chatId, head + '\n' + shown.map(n => '• ' + n).join('\n') + (problems ? '\n\n' + problems : ''),
    { kind: st.kind, args: { event_id: st.event_id, codes, amount } });
}