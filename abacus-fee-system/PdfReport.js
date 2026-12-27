// ============================================================
// PdfReport.gs — One-page-ish monthly dashboard as a PDF.
//   buildReportData_(month)   read-only numbers (never writes anything)
//   renderReportHtml_(data)   plain, converter-safe HTML (tables only, no scripts)
//   makeReportPdf(month)      returns the PDF blob (owner only)
//
// Meaning of the numbers (printed on the report too):
//   Billed    = fees falling due in the month (tuition, kit, book, events), after cancellations.
//               Old balances brought in from the diary (OPENING) are shown separately.
//   Paid      = money already allocated to those fees, as of today.
//   Received  = cash that came in during the month, for any fee (parents often pay a month late).
//   Pending   = still unpaid today.
// ============================================================

const REPORT_RS_ = 'Rs ';           // plain "Rs" prints safely in every PDF font

function rpMoney_(n) {
  const s = String(Math.round(Math.abs(Number(n) || 0)));
  const last3 = s.slice(-3), rest = s.slice(0, -3);
  const g = rest ? rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + last3 : last3;
  return (Number(n) < 0 ? '-' : '') + REPORT_RS_ + g;
}
function rpEsc_(v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function rpMonthLabel_(p) {
  const n = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const x = parsePeriod_(p); return n[x.month - 1] + ' ' + x.year;
}
function rpShiftMonth_(p, k) {
  const x = parsePeriod_(p); const d = new Date(x.year, x.month - 1 + k, 1);
  return d.getFullYear() + '-' + pad_(d.getMonth() + 1);
}
function rpIsVoid_(id) { return String(id).indexOf('VOID') === 0; }

/** All numbers for one month. Read-only. */
function buildReportData_(month) {
  assertValidPeriod_(month);
  return withReadCache_(() => {
    const C = COL.CHARGES, P = COL.PAYMENTS, A = COL.ALLOCATIONS, J = COL.ADJUSTMENTS, S = COL.STUDENTS;

    const students = {};
    getAllRows_(SH.STUDENTS).forEach(r => {
      students[r[S.STUDENT_CODE - 1]] = {
        code: r[S.STUDENT_CODE - 1], name: String(r[S.FULL_NAME - 1]), level: String(r[S.CURRENT_LEVEL - 1] || ''),
        status: String(r[S.STATUS - 1] || ''), dues_state: String(r[S.DUES_STATE - 1] || ''), admission: fmtDate_(r[S.ADMISSION_DATE - 1])
      };
    });

    const alloc = {};
    getAllRows_(SH.ALLOCATIONS).forEach(r => {
      if (rpIsVoid_(r[A.ALLOCATION_ID - 1])) return;
      const k = r[A.CHARGE_ID - 1]; alloc[k] = (alloc[k] || 0) + Number(r[A.AMOUNT - 1] || 0);
    });
    const cancelled = {}, discounted = {}, calledOff = {}, lost = {}, pool = {};        // pool = whole-student write-offs (no charge id), as markLost records them
    getAllRows_(SH.ADJUSTMENTS).forEach(r => {
      if (rpIsVoid_(r[J.ADJUSTMENT_ID - 1])) return;
      const t = r[J.TYPE - 1], k = r[J.CHARGE_ID - 1], a = Number(r[J.AMOUNT - 1] || 0);
      if (isDiscountRow_(r)) { discounted[k] = (discounted[k] || 0) + a; calledOff[k] = false; }   // the latest row decides
      else if (t === ADJUSTMENT_TYPE.CANCELLED) calledOff[k] = true;
      if (t === ADJUSTMENT_TYPE.CANCELLED) cancelled[k] = (cancelled[k] || 0) + a;
      else if (t === ADJUSTMENT_TYPE.LOST) { if (k) lost[k] = (lost[k] || 0) + a; else pool[r[J.STUDENT_CODE - 1]] = (pool[r[J.STUDENT_CODE - 1]] || 0) + a; }
    });

    const charges = getAllRows_(SH.CHARGES).map(r => {
      const id = r[C.CHARGE_ID - 1], amount = Number(r[C.AMOUNT - 1] || 0);
      const net = amount - (cancelled[id] || 0) - (lost[id] || 0);
      const paid = alloc[id] || 0;
      return { id, code: r[C.STUDENT_CODE - 1], type: r[C.TYPE - 1], due: fmtDate_(r[C.DUE_DATE - 1]), net, paid, pending: net - paid };
    });

    // a whole-student write-off settles that student's oldest unpaid items first
    Object.keys(pool).forEach(code => {
      let left = pool[code];
      charges.filter(c => c.code === code && c.pending > 0).sort((a, b) => String(a.due).localeCompare(String(b.due)) || String(a.id).localeCompare(String(b.id)))
        .forEach(c => { const t = Math.min(left, c.pending); c.pending -= t; c.net -= t; left -= t; });
    });

    // ── billed this month, by type
    const types = [CHARGE_TYPE.TUITION, CHARGE_TYPE.KIT, CHARGE_TYPE.BOOK, CHARGE_TYPE.EVENT];
    const byType = {}; types.forEach(t => { byType[t] = { billed: 0, paid: 0, pending: 0, count: 0 }; });
    let billed = 0, paid = 0, pendingM = 0, discountM = 0;
    charges.forEach(c => {
      if (c.type !== CHARGE_TYPE.OPENING && String(c.due).substring(0, 7) === month && !(calledOff[c.id] && c.net <= 0)) discountM += discounted[c.id] || 0;
      if (c.type === CHARGE_TYPE.OPENING || String(c.due).substring(0, 7) !== month || c.net <= 0) return;
      const b = byType[c.type] || (byType[c.type] = { billed: 0, paid: 0, pending: 0, count: 0 });
      b.billed += c.net; b.paid += c.paid; b.pending += c.pending; b.count++;
      billed += c.net; paid += c.paid; pendingM += c.pending;
    });

    // ── pending today
    const perStudent = {}, byDueMonth = {};
    let pendingTotal = 0, oldBalance = 0;
    charges.forEach(c => {
      if (c.pending <= 0) return;
      const st = students[c.code];
      pendingTotal += c.pending;
      if (c.type === CHARGE_TYPE.OPENING) oldBalance += c.pending;
      const ps = perStudent[c.code] || (perStudent[c.code] = { code: c.code, name: st ? st.name : c.code, level: st ? st.level : '', status: st ? st.status : '', amount: 0, items: 0 });
      ps.amount += c.pending; ps.items++;
      const dm = String(c.due).substring(0, 7) || 'unknown';
      const e = byDueMonth[dm] || (byDueMonth[dm] = { amount: 0, students: {} });
      e.amount += c.pending; e.students[c.code] = 1;
    });
    const topPending = Object.keys(perStudent).map(k => perStudent[k]).sort((a, b) => b.amount - a.amount);
    const pendingByMonth = Object.keys(byDueMonth).sort().map(k => ({ month: k, amount: byDueMonth[k].amount, students: Object.keys(byDueMonth[k].students).length }));

    // ── by level (current students only: active + on hold)
    const levelOrder = LEVELS_DATA.map(l => l.name);
    const lv = {};
    Object.keys(students).forEach(k => {
      const s = students[k];
      if (s.status === STUDENT_STATUS.DROPPED) return;
      const e = lv[s.level] || (lv[s.level] = { level: s.level, students: 0, pending: 0, owing: 0 });
      e.students++;
      if (perStudent[k]) { e.pending += perStudent[k].amount; e.owing++; }
    });
    const levels = Object.keys(lv).map(k => lv[k]).sort((a, b) => {
      const ia = levelOrder.indexOf(a.level), ib = levelOrder.indexOf(b.level);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });

    // ── cash received
    const cashByMonth = {}, methods = {}, weeks = [0, 0, 0, 0, 0];
    let receivedM = 0, paymentsM = 0;
    getAllRows_(SH.PAYMENTS).forEach(r => {
      if (rpIsVoid_(r[P.PAYMENT_ID - 1])) return;
      const amt = Number(r[P.AMOUNT - 1] || 0); if (amt <= 0) return;
      const d = fmtDate_(r[P.DATE - 1]); const m = d.substring(0, 7);
      cashByMonth[m] = (cashByMonth[m] || 0) + amt;
      if (m === month) {
        receivedM += amt; paymentsM++;
        const meth = String(r[P.METHOD - 1] || 'OTHER'); methods[meth] = (methods[meth] || 0) + amt;
        weeks[Math.min(4, Math.floor((Number(d.substring(8, 10)) - 1) / 7))] += amt;
      }
    });

    // ── six-month trend
    const trend = [];
    for (let i = 5; i >= 0; i--) {
      const m = rpShiftMonth_(month, -i);
      let b = 0;
      charges.forEach(c => { if (c.type !== CHARGE_TYPE.OPENING && String(c.due).substring(0, 7) === m && c.net > 0) b += c.net; });
      trend.push({ month: m, billed: b, received: cashByMonth[m] || 0 });
    }

    // ── students
    const counts = { active: 0, hold: 0, dropped: 0, joined: 0 };
    Object.keys(students).forEach(k => {
      const s = students[k];
      if (s.status === STUDENT_STATUS.DROPPED) counts.dropped++; else if (s.status === STUDENT_STATUS.ON_HOLD) counts.hold++; else counts.active++;
      if (String(s.admission).substring(0, 7) === month) counts.joined++;
    });
    const paidUp = counts.active + counts.hold - topPending.filter(p => p.status !== STUDENT_STATUS.DROPPED).length;

    return {
      month, label: rpMonthLabel_(month), generated: fmtDate_(new Date()),
      billed, paid, pendingM, discountM, paidPct: billed > 0 ? Math.round(paid * 100 / billed) : 0,
      receivedM, paymentsM, pendingTotal, oldBalance,
      byType, pendingByMonth, levels, topPending, methods, weeks, trend, counts, paidUp: Math.max(0, paidUp)
    };
  });
}

// ── HTML (tables and inline styles only: the Google PDF converter ignores modern CSS) ──

function rpBar_(value, max, color) {
  const w = max > 0 ? Math.max(value > 0 ? 2 : 0, Math.round(value * 100 / max)) : 0;
  if (w <= 0) return '<table width="100%" cellpadding="0" cellspacing="0"><tr><td height="10">&nbsp;</td></tr></table>';
  return '<table width="100%" cellpadding="0" cellspacing="0"><tr><td width="' + w + '%" height="10" bgcolor="' + color + '">&nbsp;</td><td>&nbsp;</td></tr></table>';
}
function rpTh_(t, align) { return '<td style="background:#eef2f1;font-size:10px;font-weight:bold;color:#444;padding:5px 6px;text-align:' + (align || 'left') + ';">' + t + '</td>'; }
function rpTd_(t, align, extra) { return '<td style="font-size:11px;padding:5px 6px;border-bottom:1px solid #e4e8e7;text-align:' + (align || 'left') + ';' + (extra || '') + '">' + t + '</td>'; }
function rpH2_(t) { return '<div style="font-size:13px;font-weight:bold;color:#1b4d3e;margin:16px 0 6px 0;">' + t + '</div>'; }
function rpKpi_(label, value, sub, color) {
  return '<td width="25%" style="padding:8px 10px;border-top:4px solid ' + color + ';background:#f6f8f7;">' +
    '<div style="font-size:10px;color:#666;">' + label + '</div><div style="font-size:19px;font-weight:bold;color:#1b1b1b;">' + value + '</div>' +
    '<div style="font-size:10px;color:#666;">' + sub + '</div></td>';
}

function renderReportHtml_(d) {
  const H = [];
  H.push('<html><head><meta charset="utf-8"></head><body style="font-family:Arial,Helvetica,sans-serif;color:#222;margin:0;padding:0;">');
  H.push('<table width="100%" cellpadding="0" cellspacing="0"><tr><td style="background:#1b4d3e;color:#ffffff;padding:14px 16px;">' +
    '<div style="font-size:20px;font-weight:bold;">SIP Abacus - Fee Report</div>' +
    '<div style="font-size:12px;">' + rpEsc_(d.label) + ' &nbsp;|&nbsp; prepared ' + rpEsc_(d.generated) + '</div></td></tr></table>');

  H.push('<div style="height:10px;"></div><table width="100%" cellpadding="0" cellspacing="6"><tr>' +
    rpKpi_('Billed in ' + rpEsc_(d.label), rpMoney_(d.billed), d.discountM ? 'after ' + rpMoney_(d.discountM) + ' of discounts' : 'fees falling due this month', '#1b4d3e') +
    rpKpi_('Paid so far', rpMoney_(d.paid), d.paidPct + '% of this month\'s bills', '#2e7d32') +
    rpKpi_('Cash received', rpMoney_(d.receivedM), d.paymentsM + ' payments in ' + rpEsc_(d.label), '#1565c0') +
    rpKpi_('Pending today', rpMoney_(d.pendingTotal), d.topPending.length + ' students owe', '#c62828') + '</tr></table>');

  // billed by type
  H.push(rpH2_('This month\'s bills, by type'));
  const typeNames = { TUITION: 'Monthly tuition', KIT: 'Registration kit', BOOK: 'Books', EVENT: 'Events' };
  const tmax = Math.max.apply(null, Object.keys(d.byType).map(k => d.byType[k].billed).concat([1]));
  H.push('<table width="100%" cellpadding="0" cellspacing="0"><tr>' + rpTh_('Item') + rpTh_('Billed', 'right') + rpTh_('Paid', 'right') + rpTh_('Pending', 'right') + rpTh_('Paid so far', '') + '</tr>');
  Object.keys(d.byType).forEach(k => {
    const b = d.byType[k]; if (!b.billed && ['TUITION'].indexOf(k) < 0) return;
    H.push('<tr>' + rpTd_(rpEsc_(typeNames[k] || k)) + rpTd_(rpMoney_(b.billed), 'right') + rpTd_(rpMoney_(b.paid), 'right') + rpTd_(rpMoney_(b.pending), 'right', b.pending > 0 ? 'color:#c62828;' : '') +
      '<td width="30%" style="padding:5px 6px;border-bottom:1px solid #e4e8e7;">' + rpBar_(b.paid, tmax, '#2e7d32') + '</td></tr>');
  });
  H.push('</table>');
  H.push('<div style="font-size:10px;color:#666;margin-top:4px;">Old balances brought in from the diary: ' + rpMoney_(d.oldBalance) + ' still pending (included in "Pending today").</div>');

  // trend
  H.push(rpH2_('Last 6 months'));
  const trmax = Math.max.apply(null, d.trend.map(t => Math.max(t.billed, t.received)).concat([1]));
  H.push('<table width="100%" cellpadding="0" cellspacing="0"><tr>' + rpTh_('Month') + rpTh_('Billed', 'right') + rpTh_('Cash received', 'right') + rpTh_('Billed (grey) / received (blue)') + '</tr>');
  d.trend.forEach(t => {
    H.push('<tr>' + rpTd_(rpEsc_(rpMonthLabel_(t.month)), 'left', t.month === d.month ? 'font-weight:bold;' : '') + rpTd_(rpMoney_(t.billed), 'right') + rpTd_(rpMoney_(t.received), 'right') +
      '<td style="padding:3px 6px;border-bottom:1px solid #e4e8e7;" width="40%">' + rpBar_(t.billed, trmax, '#b0bec5') + rpBar_(t.received, trmax, '#1565c0') + '</td></tr>');
  });
  H.push('</table>');

  // pending by month
  H.push(rpH2_('Pending today, by month the fee fell due'));
  const pmax = Math.max.apply(null, d.pendingByMonth.map(p => p.amount).concat([1]));
  if (!d.pendingByMonth.length) H.push('<div style="font-size:11px;color:#2e7d32;">Nothing pending.</div>');
  else {
    H.push('<table width="100%" cellpadding="0" cellspacing="0"><tr>' + rpTh_('Due month') + rpTh_('Pending', 'right') + rpTh_('Students', 'right') + rpTh_('') + '</tr>');
    d.pendingByMonth.forEach(p => {
      H.push('<tr>' + rpTd_(/^\d{4}-\d{2}$/.test(p.month) ? rpEsc_(rpMonthLabel_(p.month)) : rpEsc_(p.month)) + rpTd_(rpMoney_(p.amount), 'right') + rpTd_(p.students, 'right') +
        '<td style="padding:5px 6px;border-bottom:1px solid #e4e8e7;" width="40%">' + rpBar_(p.amount, pmax, '#c62828') + '</td></tr>');
    });
    H.push('</table>');
  }

  // received
  H.push(rpH2_('Cash received in ' + rpEsc_(d.label)));
  const mk = Object.keys(d.methods).sort((a, b) => d.methods[b] - d.methods[a]);
  const mmax = Math.max.apply(null, mk.map(k => d.methods[k]).concat([1]));
  if (!mk.length) H.push('<div style="font-size:11px;color:#666;">No payments recorded in this month.</div>');
  else {
    H.push('<table width="100%" cellpadding="0" cellspacing="0"><tr><td width="50%" valign="top" style="padding-right:8px;"><table width="100%" cellpadding="0" cellspacing="0"><tr>' + rpTh_('By method') + rpTh_('Amount', 'right') + rpTh_('') + '</tr>');
    mk.forEach(k => H.push('<tr>' + rpTd_(rpEsc_(k)) + rpTd_(rpMoney_(d.methods[k]), 'right') + '<td style="padding:5px 6px;border-bottom:1px solid #e4e8e7;" width="35%">' + rpBar_(d.methods[k], mmax, '#1565c0') + '</td></tr>'));
    H.push('</table></td><td width="50%" valign="top" style="padding-left:8px;"><table width="100%" cellpadding="0" cellspacing="0"><tr>' + rpTh_('By week') + rpTh_('Amount', 'right') + rpTh_('') + '</tr>');
    const wmax = Math.max.apply(null, d.weeks.concat([1])); const wl = ['1-7', '8-14', '15-21', '22-28', '29-31'];
    d.weeks.forEach((w, i) => H.push('<tr>' + rpTd_('Day ' + wl[i]) + rpTd_(rpMoney_(w), 'right') + '<td style="padding:5px 6px;border-bottom:1px solid #e4e8e7;" width="35%">' + rpBar_(w, wmax, '#2e7d32') + '</td></tr>'));
    H.push('</table></td></tr></table>');
  }

  // levels
  H.push(rpH2_('By level (current students)'));
  const lmax = Math.max.apply(null, d.levels.map(l => l.pending).concat([1]));
  H.push('<table width="100%" cellpadding="0" cellspacing="0"><tr>' + rpTh_('Level') + rpTh_('Students', 'right') + rpTh_('Owing', 'right') + rpTh_('Pending', 'right') + rpTh_('') + '</tr>');
  d.levels.forEach(l => H.push('<tr>' + rpTd_(rpEsc_(l.level)) + rpTd_(l.students, 'right') + rpTd_(l.owing, 'right') + rpTd_(rpMoney_(l.pending), 'right') + '<td style="padding:5px 6px;border-bottom:1px solid #e4e8e7;" width="30%">' + rpBar_(l.pending, lmax, '#c62828') + '</td></tr>'));
  H.push('</table>');

  // top pending
  const top = d.topPending.slice(0, 20);
  H.push(rpH2_('Who owes the most' + (d.topPending.length > top.length ? ' (top ' + top.length + ' of ' + d.topPending.length + ')' : '')));
  if (!top.length) H.push('<div style="font-size:11px;color:#2e7d32;">Nobody owes anything.</div>');
  else {
    H.push('<table width="100%" cellpadding="0" cellspacing="0"><tr>' + rpTh_('#') + rpTh_('Student') + rpTh_('Level') + rpTh_('Items', 'right') + rpTh_('Pending', 'right') + '</tr>');
    top.forEach((p, i) => H.push('<tr>' + rpTd_(i + 1) + rpTd_(rpEsc_(p.name) + (p.status === STUDENT_STATUS.DROPPED ? ' <span style="color:#999;">(dropped)</span>' : '')) + rpTd_(rpEsc_(p.level)) + rpTd_(p.items, 'right') + rpTd_(rpMoney_(p.amount), 'right', 'font-weight:bold;') + '</tr>'));
    H.push('</table>');
  }

  // students
  H.push(rpH2_('Students'));
  H.push('<div style="font-size:11px;">Active ' + d.counts.active + ' &nbsp;|&nbsp; On hold ' + d.counts.hold + ' &nbsp;|&nbsp; Dropped ' + d.counts.dropped +
    ' &nbsp;|&nbsp; Joined in ' + rpEsc_(d.label) + ': ' + d.counts.joined + ' &nbsp;|&nbsp; Fully paid up: ' + d.paidUp + '</div>');

  H.push('<div style="font-size:9px;color:#888;margin-top:14px;">Billed = fees falling due in the month after cancellations. Paid = money allocated to them as of the preparation date. ' +
    'Cash received = payments dated in the month, for any fee. Pending = unpaid today, including old balances. Written-off (lost) amounts are not counted.</div>');
  H.push('</body></html>');
  return H.join('');
}

/** The PDF itself. Owner only. Nothing is written to the sheet. */
function makeReportPdf(month) {
  assertOwner_('makeReportPdf');
  const m = month || fmtPeriod_(new Date());
  const html = renderReportHtml_(buildReportData_(m));
  return Utilities.newBlob(html, 'text/html', 'report.html').getAs('application/pdf').setName('Fee-Report-' + m + '.pdf');
}

/** Run from the editor to try it: saves the PDF in your Drive. */
function saveReportToDrive(month) {
  assertOwner_('saveReportToDrive');
  const f = DriveApp.createFile(makeReportPdf(month));
  Logger.log('Saved to Drive: ' + f.getUrl());
}