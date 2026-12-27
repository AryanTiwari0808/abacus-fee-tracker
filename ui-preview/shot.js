// Drives headless Chrome with no installs.  node shot.js <url> <out folder> <steps.json>
// steps: [{"size":[390,844],"dark":true}, {"js":"code run in the page"}, {"wait":400}, {"shot":"name","full":true}]
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const [url, out, file] = process.argv.slice(2), steps = JSON.parse(fs.readFileSync(file, 'utf8'));
const zz = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  fs.mkdirSync(out, { recursive: true });
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'shot-'));
  const ch = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + prof, '--no-first-run', '--hide-scrollbars', 'about:blank'], { stdio: 'ignore' });
  let port; for (let i = 0; i < 80 && !port; i++) { await zz(100); try { port = fs.readFileSync(path.join(prof, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch (e) {} }
  const t = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(x => x.type === 'page');
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
  let n = 0; const wait = {};
  ws.onmessage = m => { const d = JSON.parse(m.data);
    if (d.id) wait[d.id](d.result || d);
    else if (d.method === 'Runtime.exceptionThrown') console.log('PAGE ERROR:', d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
    else if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') console.log('CONSOLE ERROR:', d.params.args.map(a => a.value).join(' ')); };
  const cdp = (method, params = {}) => new Promise(r => { wait[++n] = r; ws.send(JSON.stringify({ id: n, method, params })); });
  await cdp('Runtime.enable'); await cdp('Page.enable');
  let loaded = false;
  for (const s of steps) {
    if (s.size) await cdp('Emulation.setDeviceMetricsOverride', { width: s.size[0], height: s.size[1], deviceScaleFactor: 1, mobile: s.size[0] < 768 });
    if (s.dark !== undefined || s.calm) await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: s.dark ? 'dark' : 'light' }, { name: 'prefers-reduced-motion', value: s.calm ? 'reduce' : 'no-preference' }] });
    if (!loaded || s.reload) { await cdp('Page.navigate', { url }); await zz(1500); loaded = true; }
    if (s.js) { const r = await cdp('Runtime.evaluate', { expression: s.js, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) console.log('STEP FAILED:', s.js.slice(0, 80), r.exceptionDetails.exception?.description); else if (r.result.value !== undefined) console.log(typeof r.result.value === 'string' ? r.result.value : JSON.stringify(r.result.value)); }
    if (s.wait) await zz(s.wait);
    if (s.shot) { const r = await cdp('Page.captureScreenshot', { captureBeyondViewport: !!s.full, ...(s.full ? { clip: { x: 0, y: 0, scale: 1, width: (await cdp('Page.getLayoutMetrics')).cssContentSize.width, height: Math.min(4000, (await cdp('Page.getLayoutMetrics')).cssContentSize.height) } } : {}) }); fs.writeFileSync(path.join(out, s.shot + '.png'), Buffer.from(r.data, 'base64')); }
  }
  await cdp('Browser.close').catch(() => {}); await zz(300); process.exit(0);
})();
