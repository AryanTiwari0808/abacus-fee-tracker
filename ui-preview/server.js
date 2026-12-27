// Offline preview of the dashboard with INVENTED students. Never touches Google or the real sheet.
//   node server.js [code folder] [port]     pages: /  /denied  /unconfigured  /empty
const http = require('http'), path = require('path'), { OWNER, build } = require('./seed');
const dir = path.resolve(process.argv[2] || path.join(__dirname, '../abacus-fee-system')), port = +process.argv[3] || 8765;

let main = build(dir, OWNER, true), empty = build(dir, OWNER, false);
const denied = build(dir, { OWNER_EMAIL: 'someone@x.test' }, false), unconf = build(dir, {}, false);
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
    if (u === '/reset') { main = build(dir, OWNER, true); return s.end('reset'); }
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
