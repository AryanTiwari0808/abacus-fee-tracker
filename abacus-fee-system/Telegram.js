// ============================================================
// Telegram.gs — Telegram front-end for the fee assistant.
//
// What it does
//   Owner types or says a payment, or sends a payment screenshot -> the bot replies with a
//   summary and Approve / Cancel buttons. Money is changed ONLY by the existing commit(token)
//   after the owner taps Approve. Nothing here writes money directly.
//
// Safety
//   * Only the Telegram account whose numeric ID is in Script Property TELEGRAM_OWNER_ID is served
//     (private chat only). Everyone else is ignored silently.
//   * Webhook address carries a secret (TELEGRAM_SECRET). Wrong or missing secret = ignored.
//   * Every Telegram update is processed once (update_id de-duplication), so Telegram retries
//     can never record a payment twice. Approve / Cancel taps are also claimed once per token.
//
// Script Properties used
//   TELEGRAM_BOT_TOKEN   from @BotFather (never paste it anywhere else)
//   TELEGRAM_OWNER_ID    the owner's numeric Telegram ID (run telegramFindMyId)
//   TELEGRAM_SECRET      made by telegramSetWebhook (webhook mode only)
//   TELEGRAM_WEBHOOK_URL the /exec address of the "Anyone" deployment (webhook mode only)
//   TELEGRAM_OFFSET      used by polling mode
// ============================================================

const TG_API_ = 'https://api.telegram.org/';
const TG_MAX_MSG_ = 3900;
const TG_HIST_KEY_ = 'tg_hist';
const TG_MAX_FILE_BYTES_ = 8 * 1024 * 1024;

/** Whose private chat is being handled now. Each person has their own conversation and waiting question. */
let _tgChat_ = '';

/** Test hook (only code inside this project can set it). */
var TG_FETCH_OVERRIDE_ = null;

// ── Small helpers ────────────────────────────────────────────

function tgProp_(k) { return (PropertiesService.getScriptProperties().getProperty(k) || '').trim(); }
function tgOwnerEmail_() { return tgProp_('OWNER_EMAIL'); }

/** Indian digit grouping: 1234567 -> 12,34,567 */
function tgInr_(n) {
  const s = String(Math.round(Number(n) || 0));
  const neg = s[0] === '-';
  const d = neg ? s.slice(1) : s;
  const last3 = d.slice(-3);
  const rest = d.slice(0, -3);
  const grouped = rest ? rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + last3 : last3;
  return (neg ? '-' : '') + '₹' + grouped;
}

function tgSame_(a, b) {
  a = String(a); b = String(b);
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/**
 * The one place that talks to Telegram. Google's own connection errors can contain the full address,
 * and the address contains the bot token, so that text is never passed on.
 */
function tgFetch_(req) {
  try {
    if (typeof TG_FETCH_OVERRIDE_ === 'function') return TG_FETCH_OVERRIDE_(req);
    const opt = { method: req.method, muteHttpExceptions: true };
    if (req.contentType) opt.contentType = req.contentType;
    if (req.payload) opt.payload = req.payload;
    return UrlFetchApp.fetch(req.url, opt);
  } catch (e) {
    throw new Error('Could not reach Telegram. Please try again in a minute.');
  }
}

/** Telegram Bot API call. The token is never logged or returned in an error. */
function tgCall_(method, payload) {
  const token = tgProp_('TELEGRAM_BOT_TOKEN');
  if (!token) throw new Error('TELEGRAM_BOT_TOKEN is not set in Script Properties.');
  const req = {
    url: TG_API_ + 'bot' + token + '/' + method, method: 'post', contentType: 'application/json',
    payload: JSON.stringify(payload || {}), muteHttpExceptions: true
  };
  const resp = tgFetch_(req);
  const text = resp.getContentText();
  let data = null;
  try { data = JSON.parse(text); } catch (e) { data = null; }
  if (resp.getResponseCode() !== 200 || !data || !data.ok) {
    const why = String((data && data.description) || text || 'no answer').split(token).join('***').substring(0, 200);
    throw new Error('Telegram ' + method + ' failed: ' + why);
  }
  return data.result;
}

/** Download a Telegram file and return { b64, bytes }. */
function tgDownload_(fileId) {
  const token = tgProp_('TELEGRAM_BOT_TOKEN');
  const info = tgCall_('getFile', { file_id: fileId });
  if (info.file_size && info.file_size > TG_MAX_FILE_BYTES_) throw new Error('That file is too big (over 8 MB). Please send a smaller one.');
  const url = TG_API_ + 'file/bot' + token + '/' + info.file_path;
  const resp = tgFetch_({ url: url, method: 'get' });
  if (resp.getResponseCode() !== 200) throw new Error('Could not download the file from Telegram.');
  const bytes = resp.getContent();
  if (bytes.length > TG_MAX_FILE_BYTES_) throw new Error('That file is too big (over 8 MB). Please send a smaller one.');
  return { b64: Utilities.base64Encode(bytes), bytes: bytes.length };
}

function tgChunks_(text) {
  let t = String(text == null ? '' : text);
  if (!t.trim()) t = '…';
  const out = [];
  while (t.length > TG_MAX_MSG_) {
    let cut = t.lastIndexOf('\n', TG_MAX_MSG_);
    if (cut < TG_MAX_MSG_ / 2) cut = TG_MAX_MSG_;
    out.push(t.slice(0, cut));
    t = t.slice(cut).replace(/^\n/, '');
  }
  out.push(t);
  return out;
}

function tgSend_(chatId, text, keyboard) {
  const chunks = tgChunks_(text);
  let last = null;
  chunks.forEach((c, i) => {
    const body = { chat_id: chatId, text: c, disable_web_page_preview: true };
    if (keyboard && keyboard.length && i === chunks.length - 1) body.reply_markup = { inline_keyboard: keyboard };
    last = tgCall_('sendMessage', body);
  });
  return last;
}

/** Replace a message's text and remove its buttons (or give it new ones). */
function tgEdit_(chatId, messageId, text, keyboard) {
  try {
    tgCall_('editMessageText', {
      chat_id: chatId, message_id: messageId, text: tgChunks_(text)[0], disable_web_page_preview: true,
      reply_markup: { inline_keyboard: keyboard || [] }
    });
  } catch (e) {
    // "message is not modified" and similar are harmless
    if (String(e.message).indexOf('not modified') < 0) throw e;
  }
}

function tgTyping_(chatId) { try { tgCall_('sendChatAction', { chat_id: chatId, action: 'typing' }); } catch (e) {} }
function tgAnswer_(cbId, text) { try { tgCall_('answerCallbackQuery', { callback_query_id: cbId, text: text || '' }); } catch (e) {} }

// ── De-duplication, one-time claims, short memory ────────────

/** True if this update_id was already handled. Marks it handled otherwise. */
function tgSeen_(updateId) {
  const cache = CacheService.getScriptCache();
  const lock = LockService.getScriptLock();
  const key = 'tg_u_' + updateId;
  lockWait_(lock, 20000);   // the other person may be saving something
  try {
    if (cache.get(key)) return true;
    cache.put(key, '1', 21600);
    return false;
  } finally { lockRelease_(lock); }
}

/** First caller wins: true if this key was free (claimed now), false if somebody already took it. */
function tgClaim_(key, seconds) {
  const cache = CacheService.getScriptCache();
  const lock = LockService.getScriptLock();
  lockWait_(lock, 20000);   // the other person may be saving something
  try {
    if (cache.get(key)) return false;
    cache.put(key, '1', seconds || 3600);
    return true;
  } finally { lockRelease_(lock); }
}

function tgLoadHist_() {
  try {
    const raw = CacheService.getScriptCache().get(TG_HIST_KEY_ + _tgChat_);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch (e) { return []; }
}
function tgSaveHist_(hist) {
  try { CacheService.getScriptCache().put(TG_HIST_KEY_ + _tgChat_, JSON.stringify(hist.slice(-10)), 21600); } catch (e) {}
}

function tgCachePut_(key, obj, seconds) { CacheService.getScriptCache().put(key, JSON.stringify(obj), seconds || 3600); }
function tgCacheGet_(key) {
  try { const raw = CacheService.getScriptCache().get(key); return raw ? JSON.parse(raw) : null; } catch (e) { return null; }
}

// ── Entry points ─────────────────────────────────────────────

/** Webhook entry. Always answers 200 'ok' so Telegram never retries a half-handled update. */
function doPost(e) {
  const out = ContentService.createTextOutput('ok');
  try {
    const secret = tgProp_('TELEGRAM_SECRET');
    const given = (e && e.parameter && e.parameter.s) ? String(e.parameter.s) : '';
    if (!secret || !tgSame_(given, secret)) return out;          // wrong address: ignore silently
    _trustedRun_ = true; // the secret was correct, so this run came from our Telegram bot
    const update = JSON.parse(e.postData.contents);
    handleTelegramUpdate_(update);
  } catch (err) {
    Logger.log('Telegram webhook error: ' + String(err && err.message).substring(0, 300));
  }
  return out;
}

/** Polling entry (time trigger, every minute). Used instead of the webhook. */
function telegramPoll(e) {
  if (!trustTimerRun_(e)) assertOwner_('telegramPoll');
  const cache = CacheService.getScriptCache();
  if (cache.get('tg_poll_running')) return;          // previous run still busy
  cache.put('tg_poll_running', '1', 300);
  try {
    const props = PropertiesService.getScriptProperties();
    const offset = Number(props.getProperty('TELEGRAM_OFFSET') || 0);
    const updates = tgCall_('getUpdates', { offset: offset, timeout: 0, limit: 20, allowed_updates: ['message', 'callback_query'] });
    updates.forEach(u => {
      try { handleTelegramUpdate_(u); } catch (e) { Logger.log('Telegram update error: ' + String(e.message).substring(0, 200)); }
      props.setProperty('TELEGRAM_OFFSET', String(u.update_id + 1));
    });
  } finally { cache.remove('tg_poll_running'); }
}

/** TELEGRAM_OWNER_ID may hold one ID, or several separated by commas (for example the owner and a helper). */
function tgOwnerIds_() { return tgProp_('TELEGRAM_OWNER_ID').split(',').map(x => x.trim()).filter(Boolean); }
function tgFirstOwnerId_() { return tgOwnerIds_()[0] || ''; }
function tgIsOwner_(from, chat) {
  return !!(from && chat && chat.type === 'private' && String(chat.id) === String(from.id) && tgOwnerIds_().indexOf(String(from.id)) >= 0);
}

function handleTelegramUpdate_(u) {
  if (!u || typeof u.update_id !== 'number') return;
  if (tgSeen_(u.update_id)) return;
  const cq = u.callback_query;
  const msg = u.message;
  const from = cq ? cq.from : (msg ? msg.from : null);
  const chat = cq ? (cq.message && cq.message.chat) : (msg ? msg.chat : null);
  if (!from || !chat) return;

  if (!tgIsOwner_(from, chat)) {
    // Setup help only while no owner is configured. Once set, strangers get no answer at all.
    if (!tgProp_('TELEGRAM_OWNER_ID') && chat.type === 'private') {
      try { tgSend_(chat.id, 'This bot is private. To set it up, your Telegram ID is ' + from.id + '. Put it in Script Properties as TELEGRAM_OWNER_ID.'); } catch (e) {}
    } else {
      Logger.log('Telegram: ignored a message from an unknown sender.');
    }
    return;
  }

  _tgChat_ = '_' + chat.id;
  try {
    if (cq) tgHandleCallback_(cq); else tgHandleMessage_(msg);
  } catch (err) {
    Logger.log('Telegram handler error: ' + String(err && err.message).substring(0, 300));
    try {
      tgSend_(chat.id, 'Sorry, that did not work, so nothing was changed unless a ✅ message said so.\n(' +
        String(err && err.message).replace(/^Error:\s*/, '').substring(0, 220) + ')');
    } catch (e2) {}
  }
}

// ── Messages ─────────────────────────────────────────────────

function tgHelpText_() {
  return [
    'Fee assistant. You can:',
    '• Type or say a payment: "Rahul paid 1000 for November", "ek hazaar Rutuja ne diye"',
    '• Send a payment screenshot as a photo',
    '• Ask: "who has pending?", "how much collected this month?", "Rahul ka summary"',
    '• Say "report" for this month\'s PDF, or "report november", "report last month"',
    '• /menu: find a student, add a student, hold, level up, drop, events, undo a payment',
    '',
    'Every change comes back with Yes / Cancel (or Approve / Cancel) buttons. Nothing is saved until you tap.',
    '/cancel forgets a question I am waiting on. /clear forgets the conversation.'
  ].join('\n');
}

function tgHandleMessage_(msg) {
  const chatId = msg.chat.id;

  if (msg.text) {
    const t = String(msg.text).trim();
    if (tgActionsRoute_(chatId, t)) return;
    if (/^\/(start|help)\b/i.test(t)) { tgSend_(chatId, tgHelpText_(), tgMenuKeyboard_()); return; }
    if (/^\/clear\b/i.test(t)) { tgSaveHist_([]); tgSend_(chatId, 'Done. Starting fresh.'); return; }
    if (/^\/report\b/i.test(t) || /\b(report|pdf)\b|रिपोर्ट/i.test(t)) { tgSendReport_(chatId, tgParseReportMonth_(t)); return; }
    if (t.charAt(0) === '/') { tgSend_(chatId, 'I do not know that command. ' + tgHelpText_()); return; }
    tgHandleText_(chatId, t);
    return;
  }

  if (msg.photo && msg.photo.length) {
    const best = msg.photo[msg.photo.length - 1];            // largest size is last
    tgHandleImage_(chatId, best.file_id, 'image/jpeg');
    return;
  }
  if (msg.document && /^image\//.test(msg.document.mime_type || '')) {
    tgHandleImage_(chatId, msg.document.file_id, msg.document.mime_type);
    return;
  }

  const voice = msg.voice || msg.audio;
  if (voice) {
    tgHandleVoice_(chatId, voice.file_id, voice.mime_type || 'audio/ogg');
    return;
  }

  tgSend_(chatId, 'I can read text, payment screenshots (as a photo) and voice notes.');
}

function tgHandleText_(chatId, text) {
  tgTyping_(chatId);
  const hist = tgLoadHist_();
  hist.push({ role: 'user', content: text });
  const res = processChat(hist, tgOwnerEmail_());
  hist.push({ role: 'assistant', content: res.reply || '' });
  tgSaveHist_(hist);
  tgShowChat_(chatId, res);
}

function tgShowChat_(chatId, res) {
  if (res.proposal) {
    tgSendProposal_(chatId, res.proposal);
    return;
  }
  if (res.clarification && res.clarification.options && res.clarification.options.length) {
    const rows = [];
    res.clarification.options.slice(0, 8).forEach(o => {
      const v = String(o.value || '');
      if (v && ('st:' + v).length <= 60) rows.push([{ text: String(o.label).substring(0, 60), callback_data: 'st:' + v }]);
    });
    const head = res.reply || res.clarification.title || 'Please choose one:';
    tgSend_(chatId, head, rows);
    return;
  }
  if (res.form_action) {
    (res.more_forms || []).forEach(f => tgActionsFromForm_(chatId, f));
    if (tgActionsFromForm_(chatId, res.form_action)) return;
    tgSend_(chatId, (res.reply ? res.reply + '\n\n' : '') + tgFormActionText_(res.form_action));
    return;
  }
  tgSend_(chatId, res.reply || 'Done.');
}

function tgFormActionText_(fa) {
  const names = { add_student: 'add a student', add_prospect: 'note a demo-round parent', set_company_id: 'set a company ID', hold: 'put a student on hold',
    release_hold: 'release a hold', complete_level: 'level up a student', drop: 'drop a student', mark_lost: 'write off dues', event_attendance: 'change event attendance' };
  const pf = fa.prefill || {};
  const bits = Object.keys(pf).map(k => k + ': ' + pf[k]).join(', ');
  return 'I understood: ' + (names[fa.kind] || fa.kind) + (bits ? ' (' + bits + ')' : '') +
    '.\nThis one needs the dashboard form for now. Open the dashboard and type the same thing in Chat, and the form opens filled in.';
}

// ── Payment proposal card ────────────────────────────────────

function tgProposalText_(p, state, extra) {
  const L = [];
  L.push(state === 'done' ? '✅ Recorded' + (extra ? ' (' + extra + ')' : '')
    : state === 'cancelled' ? '❌ Cancelled. Nothing was saved.'
    : '💰 Payment to approve');
  L.push(p.student_name + ' · ' + tgInr_(p.payment.amount) + ' · ' + p.payment.method + ' · ' + p.payment.date +
    (p.payment.reference ? ' · ref ' + p.payment.reference : ''));
  (p.allocations || []).forEach(a => {
    L.push('• ' + a.label + ': owed ' + tgInr_(a.charge_amount) + ', paying ' + tgInr_(a.this_payment) + ', left ' + tgInr_(a.remaining_after));
  });
  if (p.unallocated > 0) L.push('Extra ' + tgInr_(p.unallocated) + ' will be kept as credit.');
  (p.warnings || []).forEach(w => L.push('⚠ ' + w));
  if (!state || state === 'pending') L.push('Nothing is saved until you tap Approve.');
  return L.join('\n');
}

function tgSendProposal_(chatId, proposal) {
  const token = proposal.token;
  return tgSend_(chatId, tgProposalText_(proposal, 'pending'), [[
    { text: '✅ Approve ' + tgInr_(proposal.payment.amount), callback_data: 'ap:' + token },
    { text: '❌ Cancel', callback_data: 'cx:' + token }
  ]]);
}

// ── Button taps ──────────────────────────────────────────────

function tgHandleCallback_(cq) {
  const chatId = cq.message.chat.id;
  const msgId = cq.message.message_id;
  const data = String(cq.data || '');
  tgAnswer_(cq.id);

  let m;
  if (tgActionsCallback_(chatId, msgId, data)) return;
  if ((m = /^ap:(.+)$/.exec(data))) return tgApprove_(chatId, msgId, m[1]);
  if ((m = /^cx:(.+)$/.exec(data))) return tgCancel_(chatId, msgId, m[1]);
  if ((m = /^st:(.+)$/.exec(data))) return tgPickStudent_(chatId, msgId, m[1]);
  if ((m = /^ss:([a-z0-9]+):(\d)$/.exec(data))) return tgPickShotStudent_(chatId, msgId, m[1], Number(m[2]));
  if ((m = /^ssx:([a-z0-9]+)$/.exec(data))) {
    tgEdit_(chatId, msgId, 'OK. Tell me the student\'s name and I will prepare it, for example "Rahul paid 1000".');
    return;
  }
  if ((m = /^al:([yn]):(.+)$/.exec(data))) return tgAlias_(chatId, msgId, m[1] === 'y', m[2]);
}

function tgApprove_(chatId, msgId, token) {
  const rec = loadToken_(token);
  if (!rec) { tgEdit_(chatId, msgId, 'This payment request is no longer valid (it expires after 10 minutes). Please ask again.'); return; }
  if (!tgClaim_('tg_tok_' + token, 3600)) return;               // double tap or Cancel already handled
  const proposal = rec.proposal;
  let result;
  try {
    result = commit(token, tgOwnerEmail_());
  } catch (e) {
    const msg = String(e.message || '');
    if (/ALREADY USED/i.test(msg)) { tgEdit_(chatId, msgId, 'Already recorded earlier. Nothing new was added.'); return; }
    if (/expired|invalid/i.test(msg)) { tgEdit_(chatId, msgId, 'This payment request expired. Nothing was saved. Please ask again.'); return; }
    CacheService.getScriptCache().remove('tg_tok_' + token);    // let the owner try again
    throw e;
  }
  tgEdit_(chatId, msgId, tgProposalText_(proposal, 'done', result && result.payment_id));

  const alias = tgCacheGet_('tg_alias_' + token);
  if (alias) {
    tgSend_(chatId, 'Remember that ' + alias.payer + ' pays for ' + alias.student_name + '? Next time they come first.', [[
      { text: 'Yes, remember', callback_data: 'al:y:' + token },
      { text: 'No', callback_data: 'al:n:' + token }
    ]]);
  }
}

function tgCancel_(chatId, msgId, token) {
  const rec = loadToken_(token);
  if (!rec) { tgEdit_(chatId, msgId, 'This payment request is no longer valid.'); return; }
  if (!tgClaim_('tg_tok_' + token, 3600)) return;
  markTokenUsed_(token);
  writeAudit_('CHAT_CANCEL_PROPOSAL', token, null, { reason: 'Cancelled by owner from Telegram' }, 'Proposal discarded', tgOwnerEmail_());
  tgEdit_(chatId, msgId, tgProposalText_(rec.proposal, 'cancelled'));
  CacheService.getScriptCache().remove('tg_alias_' + token);
}

function tgPickStudent_(chatId, msgId, code) {
  if (!tgClaim_('tg_pick_' + chatId + '_' + msgId, 300)) return;       // a second tap on the same buttons does nothing
  try { tgPickStudentGo_(chatId, msgId, code); }
  catch (e) { CacheService.getScriptCache().remove('tg_pick_' + chatId + '_' + msgId); throw e; }
}

function tgPickStudentGo_(chatId, msgId, code) {
  const row = getStudentRow_(code);
  if (!row) { tgEdit_(chatId, msgId, 'I could not find that student any more.'); return; }
  const s = rowToStudent_(row);
  tgEdit_(chatId, msgId, 'Chosen: ' + s.full_name + ' (' + s.student_code + ')');
  tgHandleText_(chatId, s.full_name + ' (' + s.student_code + ')');
}

function tgAlias_(chatId, msgId, yes, token) {
  const a = tgCacheGet_('tg_alias_' + token);
  CacheService.getScriptCache().remove('tg_alias_' + token);
  if (!a) { tgEdit_(chatId, msgId, 'That is no longer available.'); return; }
  if (!yes) { tgEdit_(chatId, msgId, 'OK, not remembered.'); return; }
  saveAliases(a.items, a.student_code, '', tgOwnerEmail_());
  tgEdit_(chatId, msgId, 'Saved. I will suggest ' + a.student_name + ' next time ' + a.payer + ' pays.');
}

// ── Payment screenshots ──────────────────────────────────────

function tgHandleImage_(chatId, fileId, mime) {
  tgTyping_(chatId);
  const f = tgDownload_(fileId);
  const res = readScreenshot(f.b64, mime || 'image/jpeg', tgOwnerEmail_());
  if (!res || res.status !== 'OK') {
    tgSend_(chatId, (res && res.message) || 'I could not use that picture. Nothing was changed.');
    return;
  }
  const ex = res.extracted || {};
  const cands = (res.candidates || []).slice(0, 5);
  const id = Utilities.getUuid().replace(/-/g, '').substring(0, 8).toLowerCase();
  tgCachePut_('tg_ss_' + id, {
    extracted: ex,
    warnings: res.warnings || [],
    cands: cands.map(c => ({ student_code: c.student_code, full_name: c.full_name, known: (c.reasons || []).some(r => String(r).indexOf('You saved') === 0) }))
  }, 3600);

  const L = [];
  L.push('📎 I read this payment: ' + tgInr_(ex.amount) + (ex.payer_name ? ' from ' + ex.payer_name : '') + (ex.payer_upi ? ' (' + ex.payer_upi + ')' : '') +
    ' on ' + ex.date + (ex.reference ? ', ref ' + ex.reference : '') + '.');
  (res.warnings || []).forEach(w => L.push('⚠ ' + w));
  L.push('');
  L.push(cands.length ? 'Which student is it for?' : 'I could not tell who it is for.');
  cands.forEach((c, i) => {
    L.push((i + 1) + '. ' + c.full_name + ' · ' + c.current_level + ' · ' + (c.outstanding > 0 ? 'owes ' + tgInr_(c.outstanding) : 'nothing pending') +
      (c.reasons && c.reasons.length ? '\n   ' + c.reasons.join('. ') : ''));
  });
  const rows = cands.map((c, i) => [{
    text: ((i === 0 && res.confident) ? '⭐ ' : '') + c.full_name + ' · ' + (c.outstanding > 0 ? 'owes ' + tgInr_(c.outstanding) : 'nothing pending'),
    callback_data: 'ss:' + id + ':' + i
  }]);
  rows.push([{ text: cands.length ? 'None of these' : 'I will type the name', callback_data: 'ssx:' + id }]);
  tgSend_(chatId, L.join('\n'), rows);
}

function tgPickShotStudent_(chatId, msgId, id, idx) {
  const st = tgCacheGet_('tg_ss_' + id);
  if (!st || !st.cands[idx]) { tgEdit_(chatId, msgId, 'That screenshot request expired. Please send the picture again.'); return; }
  if (!tgClaim_('tg_ssp_' + id, 3600)) return;                 // one proposal per screenshot
  try { tgPickShotGo_(chatId, st, st.cands[idx]); }
  catch (e) { CacheService.getScriptCache().remove('tg_ssp_' + id); throw e; }   // no card was sent: let the owner tap again
  // The buttons go away only now, so they are still there if something above failed.
  try { tgEdit_(chatId, msgId, 'Chosen: ' + st.cands[idx].full_name + '.'); } catch (e) { Logger.log('Could not remove the buttons: ' + e.message); }
}

function tgPickShotGo_(chatId, st, c) {
  tgTyping_(chatId);
  const ex = st.extracted || {};
  const prop = proposeFromScreenshot({ student_code: c.student_code, amount: ex.amount, date: ex.date, reference: ex.reference }, tgOwnerEmail_());
  const items = [];
  if (ex.payer_name) items.push({ type: 'NAME', value: ex.payer_name });
  if (ex.payer_upi) items.push({ type: 'UPI', value: ex.payer_upi });
  if (ex.payer_mobile) items.push({ type: 'MOBILE', value: ex.payer_mobile });
  if (items.length && !c.known) {
    tgCachePut_('tg_alias_' + prop.token, { items: items, student_code: c.student_code, student_name: c.full_name, payer: ex.payer_name || ex.payer_upi || ex.payer_mobile }, 7200);
  }
  // Show the picture's warnings again on the card that has the Approve button.
  prop.warnings = (st.warnings || []).concat(prop.warnings || []).filter((w, i, all) => all.indexOf(w) === i);
  tgSendProposal_(chatId, prop);
}

// ── PDF report ───────────────────────────────────────────────

/** "report", "report november", "report last month", "/report 2026-10" -> 'YYYY-MM' (default: this month). */
function tgParseReportMonth_(t) {
  const s = String(t).toLowerCase();
  const now = new Date(), cur = fmtPeriod_(now);
  let m = /\b(20\d{2})-(\d{2})\b/.exec(s);
  if (m && Number(m[2]) >= 1 && Number(m[2]) <= 12) return m[1] + '-' + m[2];
  if (/last month|previous month|pichle mahine|pichhle mahine|pichla mahina/.test(s)) return rpShiftMonth_(cur, -1);
  const names = ['jan(uary)?', 'feb(ruary)?', 'mar(ch)?', 'apr(il)?', 'may', 'june?', 'july?', 'aug(ust)?', 'sep(t(ember)?)?', 'oct(ober)?', 'nov(ember)?', 'dec(ember)?'];
  for (let i = 0; i < 12; i++) {
    if (new RegExp('\\b' + names[i] + '\\b').test(s)) {
      const y = /\b(20\d{2})\b/.exec(s);
      const year = y ? Number(y[1]) : ((i + 1) > (now.getMonth() + 1) ? now.getFullYear() - 1 : now.getFullYear());
      return year + '-' + pad_(i + 1);
    }
  }
  return cur;
}

function tgSendDocument_(chatId, blob, caption) {
  const token = tgProp_('TELEGRAM_BOT_TOKEN');
  if (!token) throw new Error('TELEGRAM_BOT_TOKEN is not set in Script Properties.');
  const req = { url: TG_API_ + 'bot' + token + '/sendDocument', method: 'post', payload: { chat_id: String(chatId), caption: caption || '', document: blob }, muteHttpExceptions: true };
  const resp = tgFetch_(req);
  let data = null;
  try { data = JSON.parse(resp.getContentText()); } catch (e) { data = null; }
  if (resp.getResponseCode() !== 200 || !data || !data.ok) {
    throw new Error('Telegram sendDocument failed: ' + String((data && data.description) || 'no answer').split(token).join('***').substring(0, 200));
  }
  return data.result;
}

function tgSendReport_(chatId, month) {
  tgCall_('sendChatAction', { chat_id: chatId, action: 'upload_document' });
  const blob = makeReportPdf(month);
  tgSendDocument_(chatId, blob, 'Fee report - ' + rpMonthLabel_(month));
}

// ── Voice notes ──────────────────────────────────────────────

/** Turn a voice note into text with Gemini. Returns '' if nothing could be understood. */
function transcribeVoice_(b64, mime) {
  const model = getGeminiModel_();
  if (!getGeminiApiKey_() || !model) throw new Error('Voice needs GEMINI_API_KEY and GEMINI_MODEL in Script Properties.');
  const body = {
    contents: [{ role: 'user', parts: [
      { text: 'Transcribe this voice note exactly. The speaker uses English, Hindi or Hinglish, about fees of an abacus class: student names, rupee amounts, months, kit, book, event. ' +
              'Write numbers as digits. Write Hindi words in Latin letters. Output only the transcription, nothing else. If you cannot hear any speech, output nothing.' },
      { inline_data: { mime_type: mime || 'audio/ogg', data: b64 } }
    ] }]
  };
  const resp = geminiFetch_('post', 'models/' + encodeURIComponent(model) + ':generateContent', body);
  const parts = resp.candidates && resp.candidates[0] && resp.candidates[0].content && resp.candidates[0].content.parts;
  return (parts || []).filter(p => p.text).map(p => p.text).join(' ').replace(/\s+/g, ' ').trim().substring(0, 1000);
}

function tgHandleVoice_(chatId, fileId, mime) {
  tgTyping_(chatId);
  const f = tgDownload_(fileId);
  const text = transcribeVoice_(f.b64, /^audio\//.test(mime || '') ? mime : 'audio/ogg');
  if (!text) { tgSend_(chatId, 'I could not hear anything clear in that voice note. Please try again or type it.'); return; }
  tgSend_(chatId, '🎤 I heard: "' + text + '"');
  tgHandleText_(chatId, text);
}

// ============================================================
// Setup helpers. Run from the Apps Script editor (owner only).
// ============================================================

/** Step 1 (after sending /start to your bot): shows your Telegram ID. */
function telegramFindMyId() {
  assertOwner_('telegramFindMyId');
  const ups = tgCall_('getUpdates', { timeout: 0, limit: 20 });
  if (!ups.length) { Logger.log('No messages yet. Open your bot in Telegram, send /start, then run this again.'); return; }
  const seen = {};
  ups.forEach(u => {
    const f = (u.message && u.message.from) || (u.callback_query && u.callback_query.from);
    if (f && !seen[f.id]) { seen[f.id] = 1; Logger.log('Telegram ID ' + f.id + '  (' + [f.first_name, f.last_name].filter(Boolean).join(' ') + (f.username ? ', @' + f.username : '') + ')'); }
  });
  Logger.log('Copy the ID of the OWNER into Script Property TELEGRAM_OWNER_ID.');
}

/** Puts the blue "Menu" button next to the message box and fills it with the commands. Safe to run any time. */
function telegramSetCommands() {
  assertOwner_('telegramSetCommands');
  tgCall_('setMyCommands', { commands: [
    { command: 'menu', description: 'Main buttons' },
    { command: 'pending', description: 'Who owes money' },
    { command: 'report', description: 'PDF report (add a month: report november)' },
    { command: 'events', description: 'Events: enrol, not enrolled, fees' },
    { command: 'newevent', description: 'Create an event' },
    { command: 'competition', description: 'Competitions and entries' },
    { command: 'student', description: 'Find a student: hold, level up, drop' },
    { command: 'addstudent', description: 'Add a new student' },
    { command: 'undo', description: 'Cancel a payment entered by mistake' },
    { command: 'cancel', description: 'Forget the question I am waiting on' },
    { command: 'help', description: 'What I can do' }
  ] });
  tgCall_('setChatMenuButton', { menu_button: { type: 'commands' } });
  Logger.log('Menu button and command list set. Close and reopen the chat in Telegram if it does not show at once.');
}

/** Step 2a (simplest): the bot checks for messages every minute. */
function telegramStartPolling() {
  assertOwner_('telegramStartPolling');
  tgRequireSetup_();
  tgCall_('deleteWebhook', { drop_pending_updates: false });
  try { telegramSetCommands(); } catch (e) { Logger.log('Could not set the menu button: ' + e.message); }
  tgRemovePollTrigger_();
  ScriptApp.newTrigger('telegramPoll').timeBased().everyMinutes(1).create();
  tgSend_(tgFirstOwnerId_(), 'Bot connected ✅ (checks for messages every minute). Send /help to see what I can do.');
  Logger.log('Polling started. Message your bot; it answers within about a minute.');
}

function telegramStopPolling() {
  assertOwner_('telegramStopPolling');
  tgRemovePollTrigger_();
  Logger.log('Polling stopped.');
}

/**
 * Step 2b (instant replies): needs a separate web-app deployment with access "Anyone".
 * Put the public address in Script Property TELEGRAM_WEBHOOK_URL first: the relay address (Telegram cannot call a
 * script.google.com address directly, it answers with a redirect).
 */
function telegramSetWebhook() {
  assertOwner_('telegramSetWebhook');
  tgRequireSetup_();
  const base = tgProp_('TELEGRAM_WEBHOOK_URL');
  if (!/^https:\/\/[A-Za-z0-9.-]+\.[a-z]{2,}(\/[^?\s]*)?$/.test(base)) throw new Error('Set TELEGRAM_WEBHOOK_URL to a full https address with nothing after it (no ? part).');
  const props = PropertiesService.getScriptProperties();
  let secret = tgProp_('TELEGRAM_SECRET');
  if (!secret) { secret = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''); props.setProperty('TELEGRAM_SECRET', secret); }
  try { telegramSetCommands(); } catch (e) { Logger.log('Could not set the menu button: ' + e.message); }
  tgRemovePollTrigger_();
  tgCall_('setWebhook', { url: base + '?s=' + secret, drop_pending_updates: false, allowed_updates: ['message', 'callback_query'], max_connections: 2 });
  tgSend_(tgFirstOwnerId_(), 'Bot connected ✅ (instant mode). Send /help to see what I can do.');
  Logger.log('Webhook set. If replies do not come, run telegramStatus and then telegramStartPolling as a fallback.');
}

function telegramStatus() {
  assertOwner_('telegramStatus');
  const me = tgCall_('getMe', {});
  Logger.log('Bot: @' + me.username);
  Logger.log('Owner ID set: ' + (tgProp_('TELEGRAM_OWNER_ID') ? 'yes' : 'NO'));
  const wh = tgCall_('getWebhookInfo', {});
  Logger.log('Webhook: ' + (wh.url ? String(wh.url).replace(/([?&]s=)[^&]+/, '$1***') : 'none') + ', waiting updates: ' + (wh.pending_update_count || 0) +
    (wh.last_error_message ? ', last error: ' + wh.last_error_message : ''));
  const polling = ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === 'telegramPoll');
  Logger.log('Polling every minute: ' + (polling ? 'yes' : 'no'));
}

function tgRequireSetup_() {
  if (!tgProp_('TELEGRAM_BOT_TOKEN')) throw new Error('Set TELEGRAM_BOT_TOKEN in Project Settings > Script Properties first.');
  if (!tgProp_('TELEGRAM_OWNER_ID')) throw new Error('Set TELEGRAM_OWNER_ID first (run telegramFindMyId).');
  if (!/^\d+(\s*,\s*\d+)*$/.test(tgProp_('TELEGRAM_OWNER_ID'))) throw new Error('TELEGRAM_OWNER_ID must be digits only (several IDs separated by commas).');
}

function tgRemovePollTrigger_() {
  ScriptApp.getProjectTriggers().forEach(t => { if (t.getHandlerFunction() === 'telegramPoll') ScriptApp.deleteTrigger(t); });
}