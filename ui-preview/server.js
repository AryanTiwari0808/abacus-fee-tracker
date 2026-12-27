// Offline preview of the dashboard with INVENTED students. Never touches Google or the real sheet.
//   node server.js [code folder] [port]     pages: /  /denied  /unconfigured  /empty
const http = require('http'), path = require('path'), { world, load } = require('./gas');
const dir = path.resolve(process.argv[2] || path.join(__dirname, '../abacus-fee-system')), port = +process.argv[3] || 8765;

const FIRST = 'Aarav Diya Kabir Myra Vihaan Anaya Reyansh Ishika Arjun Kiara Rudra Tara Dhruv Nisha Omkar Pari Neil Rhea Yuvan Zoya Atharva Mihir Saanvi Tanish Urvi Veer'.split(' ');
const LAST = 'Joshi Kulkarni Sample Demo Testwala Mehta Deshpande Naik'.split(' ');
const LEVELS = ['Jr1', 'Jr2', 'Jr3', 'Level 1', 'Level 2', 'Level 3', 'Level 4', 'Level 5'];
const pad = n => String(n).padStart(2, '0'), iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const ago = n => { const d = new Date(); d.setDate(d.getDate() - n); return iso(d); };
const back = n => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - n); return iso(d); };

const OWNER = { OWNER_EMAIL: 'o@x.test' };
function build(props, seed) {
  const W = world(); Object.assign(W.props, props);
  const app = load(dir, W);
  app.ctx.HtmlService = { createHtmlOutput: h => { const o = { html: h, setTitle: () => o, addMetaTag: () => o }; return o; } };
  if (props.OWNER_EMAIL === OWNER.OWNER_EMAIL) app.run('initWorkbook()');
  if (seed) fill(app);
  return app;
}
function fill(app) {
  const call = (fn, ...a) => app.run(`${fn}(...${JSON.stringify(a)})`);
  const soft = (what, f) => { try { return f(); } catch (e) { console.log('seed skipped:', what, '-', e.message); } };
  const codes = FIRST.map((f, i) => {
    const code = 'TST' + pad(i + 1);
    call('addStudent', { student_code: code, full_name: i === 4 ? 'Vihaan Raghavendra Subramaniam-Testwala' : `${f} ${LAST[i % LAST.length]}`, start_level: LEVELS[i % 8], admission_date: back(4 + i % 3), batch: i % 2 ? 'Weekend A' : 'Weekday B', instructor: '' });
    return code;
  });
  for (let m = 3; m >= 1; m--) call('generateMonthlyCharges', back(m).slice(0, 7));
  const methods = ['UPI', 'CASH', 'BANK_TRANSFER', 'OTHER'];
  codes.forEach((c, i) => {
    const amt = [3000, 2000, 2500, 0, 3000, 1000][i % 6];
    if (amt) call('commit', call('proposePayment', { student_code: c, amount: amt, date: ago(i % 45), method: methods[i % 4], reference: i % 3 ? '' : 'Demo ref ' + i }).token);
  });
  soft('annual event', () => {
    const e = call('createEvent', 'Demo Annual Day', ago(-20), 500, 'preview');
    [0, 1, 2].forEach(i => soft('absent', () => call('markAbsent', e.event_id || app.run('getEventList()')[0].event_id, codes[i], 'preview')));
  });
  soft('competition', () => {
    const e = call('createCompetition', 'Demo Regional Contest', ago(-11), 1950, 1050, 'preview');
    call('enrolCompetition', e.event_id, codes.slice(16, 24).map((c, i) => ({ student_code: c, category: i % 2 ? 'Beginner' : 'Level 4', fee: i % 2 ? 3000 : 3500 })), 'preview');
    app.run(`getCompetitionDetails('${e.event_id}')`).entries.forEach((x, i) => { const amt = [x.total, 2000, 0][i % 3]; if (amt) call('commit', call('proposePayment', { student_code: x.student_code, amount: amt, date: ago(i), method: 'UPI', mode: 'SPECIFIC_ITEM', specific_charge_id: x.charge_id }).token); });
  });
  soft('trial round', () => {
    const e = call('createDemoEvent', 'Demo Trial Round', ago(-5), 500, 'preview');
    ['Asha', 'Ravi', 'Meena', 'Sunil'].forEach((n, i) => call('addProspect', { event_id: e.event_id, parent_name: n + ' Sample', child_name: FIRST[i + 9] + ' Sample', mobile: '900000000' + i, advance_amount: i % 2 ? 500 : 0, method: 'CASH', notes: i ? '' : 'Asked about weekend batch' }, 'preview'));
  });
  soft('hold', () => { call('setHold', codes[6], 'preview'); call('setHold', codes[13], 'preview'); });
  soft('dropped', () => [3, 9, 15].forEach(i => call('markDropped', codes[i], ago(3), 'preview')));
  soft('written off', () => call('markLost', codes[15], app.run(`getOutstanding_('${codes[15]}')`), 'Moved to another city', 'preview'));
}

let main = build(OWNER, true), empty = build(OWNER, false);
const denied = build({ OWNER_EMAIL: 'someone@x.test' }, false), unconf = build({}, false);
// Stands in for google.script.run: every call goes to the simulated backend.
const SHIM = base => `<script>window.google={script:{get run(){var ok,bad,h={withSuccessHandler:function(f){ok=f;return p},withFailureHandler:function(f){bad=f;return p}};
var p=new Proxy(h,{get:function(t,k){return t[k]||function(){fetch('${base}rpc',{method:'POST',body:JSON.stringify([k].concat([].slice.call(arguments)))}).then(function(r){return r.json()}).then(function(r){r.e?bad&&bad(new Error(r.e)):ok&&ok(r.v)})}}});return p}}};</script>`;

http.createServer((q, s) => {
  const u = q.url.split('?')[0];
  const html = (app, base) => { s.setHeader('content-type', 'text/html; charset=utf-8'); s.end(app.run('doGet({})').html.replace(/<head>/, m => m + (base ? SHIM(base) : ''))); };
  try {
    if (u === '/') return html(main, '/');
    if (u === '/empty') return html(empty, '/empty-');
    if (u === '/denied') return html(denied);
    if (u === '/unconfigured') return html(unconf);
    if (u === '/reset') { main = build(OWNER, true); return s.end('reset'); }
    if (u.endsWith('rpc')) {
      let b = ''; q.on('data', d => b += d); q.on('end', () => {
        const [fn, ...a] = JSON.parse(b); let r;
        try {
          if (!/^api[A-Za-z]+$/.test(fn)) throw Error('Not a page function: ' + fn);
          const v = (u === '/rpc' ? main : empty).run(`${fn}(...${JSON.stringify(a)})`); r = { v: v === undefined ? null : v };
        } catch (e) { r = { e: 'Error: ' + e.message }; }
        s.setHeader('content-type', 'application/json'); s.end(JSON.stringify(r));
      }); return;
    }
    s.statusCode = 404; s.end();
  } catch (e) { s.statusCode = 500; s.end(e.stack); }
}).listen(port, '127.0.0.1', () => console.log('Preview of', dir, 'at http://localhost:' + port));
