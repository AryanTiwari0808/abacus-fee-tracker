// ============================================================
// TelegramComp.gs — Competitions from Telegram (opt-in events with a category per child).
// Every change is shown on a card and written only after the owner taps Yes (tgConfirm_ / tgExecute_).
// ============================================================

// "Beginner", "begginer", "jr 2", "junior2", "level 3", "lvl3", "L3" anywhere in a piece of text.
const TG_CAT_RE_ = /\b(beg\w{2,7}r|jr\.?\s*[1-4]|junior\s*[1-4]|(?:level|lvl|lv|l)\.?\s*\d{1,2})\b/i;

/** "Rahul Patil beginner 3200" -> { name, category, fee } (category '' when none; fee null when none). */
function tgParseEntry_(piece) {
  let s = String(piece || '').replace(/[₹]/g, ' ').replace(/\brs\.?\b/ig, ' ').trim();
  let fee = null;
  const fm = /(?:^|\s)(\d{3,6})\s*$/.exec(s);
  if (fm) { fee = Number(fm[1]); s = s.slice(0, fm.index).trim(); }
  let category = '';
  const cm = TG_CAT_RE_.exec(s);
  if (cm) { category = normalizeCategory_(cm[1].replace(/\s+/g, ' ')); s = (s.slice(0, cm.index) + ' ' + s.slice(cm.index + cm[0].length)).replace(/\s+/g, ' ').replace(/^[\s\-:]+|[\s\-:]+$/g, ''); }
  return { name: s.trim(), category, fee, rawCategory: cm ? cm[1] : '' };
}

/**
 * Whole message -> list of { name, category, fee, rawCategory }.
 * Accepts "Rahul beginner, Aarav jr2 3200" and grouped lines like "Level 2: Sunita, Rohan".
 */
function tgParseEntries_(text) {
  const out = [];
  String(text || '').split(/\n+/).forEach(line => {
    line = line.replace(/^\s*(?:[-•*]|\d+[.)])\s*/, '');
    if (!line.trim()) return;
    let group = null, rest = line;
    const g = /^\s*([A-Za-z][A-Za-z.\s]{1,12}?\d?)\s*[:\-–]\s*(.+)$/.exec(line);
    if (g && normalizeCategory_(g[1].replace(/\s+/g, ' ').trim())) { group = normalizeCategory_(g[1].replace(/\s+/g, ' ').trim()); rest = g[2]; }
    rest.split(/[,;]+/).forEach(piece => {
      if (!piece.trim()) return;
      const e = tgParseEntry_(piece);
      if (group && !e.category) e.category = group;
      out.push(e);
    });
  });
  return out;
}

// ── Lists and details ────────────────────────────────────────

function tgShowComps_(chatId) {
  const l = withReadCache_(() => getCompetitionList()).slice(-8).reverse();
  const kb = l.map(e => [{ text: '🏆 ' + e.name + ' · ' + e.date + ' · ' + tgInr_(e.total), callback_data: 'cp:' + e.event_id }]);
  kb.push([{ text: '➕ New competition', callback_data: 'mn:newcomp' }]);
  tgSend_(chatId, l.length ? 'Competitions (tap one):' : 'No competition yet. Nobody is charged until you enter them.', kb);
}

function tgShowComp_(chatId, eventId) {
  const d = withReadCache_(() => getCompetitionDetails(eventId));
  const cats = compCategories_().filter(c => d.totals.by_category[c]).map(c => c + ' ' + d.totals.by_category[c]).join(' · ');
  tgSend_(chatId, [
    '🏆 ' + d.event.name + ' · ' + d.event.date,
    'Standard fee ' + tgInr_(d.event.total) + (d.event.paper ? ' (participation ' + tgInr_(d.event.participation) + ' + practice paper ' + tgInr_(d.event.paper) + ')' : ''),
    'Entered: ' + d.totals.entrants + (d.totals.withdrawn ? ' (' + d.totals.withdrawn + ' taken out)' : '') + (cats ? '\n' + cats : ''),
    'Expected ' + tgInr_(d.totals.expected) + ' · Collected ' + tgInr_(d.totals.collected) + ' · Still owed ' + tgInr_(d.totals.owed),
    '\nTo collect a fee type it: "Rahul paid 3000 for competition".'
  ].join('\n'), [
    [{ text: '➕ Enter students', callback_data: 'cn:add:' + eventId }, { text: '➖ Take out', callback_data: 'cn:out:' + eventId }],
    [{ text: '📋 Who entered', callback_data: 'cn:list:' + eventId }, { text: '⏳ Not paid yet', callback_data: 'cn:due:' + eventId }]
  ]);
}

function tgCompAction_(chatId, what, eventId) {
  if (what === 'list' || what === 'due') {
    const d = withReadCache_(() => getCompetitionDetails(eventId));
    const act = d.entries.filter(e => e.status === 'ACTIVE' && (what === 'list' || e.owed > 0));
    if (!act.length) { tgSend_(chatId, what === 'list' ? 'Nobody is entered yet.' : 'Everyone entered has paid. 🎉'); return; }
    const L = [what === 'list' ? act.length + ' entered in ' + d.event.name + ':' : act.length + ' have not paid for ' + d.event.name + ':'];
    compCategories_().forEach(c => {
      const g = act.filter(e => e.category === c).sort((a, b) => String(a.full_name).localeCompare(String(b.full_name)));
      if (!g.length) return;
      L.push('\n' + c + ' (' + g.length + ')');
      g.forEach(e => L.push((e.owed <= 0 ? '✅ ' : '⏳ ') + e.full_name + (e.current_level && e.current_level !== c ? ' [now ' + e.current_level + ']' : '') + ' — ' + (what === 'due' ? tgInr_(e.owed) : tgInr_(e.paid + e.owed))));
    });
    tgSend_(chatId, L.join('\n'));
    return;
  }
  tgSetState_({ kind: what === 'add' ? 'comp_add' : 'comp_out', event_id: eventId });
  tgSend_(chatId, what === 'add'
    ? 'Send who is taking part and in which category. Examples:\nRahul Patil beginner, Aarav level 2, Sunita jr3\nor grouped:\nBeginner: Rahul, Aarav\nLevel 2: Sunita, Rohan\nAdd a number after a name only if that child\'s total fee is different (Rahul level 2 3500).'
    : 'Send the names of the students to take OUT of the competition (their unpaid fee is cancelled).');
}

// ── Creating ─────────────────────────────────────────────────

function tgStartNewComp_(chatId, arg) {
  const help = 'Send: name, date, fee. Examples:\nDistrict Competition 2027-01-03 3000\nDistrict Competition 2027-01-03 2200 800\n(one number = total fee; two numbers = participation fee + practice paper fee. Nobody is charged until you enter them.)';
  if (!arg) { tgSetState_({ kind: 'comp_new' }); tgSend_(chatId, help); return; }
  const m = /^(.*?)\s+(\d{4}-\d{2}-\d{2}|today)\s+(?:₹|rs\.?\s*)?(\d{3,6})(?:\s*(?:\+|and|,|\s)\s*(?:₹|rs\.?\s*)?(\d{2,6}))?\s*$/i.exec(arg.trim());
  if (!m || m[1].trim().length < 2) { tgSetState_({ kind: 'comp_new' }); tgSend_(chatId, 'I need a name, a date (YYYY-MM-DD) and the fee.\n' + help); return; }
  tgClearState_();
  tgCompCreateConfirm_(chatId, m[1].trim(), /today/i.test(m[2]) ? tgToday_() : m[2], Number(m[3]), m[4] ? Number(m[4]) : 0);
}

function tgCompCreateConfirm_(chatId, name, date, part, paper) {
  const pv = previewCreateCompetition(name, date, part, paper);
  tgConfirm_(chatId, 'Create competition "' + pv.name + '" on ' + pv.date + '?\nFee ' + tgInr_(pv.total) + (pv.paper ? ' (participation ' + tgInr_(pv.participation) + ' + practice paper ' + tgInr_(pv.paper) + ')' : '') + '.\nNobody is charged yet. You enter the children who take part, with their category.',
    { kind: 'comp_new', args: { name: pv.name, date: pv.date, participation: pv.participation, paper: pv.paper } });
}

// ── Entering ─────────────────────────────────────────────────

/** items: [{name, category, fee, rawCategory}] -> one confirm card (or a message when nothing can be done). */
function tgCompEntriesCard_(chatId, eventId, items) {
  const payBy = {};
  const entries = [], problems = [], seen = {};
  items.forEach(it => {
    const q = String(it.name || '').trim();
    if (!q) return;
    if (!it.category) { problems.push('No category for "' + q + '"' + (it.rawCategory ? ' ("' + it.rawCategory + '" is not valid)' : '') + '. Use Beginner, Jr1-Jr4 or Level 1-5.'); return; }
    let found = findStudent(q).filter(s => s.status !== STUDENT_STATUS.DROPPED);
    if (found.length > 1) { const ex = found.filter(s => normalizeName_(s.full_name) === normalizeName_(q)); if (ex.length === 1) found = ex; }
    if (!found.length) { problems.push('Not found: ' + q); return; }
    if (found.length > 1) { problems.push('More than one "' + q + '": ' + found.slice(0, 4).map(s => s.full_name).join(' / ') + ' (send the fuller name)'); return; }
    if (seen[found[0].student_code]) return; seen[found[0].student_code] = 1;
    entries.push({ student_code: found[0].student_code, category: it.category, fee: it.fee });
    if (it.paid) payBy[found[0].student_code] = { amount: Number(it.paid), method: it.method || 'UPI' };
  });
  if (!entries.length) { tgSend_(chatId, 'Nobody could be entered.\n' + problems.join('\n')); return; }
  const pl = previewEnrolCompetition(eventId, entries);
  pl.refused.forEach(x => problems.push((x.full_name || x.student_code) + ': ' + x.reason));
  if (!pl.todo.length) { tgSend_(chatId, 'Nothing to enter.\n' + problems.join('\n')); return; }
  const L = ['Enter ' + pl.todo.length + ' in "' + pl.event.name + '" (' + pl.event.date + ')?'];
  pl.todo.forEach(t => L.push('• ' + t.full_name + ' — ' + t.category + (t.current_level && t.current_level !== t.category ? ' (now ' + t.current_level + ')' : '') + ' — ' + tgInr_(t.total) +
    (t.replaces ? ' [changes ' + t.replaces.category + ' ' + tgInr_(t.replaces.total) + ']' : '') + (payBy[t.student_code] ? ' · paid ' + tgInr_(payBy[t.student_code].amount) : '')));
  L.push('Total to collect: ' + tgInr_(pl.total));
  const pays = pl.todo.filter(t => payBy[t.student_code]).map(t => ({ student_code: t.student_code, name: t.full_name, amount: payBy[t.student_code].amount, method: payBy[t.student_code].method }));
  if (pays.length) L.push('After you tap Yes I will prepare the payment' + (pays.length > 1 ? 's' : '') + ' (' + tgInr_(pays.reduce((s, x) => s + x.amount, 0)) + ') for you to approve separately.');
  if (problems.length) L.push('\nNot included:\n' + problems.join('\n'));
  tgConfirm_(chatId, L.join('\n'), { kind: 'comp_enrol', args: { event_id: eventId, name: pl.event.name, entries: pl.todo.map(t => ({ student_code: t.student_code, category: t.category, fee: t.total })), pays, chat: chatId } });
}

function tgCompOutCard_(chatId, eventId, text) {
  const r = tgResolveNames_(text);
  const pl = r.ok.length ? previewWithdrawCompetition(eventId, r.ok.map(x => x.code)) : null;
  const extra = pl ? pl.refused.map(x => (x.full_name || x.student_code) + ': ' + x.reason) : [];
  const prob = tgProblemsText_(r, extra);
  if (!pl || !pl.todo.length) { tgSend_(chatId, 'Nobody to take out.' + (prob ? '\n' + prob : '')); return; }
  tgConfirm_(chatId, 'Take ' + pl.todo.length + ' out of "' + pl.event.name + '"?\n' + pl.todo.map(e => '• ' + e.full_name + ' (' + e.category + ') — ' + tgInr_(e.owed) + ' cancelled').join('\n') + (prob ? '\n\nNot included:\n' + prob : ''),
    { kind: 'comp_out', args: { event_id: eventId, name: pl.event.name, codes: pl.todo.map(e => e.student_code) } });
}

// ── State / callbacks / execute / chat ───────────────────────

function tgCompState_(chatId, st, t) {
  if (st.kind === 'comp_need') return tgCompNeedState_(chatId, st, t);
  if (st.kind === 'comp_new') return tgStartNewComp_(chatId, t);
  if (st.kind === 'comp_add') {
    const items = tgParseEntries_(t);
    if (!items.length) { tgSend_(chatId, 'I could not read that. Example: Rahul Patil beginner, Aarav level 2'); return; }
    tgClearState_();
    return tgCompEntriesCard_(chatId, st.event_id, items);
  }
  if (st.kind === 'comp_out') { tgClearState_(); return tgCompOutCard_(chatId, st.event_id, t); }
}

function tgCompCallback_(chatId, data) {
  let m;
  if ((m = /^cp:(.+)$/.exec(data))) { tgShowComp_(chatId, m[1]); return true; }
  if ((m = /^cn:(add|out|list|due):(.+)$/.exec(data))) { tgCompAction_(chatId, m[1], m[2]); return true; }
  return false;
}

function tgExecuteComp_(a) {
  const by = tgOwnerEmail_(), x = a.args || {};
  switch (a.kind) {
    case 'comp_new': {
      const r = createCompetition(x.name, x.date, x.participation, x.paper, by);
      if (x.then && x.then.items) { const th = x.then; _tgAfter_ = () => tgCompEntriesCard_(th.chat, r.event_id, th.items); }
      return 'Competition "' + r.name + '" created (' + tgInr_(r.total) + ' per child). Open /competition to enter students.';
    }
    case 'comp_enrol': {
      const r = enrolCompetition(x.event_id, x.entries, by);
      if ((x.pays || []).length) _tgAfter_ = () => tgCompSendPayments_(x.chat, x.event_id, x.pays);
      return r.entered + ' entered in ' + x.name + ' (' + tgInr_(r.total) + ' now pending).' + (r.refused.length ? '\nSkipped: ' + r.refused.map(f => (f.full_name || f.student_code) + ' (' + f.reason + ')').join('; ') : '');
    }
    case 'comp_out': {
      const r = withdrawCompetition(x.event_id, x.codes, by);
      return r.withdrawn + ' taken out of ' + x.name + '; ' + tgInr_(r.cancelled_total) + ' cancelled.' + (r.refused.length ? '\nNot changed: ' + r.refused.map(f => (f.full_name || f.student_code) + ' (' + f.reason + ')').join('; ') : '');
    }
    case 'add_due': {
      const r = addDue(x.code, { amount: x.amount, is_book: x.is_book, reason: x.reason, expected_current: x.current }, by);
      return x.name + ': ' + tgInr_(r.amount) + ' added (' + r.label + '). Owes ' + tgInr_(r.before) + ' → ' + tgInr_(r.after) + '.';
    }
    default: throw new Error('Unknown action.');
  }
}

let _tgAfter_ = null;
/** Runs once after a confirm tap has been answered (used to chain the next card). */
function tgAfterConfirm_() { const f = _tgAfter_; _tgAfter_ = null; if (f) f(); }

/** After entering students: prepare each payment against the student's competition fee. The owner still taps Approve. */
function tgCompSendPayments_(chatId, eventId, pays) {
  const ent = withReadCache_(() => getCompetitionDetails(eventId)).entries.filter(e => e.status === 'ACTIVE');
  pays.forEach(p => {
    const e = ent.find(z => z.student_code === p.student_code);
    if (!e) { tgSend_(chatId, p.name + ' is not entered, so I did not prepare the payment.'); return; }
    const res = withReadCache_(() => toolProposePayment_({ student_code: p.student_code, amount: p.amount, method: p.method, target_item: e.charge_id }, tgOwnerEmail_()));
    if (res.proposal) tgSendProposal_(chatId, res.proposal); else tgSend_(chatId, 'Could not prepare the payment for ' + p.name + ': ' + (res.error || 'unknown'));
  });
}

/** The assistant understood a plain-language request (see Chat.gs open_form kinds). Returns true when handled. */
function tgCompFromForm_(chatId, fa) {
  const pf = fa.prefill || {};
  if (fa.kind === 'create_competition') {
    if (pf.name && pf.date && pf.participation_fee != null) { tgCompCreateConfirm_(chatId, pf.name, pf.date, pf.participation_fee, pf.paper_fee || 0); return true; }
    tgStartNewComp_(chatId, ''); return true;
  }
  if (fa.kind === 'competition_entries') {
    const items = (pf.entries || []).map(e => ({ name: e.name, category: e.category || '', fee: e.fee || null, rawCategory: e.raw_category || '', paid: e.paid || null, method: e.method || '' }));
    const list = withReadCache_(() => getCompetitionList());
    let ev = list.length ? list[list.length - 1] : null;
    if (pf.event_name && list.length) { const q = String(pf.event_name).toLowerCase(); const hit = list.filter(e => e.name.toLowerCase().indexOf(q) >= 0 || q.indexOf(e.name.toLowerCase()) >= 0); if (hit.length) ev = hit[hit.length - 1]; }
    if (!ev) {
      return tgCompNeedEvent_(chatId, { name: pf.event_name || '', date: pf.event_date || '', fee: pf.event_fee || null, paper: pf.event_paper_fee || 0, items });
    }
    if (!items.length) { tgCompAction_(chatId, 'add', ev.event_id); return true; }
    tgCompEntriesCard_(chatId, ev.event_id, items); return true;
  }
  return false;
}

// ── No competition yet: set it up from what the owner said, asking only for what is missing ──

function tgCompNextName_() { return 'Event #' + (withReadCache_(() => getCompetitionList()).length + 1); }

function tgParseEventInfo_(text) {
  let s = String(text || ''), date = '', fee = null, paper = 0;
  const iso = /\b(\d{4}-\d{2}-\d{2})\b/.exec(s);
  const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  if (iso) { date = iso[1]; s = s.replace(iso[0], ' '); }
  else {
    const m = /\b(\d{1,2})(?:st|nd|rd|th)?\s*(?:of\s+)?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?,?\s*(\d{4})?\b/i.exec(s);
    if (m) {
      const now = new Date(); let y = m[3] ? Number(m[3]) : now.getFullYear();
      const mi = MON.indexOf(m[2].toLowerCase());
      if (!m[3] && new Date(y, mi, Number(m[1])) < new Date(now.getFullYear(), now.getMonth(), now.getDate())) y++;
      date = y + '-' + String(mi + 1).padStart(2, '0') + '-' + String(Number(m[1])).padStart(2, '0');
      s = s.replace(m[0], ' ');
    }
  }
  const nums = (s.match(/\b\d{3,6}\b/g) || []).map(Number);
  if (nums.length) { fee = nums[0]; if (nums[1]) paper = nums[1]; }
  const name = s.replace(/\b\d{3,6}\b/g, ' ').replace(/(?:₹|rs\.?|fee|fees|date|on|is|the|of|for)\b/ig, ' ').replace(/[^A-Za-z#0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  return { date, fee, paper, name: name.length >= 3 ? name : '' };
}

function tgCompNeedEvent_(chatId, st) {
  const name = st.name || tgCompNextName_();
  if (st.date && st.fee) {
    try { assertValidDate_(st.date); } catch (e) { st.date = ''; }
  }
  if (!(st.date && st.fee)) {
    tgSetState_({ kind: 'comp_need', name: st.name || '', date: st.date || '', fee: st.fee || null, paper: st.paper || 0, items: st.items || [] });
    const miss = [!st.date ? 'the event date' : '', !st.fee ? 'the fee per child (one total, or participation + practice paper)' : ''].filter(Boolean).join(' and ');
    tgSend_(chatId, 'There is no competition yet, so I will create "' + name + '" first. Please send ' + miss + '. Example: 3 Jan 2027, 3250' + (st.name ? '' : '\n(or add a name if you want one other than "' + name + '")'));
    return true;
  }
  tgClearState_();
  const pv = previewCreateCompetition(name, st.date, st.fee, st.paper || 0);
  tgConfirm_(chatId, 'No competition exists yet. Create "' + pv.name + '" on ' + pv.date + '?\nFee ' + tgInr_(pv.total) + (pv.paper ? ' (participation ' + tgInr_(pv.participation) + ' + practice paper ' + tgInr_(pv.paper) + ')' : '') + ' per child. Nobody is charged until entered.' +
    ((st.items || []).length ? '\n\nNext I will show the entry card for: ' + st.items.map(i => i.name).join(', ') + '.' : ''),
    { kind: 'comp_new', args: { name: pv.name, date: pv.date, participation: pv.participation, paper: pv.paper, then: (st.items || []).length ? { items: st.items, chat: chatId } : null } });
  return true;
}

function tgCompNeedState_(chatId, st, t) {
  const info = tgParseEventInfo_(t);
  tgCompNeedEvent_(chatId, { name: info.name || st.name, date: info.date || st.date, fee: info.fee || st.fee, paper: info.paper || st.paper, items: st.items });
}

// ── Add a due (missed book, earlier dues, "he actually owes N") ──

function tgAddDueCard_(chatId, pf) {
  const code = pf.student_code;
  const pv = previewAddDue(code, { amount: pf.amount, target_balance: pf.target_balance, is_book: pf.is_book });
  const first = pv.full_name.split(' ')[0];
  if (pv.kind === 'NONE') {
    if (pv.note === 'already_equal') { tgSend_(chatId, first + ' already owes exactly ' + tgInr_(pv.current) + '. Nothing to add.'); return true; }
    tgSend_(chatId, first + ' owes ' + tgInr_(pv.current) + ' now, which is MORE than the ' + tgInr_(pv.target) + ' you said. I cannot raise it; to reduce it you can write off ' + tgInr_(pv.current - pv.target) + ' (tap Write off below).');
    tgShowStudent_(chatId, code);
    return true;
  }
  tgConfirm_(chatId, 'Add a due for ' + pv.full_name + '?\n' + pv.label + ': ' + tgInr_(pv.amount) + '\nOwes ' + tgInr_(pv.current) + ' → ' + tgInr_(pv.new_balance) +
    (pv.book_already_charged ? '\n(' + pv.current_level + ' book is already charged, so this is recorded as earlier dues.)' : ''),
    { kind: 'add_due', args: { code, name: pv.full_name, amount: pv.amount, is_book: !!pf.is_book, reason: pf.reason || '', current: pv.current } });
  return true;
}