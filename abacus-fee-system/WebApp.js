// ============================================================
// WebApp.gs — Stage 2: Mobile-First Dashboard (Web App)
// Access limited to one named Google account (Script Property: OWNER_EMAIL).
// Read-only screens except via the payment approval flow.
// ============================================================

/**
 * Check whether the active Google user is authorized.
 * Access is strictly restricted to OWNER_EMAIL stored in ScriptProperties.
 * If OWNER_EMAIL is not configured, access is DENIED immediately (no setup mode).
 */
function checkDashboardAccess_() {
  const props = PropertiesService.getScriptProperties();
  const ownerEmail = (props.getProperty('OWNER_EMAIL') || '').trim();
  const activeEmail = currentUser_();

  if (!ownerEmail) {
    return {
      authorized: false,
      mode: 'DENIED_UNCONFIGURED',
      activeEmail,
      requiredEmail: '(OWNER_EMAIL not configured in Script Properties)'
    };
  }

  if (activeEmail && isAllowedEmail_(activeEmail.toLowerCase(), ownerEmail.toLowerCase())) {
    return { authorized: true, mode: 'RESTRICTED', activeEmail };
  }

  return { authorized: false, mode: 'DENIED', activeEmail, requiredEmail: ownerEmail };
}

/**
 * doGet(e)
 * Serves the mobile-first responsive HTML Dashboard.
 */
function doGet(e) {
  const access = checkDashboardAccess_();

  if (!access.authorized) {
    const isUnconfigured = access.mode === 'DENIED_UNCONFIGURED';
    const title = isUnconfigured ? 'Setup needed' : 'This page is private';
    const message = isUnconfigured
      ? 'The application is not yet configured. The system administrator must set the <code>OWNER_EMAIL</code> Script Property in Apps Script before access can be granted.'
      : 'This fee tracker holds private student records. Only the class owner’s Google account can open it.';

    return HtmlService.createHtmlOutput(`
      <!DOCTYPE html>
      <html lang="en">
        <head>
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
          <title>Access Denied — Abacus Fee Tracker</title>
          <link href="https://fonts.googleapis.com/css2?family=Anek+Devanagari:wdth,wght@75..125,400..800&display=swap" rel="stylesheet">
          <style>
            :root { color-scheme: light dark; --bg: #ecedef; --card: #fff; --ink: #131316; --muted: #595b63; --fill: #f1f2f4; --accent: #c4161c; }
            @media (prefers-color-scheme: dark) { :root { --bg: #0c0c0e; --card: #19191c; --ink: #f4f4f6; --muted: #a6a7af; --fill: #242428; --accent: #ff827b; } }
            * { box-sizing: border-box; margin: 0; }
            body { font-family: 'Anek Devanagari', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; font-size: 17px; line-height: 1.5; background: var(--bg); color: var(--ink); min-height: 100vh; display: grid; place-items: center; padding: 20px 16px; }
            main { background: var(--card); width: 100%; max-width: 440px; border-radius: 28px; padding: 30px 26px 26px; }
            svg { display: block; width: 44px; height: 44px; margin-bottom: 18px; fill: none; stroke: var(--accent); stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
            h1 { font-size: 28px; font-stretch: 112%; line-height: 1.15; letter-spacing: -.01em; margin-bottom: 10px; }
            p { color: var(--muted); }
            code { color: var(--ink); font-size: .92em; overflow-wrap: anywhere; }
            .who { margin: 20px 0; padding: 12px 16px; border-radius: 16px; background: var(--fill); overflow-wrap: anywhere; }
            .who span { display: block; font-size: 15px; color: var(--muted); }
            .who strong { font-weight: 650; }
          </style>
        </head>
        <body>
          <main>
            <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4.5" y="10.5" width="15" height="10.5" rx="3"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3M12 14.8v2"/></svg>
            <h1>${title}</h1>
            <p>${message}</p>
            <div class="who"><span>Signed in as</span><strong>${access.activeEmail || 'Not signed in'}</strong></div>
            <p>${isUnconfigured ? 'Please configure Script Properties in the Apps Script project settings.' : 'Please switch to the authorized Google account or contact the administrator.'}</p>
          </main>
        </body>
      </html>
    `).setTitle('Access Denied — Abacus Fee Tracker')
      .addMetaTag('viewport', 'width=device-width, initial-scale=1.0');
  }

  const initialData = withReadCache_(() => { preloadDashboardTabs_(); return getDashboardData(); });
  const html = renderDashboardHtml_(initialData, access);
  return HtmlService.createHtmlOutput(html)
    .setTitle('Abacus Coaching — Fee Dashboard')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1.0');
}

/** The signed-in email, or an error when this person may not use the dashboard. Every api function calls it first. */
function dashboardUser_() {
  const access = checkDashboardAccess_();
  if (!access.authorized) throw new Error('Unauthorized');
  return access.activeEmail;
}

// ── Client-callable API functions (via google.script.run) ────

function apiGetDashboardData(month) {
  dashboardUser_();
  return withReadCache_(() => { preloadDashboardTabs_(); return getDashboardData(month); });
}

function apiProposePayment(params) {
  dashboardUser_();
  return proposePayment(params);
}

function apiCommitPayment(token) {
  const user = dashboardUser_();
  return commit(token, user);
}

function apiGetPendingItemsForStudent(studentCode) {
  dashboardUser_();
  return withReadCache_(() => getPendingItemsForStudent(studentCode));
}

function apiPreviewCancelPayment(paymentId) {
  dashboardUser_();
  return previewCancelPayment(paymentId);
}

function apiCancelPayment(paymentId, reason) {
  const user = dashboardUser_();
  return cancelPayment(paymentId, reason, user);
}

function apiPreviewMovePayment(paymentId, targetStudentCode) {
  dashboardUser_();
  return previewMovePayment(paymentId, targetStudentCode);
}

function apiMovePayment(paymentId, targetStudentCode, reason) {
  const user = dashboardUser_();
  return movePayment(paymentId, targetStudentCode, reason, user);
}

function apiGetPaymentHistory(filterPeriod, filterStudent) {
  dashboardUser_();
  return withReadCache_(() => getPaymentHistory(filterPeriod, filterStudent));
}

function apiGetStudentLedger(studentCode) {
  dashboardUser_();
  return withReadCache_(() => getStudentLedger(studentCode));
}

function apiPreviewAddStudent(params) {
  dashboardUser_();
  return previewAddStudent(params);
}

function apiAddStudent(params) {
  const user = dashboardUser_();
  params.user = user;
  return addStudent(params);
}

function apiSetHold(studentCode) {
  const user = dashboardUser_();
  return setHold(studentCode, user);
}

function apiReleaseHold(studentCode) {
  const user = dashboardUser_();
  return releaseHold(studentCode, user);
}

function apiCompleteLevel(studentCode, dateStr, fromLevel) {
  const user = dashboardUser_();
  return completeLevel(studentCode, user, dateStr, fromLevel);
}

function apiPreviewCompleteLevel(studentCode) {
  dashboardUser_();
  return withReadCache_(() => previewCompleteLevel(studentCode));
}

function apiSetStudentCode(oldCode, newCode) {
  const user = dashboardUser_();
  return setStudentCode(oldCode, newCode, user);
}

function apiMarkDropped(studentCode, dropDate, reason) {
  const user = dashboardUser_();
  return markDropped(studentCode, dropDate, user);
}

function apiMarkLost(studentCode, amount, reason) {
  const user = dashboardUser_();
  return markLost(studentCode, amount, reason, user);
}

function apiGiveDiscount(studentCode, chargeId, amount, reason, expectedOwed) {
  const user = dashboardUser_();
  return giveDiscount(studentCode, chargeId, amount, reason, user, expectedOwed);
}

function apiCancelDiscount(adjustmentId) {
  const user = dashboardUser_();
  return cancelDiscount(adjustmentId, user);
}

function apiPreviewCreateEvent(params) {
  dashboardUser_();
  return previewCreateEvent(params.name, params.date, params.amount);
}

function apiCreateEvent(params) {
  const user = dashboardUser_();
  return createEvent(params.name, params.date, params.amount, user);
}

function apiGetEventList() {
  dashboardUser_();
  return withReadCache_(() => getEventList());
}

function apiGetCompetitionDetails(eventId) {
  dashboardUser_();
  return getCompetitionDetails(eventId);
}

function apiGetEventDetails(eventId) {
  dashboardUser_();
  return withReadCache_(() => getEventDetails(eventId));
}

function apiMarkAbsent(eventId, studentCode) {
  const user = dashboardUser_();
  return markAbsent(eventId, studentCode, user);
}

function apiMarkNotEnrolledBulk(eventId, studentCodes) {
  const user = dashboardUser_();
  return markNotEnrolledBulk(eventId, studentCodes, user);
}

function apiMarkPresent(eventId, studentCode) {
  const user = dashboardUser_();
  return markPresent(eventId, studentCode, user);
}

function apiCreateDemoEvent(p) {
  const user = dashboardUser_();
  return createDemoEvent(p.name, p.date, p.min_advance, user);
}
function apiGetDemoEventDetails(eventId) {
  dashboardUser_();
  return withReadCache_(() => getDemoEventDetails(eventId));
}
function apiAddProspect(p) {
  const user = dashboardUser_();
  return addProspect(p, user);
}
function apiUpdateProspect(prospectId, fields) {
  const user = dashboardUser_();
  return updateProspect(prospectId, fields, user);
}
function apiSetProspectStatus(prospectId, status) {
  const user = dashboardUser_();
  return setProspectStatus(prospectId, status, user);
}
function apiRecordAdvance(p) {
  const user = dashboardUser_();
  return recordAdvance(p.prospect_id, p.amount, p.date, p.method, p.reference, user);
}
function apiRefundAdvance(advId, reason) {
  const user = dashboardUser_();
  return refundAdvance(advId, reason, user);
}
function apiVoidAdvance(advId, reason) {
  const user = dashboardUser_();
  return voidAdvance(advId, reason, user);
}
function apiPreviewConvertProspect(prospectId) {
  dashboardUser_();
  return previewConvertProspect(prospectId);
}
function apiConvertProspect(p) {
  const user = dashboardUser_();
  return convertProspect(p, user);
}

function apiReadScreenshot(b64, mime) {
  const user = dashboardUser_();
  return readScreenshot(b64, mime, user);
}
function apiProposeFromScreenshot(p) {
  const user = dashboardUser_();
  return proposeFromScreenshot(p, user);
}
function apiSaveAliases(items, studentCode, relation) {
  const user = dashboardUser_();
  return saveAliases(items, studentCode, relation, user);
}

// ── UI Template Renderer ────────────────────────────────────

function renderDashboardHtml_(data, access) {
  const initialJson = JSON.stringify(data).replace(/</g, '\\u003c');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Abacus Fee Tracker</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Anek+Devanagari:wdth,wght@75..125,400..800&display=swap" rel="stylesheet">
  <script>
    // Light, dark or auto. Set before the page paints, so it never flashes the wrong colours.
    var themeMode = 'auto';
    try { themeMode = localStorage.getItem('abacus-theme') || 'auto'; } catch (e) {}
    var darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
    function paintTheme_() {
      var dark = themeMode === 'dark' || (themeMode !== 'light' && darkQuery.matches);
      document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    }
    paintTheme_();
    if (darkQuery.addEventListener) darkQuery.addEventListener('change', paintTheme_);
  </script>
  <style>
    /* Ink on neutral grey, one red. Red means money to collect, or something to be careful with. */
    :root {
      color-scheme: light;
      --t: .22em; /* Anek sits high in its line box; this centres text inside controls */
      --bg: #ecedef;
      --surface: #ffffff;
      --fill: #f1f2f4;
      --fill-2: #e3e4e8;
      --ink: #131316;
      --on-ink: #ffffff;
      --muted: #595b63;
      --line: #dfe0e5;
      --edge: #868891;
      --accent: #c4161c;
      --accent-press: #a31015;
      --on-accent: #ffffff;
      --accent-text: #b81218;
      --accent-soft: #fbe9e9;
      --bead-a: #d6d8dd;
      --bead-b: #c0c2c9;
      --bead-on-a: #dc2a2f;
      --bead-on-b: #ad1116;
      --rod: #b3b5bd;
      --glass: rgba(255,255,255,.82);
      --scrim: rgba(16,16,20,.44);
      --lift: 0 1px 2px rgba(16,16,20,.07);
      --float: 0 2px 6px rgba(16,16,20,.10), 0 14px 38px rgba(16,16,20,.20);
      --knob: 0 1px 2px rgba(16,16,20,.16), 0 3px 8px rgba(16,16,20,.10);
      --spring: cubic-bezier(.3,1.25,.4,1);
      --font: 'Anek Devanagari', 'Noto Sans Devanagari', system-ui, -apple-system, 'Segoe UI', Roboto, 'Nirmala UI', sans-serif;
      --pad: 16px;
    }
    @supports (transition-timing-function: linear(0, 1)) {
      :root { --spring: linear(0,.048,.16,.3,.446,.581,.698,.795,.871,.927,.967,.994,1.01,1.019,1.023,1.023,1.021,1.018,1.015,1.011,1.008,1.006,1.004,1.002,1); }
    }
    :root[data-theme="dark"] {
      color-scheme: dark;
      --bg: #0c0c0e;
      --surface: #19191c;
      --fill: #242428;
      --fill-2: #323238;
      --ink: #f4f4f6;
      --on-ink: #131316;
      --muted: #a6a7af;
      --line: #2c2c31;
      --edge: #74757e;
      --accent: #cf2329;
      --accent-press: #b3181d;
      --accent-text: #ff827b;
      --accent-soft: #3a1c1e;
      --bead-a: #4a4b53;
      --bead-b: #393a41;
      --bead-on-a: #f0474a;
      --bead-on-b: #b9191e;
      --rod: #5b5c65;
      --glass: rgba(32,32,36,.84);
      --scrim: rgba(0,0,0,.64);
      --lift: 0 0 0 1px rgba(255,255,255,.05);
      --float: 0 0 0 1px rgba(255,255,255,.09), 0 16px 40px rgba(0,0,0,.6);
      --knob: 0 0 0 1px rgba(255,255,255,.07), 0 3px 8px rgba(0,0,0,.4);
    }

    * { box-sizing: border-box; margin: 0; padding: 0; -webkit-tap-highlight-color: transparent; }
    html { background: var(--bg); -webkit-text-size-adjust: 100%; text-size-adjust: 100%; }
    body { font-family: var(--font); font-size: 16px; line-height: 1.4; background: var(--bg); color: var(--ink); font-variant-numeric: tabular-nums; padding-bottom: calc(112px + env(safe-area-inset-bottom)); }
    body.locked { overflow: hidden; }
    button, input, select { font: inherit; color: inherit; font-variant-numeric: inherit; }
    button { cursor: pointer; background: none; border: 0; touch-action: manipulation; }
    button:disabled { cursor: default; }
    button, [data-slide] { -webkit-user-select: none; user-select: none; }
    h1, h2, h3 { font-weight: 700; line-height: 1.2; }
    :focus { outline: none; }
    :focus-visible { outline: 3px solid var(--ink); outline-offset: 2px; }
    .ico { width: 22px; height: 22px; flex: 0 0 auto; display: block; fill: none; stroke: currentColor; stroke-width: 1.9; stroke-linecap: round; stroke-linejoin: round; }
    .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
    .num { text-align: right; white-space: nowrap; }
    .strong { font-weight: 700; }
    .soft { color: var(--muted); }
    .warn-text { color: var(--accent-text); font-weight: 600; }

    /* ── Frame: one column on phones, abacus column + work column on a computer ── */
    .frame { max-width: 720px; margin: 0 auto; padding: 0 var(--pad); }
    .topbar { display: flex; align-items: center; gap: 4px; height: 64px; }
    .brand { font-size: 19px; font-weight: 700; font-stretch: 112%; letter-spacing: -.01em; margin-right: auto; white-space: nowrap; }
    .tab { display: none; }
    .tab.active { display: block; }

    /* ── The abacus: each rod shows one digit of the total ── */
    .hero { background: var(--surface); border-radius: 26px; box-shadow: var(--lift); padding: 16px 14px 14px; margin-bottom: 14px; }
    .hero-label { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; padding: 0 6px; font-size: 15px; color: var(--muted); }
    .hero-label strong { color: var(--ink); font-size: 17px; }
    .soroban { --b: 13px; --gap: 9px; position: relative; display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; margin-top: 10px; }
    .soroban::after { content: ''; position: absolute; left: 0; right: 0; top: calc(var(--b) + var(--gap)); height: 5px; border-radius: 3px; background: var(--ink); }
    .rod { position: relative; height: calc(var(--b) * 5 + var(--gap) * 2 + 5px); }
    .rod::before { content: ''; position: absolute; left: 50%; top: 0; bottom: 0; width: 3px; margin-left: -1.5px; border-radius: 2px; background: var(--rod); }
    .rod b { position: absolute; left: 50%; width: min(88%, calc(var(--b) * 3)); height: calc(var(--b) - 1px); transform: translate(-50%, 0); clip-path: polygon(0 50%, 17% 0, 83% 0, 100% 50%, 83% 100%, 17% 100%); background: linear-gradient(var(--bead-a) 50%, var(--bead-b) 50%); transition: transform .62s var(--spring); transition-delay: inherit; }
    .rod b.set { background: linear-gradient(var(--bead-on-a) 50%, var(--bead-on-b) 50%); }
    .rod b.down { transform: translate(-50%, var(--gap)); }
    .digits { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; font-size: 46px; font-weight: 700; font-stretch: 125%; line-height: 1; height: 48px; margin-top: 18px; }
    .digits span { position: relative; text-align: center; }
    .digits .rupee { font-weight: 500; font-stretch: 100%; color: var(--muted); }
    .digits i { position: absolute; right: -.13em; bottom: .02em; font-style: normal; font-size: .8em; font-weight: 600; z-index: 1; }
    .facts { display: grid; grid-template-columns: repeat(3, auto); justify-content: space-between; gap: 10px; border-top: 1px solid var(--line); margin: 8px 6px 0; padding-top: 10px; }
    .fact { min-width: 0; font-size: 13.5px; line-height: 1.3; color: var(--muted); }
    .fact b { display: block; font-size: 18px; color: var(--ink); font-weight: 700; }
    @media (max-width: 1023px) {
      body[data-screen="money"] .hero .soroban, body[data-screen="money"] .digits, body[data-screen="money"] .count-of { display: none; }
      body[data-screen="money"] #stat-dues { position: static; width: auto; height: auto; clip-path: none; color: var(--ink); font-size: 26px; font-weight: 700; font-stretch: 120%; line-height: 1.1; }
    }
    body[data-screen="events"] .hero, body[data-screen="chat"] .hero { display: none; }
    .side-actions { display: none; }

    /* small cleared abacus: shown where the amount really is zero */
    .soroban.mini { --b: 11px; --gap: 8px; width: 150px; margin: 0 auto 16px; }

    /* ── Dock: tabs + Pay ── */
    .dock { position: fixed; z-index: 45; left: 0; right: 0; bottom: 0; display: flex; justify-content: center; gap: 8px; padding: 10px 12px calc(12px + env(safe-area-inset-bottom)); pointer-events: none; }
    .dock::before { content: ''; position: absolute; z-index: -1; left: 0; right: 0; bottom: 0; height: 118px; background: linear-gradient(transparent, var(--bg) 70%); }
    .dock > * { pointer-events: auto; box-shadow: var(--float); }
    .dock-nav { flex: 1; max-width: 440px; display: flex; padding: 5px; border-radius: 26px; background: var(--glass); -webkit-backdrop-filter: blur(18px) saturate(1.4); backdrop-filter: blur(18px) saturate(1.4); }
    .nav-btn { position: relative; flex: 1; min-width: 0; min-height: 56px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; font-size: 13.5px; font-weight: 600; line-height: 1.15; color: var(--muted); border-radius: 21px; }
    .nav-btn.active { color: var(--ink); }
    .dock-pay { flex: 0 0 66px; border-radius: 26px; background: var(--accent); color: var(--on-accent); font-weight: 700; font-size: 14.5px; line-height: 1.15; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; transition: transform .4s var(--spring); }
    .dock-pay:active { transform: scale(.93); background: var(--accent-press); }

    /* ── Sliding controls: the knob springs to the chosen stop and can be dragged ── */
    [data-slide] { position: relative; isolation: isolate; }
    [data-slide]::before { content: ''; position: absolute; z-index: -1; left: 0; top: var(--ky, 0); width: var(--kw, 0); height: var(--kh, 0); transform: translateX(var(--kx, 0)); border-radius: var(--kr, 12px); background: var(--knob-bg, var(--surface)); box-shadow: var(--knob); }
    [data-slide].live::before { transition: transform .5s var(--spring), width .5s var(--spring), top .5s var(--spring); }
    [data-slide].held::before { transition: none; }
    .dock-nav { touch-action: pan-y; --kr: 21px; --knob-bg: var(--fill-2); --knob: none; }
    .seg { display: flex; padding: 4px; margin-bottom: 14px; border-radius: 16px; background: var(--fill-2); overflow-x: auto; scrollbar-width: none; touch-action: pan-x pan-y; }
    .seg.fits { touch-action: pan-y; cursor: grab; }
    .seg::-webkit-scrollbar { display: none; }
    .seg > button { flex: 1 0 auto; min-width: 44px; min-height: 44px; padding: var(--t) 9px 0; border-radius: 12px; font-size: 15px; font-weight: 600; color: var(--muted); white-space: nowrap; }
    .seg > button.on, .seg > button.active { color: var(--ink); }
    .seg .count { font-weight: 500; margin-left: 4px; }
    .seg .count:empty { display: none; }
    :root[data-theme="dark"] .seg { background: var(--surface); --knob-bg: var(--fill-2); }
    :root[data-theme="dark"] .modal .seg { background: var(--fill); }
    :root[data-theme="dark"] .modal .seg { --knob-bg: #43434a; }
    .theme { display: flex; background: var(--fill-2); border-radius: 22px; --kr: 22px; touch-action: pan-y; cursor: grab; }
    :root[data-theme="dark"] .theme { background: var(--surface); --knob-bg: var(--fill-2); }
    .theme button { width: 44px; height: 44px; display: grid; place-items: center; color: var(--muted); border-radius: 22px; }
    .theme button.on { color: var(--ink); }
    .theme .ico { width: 19px; height: 19px; }

    /* ── Search and filters ── */
    .toolbar { display: flex; gap: 8px; align-items: center; margin-bottom: 10px; }
    .stick { position: sticky; top: 0; z-index: 20; background: var(--bg); padding-top: 8px; margin-top: -8px; }
    .stick .seg { margin-bottom: 0; }
    .stick + .panel, .stick ~ .panel { padding-top: 12px; }
    .searchbox { position: relative; flex: 1; min-width: 0; }
    .searchbox .ico { position: absolute; left: 14px; top: 13px; color: var(--muted); pointer-events: none; }
    .search { width: 100%; min-height: 48px; padding: var(--t) 14px 0 44px; border: 1px solid transparent; border-radius: 16px; background: var(--surface); }
    ::placeholder { color: var(--muted); opacity: 1; }
    .panel { display: none; }
    .panel.on { display: block; }
    .panel-head { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 6px 12px; margin: 2px 6px 10px; color: var(--muted); font-size: 15px; }
    .panel-head strong { color: var(--ink); font-size: 17px; }
    .panel-head h2 { color: var(--ink); font-size: 18px; }
    .panel-tools { display: flex; gap: 8px; align-items: center; }
    .panel-tools input, .panel-head > input { width: auto; min-height: 44px; }
    .page-title { font-size: 26px; font-stretch: 112%; letter-spacing: -.01em; }
    .legend { display: flex; gap: 14px; }
    .legend span { display: inline-flex; align-items: center; gap: 6px; }

    /* ── Rows: one surface, hairlines between ── */
    .list { background: var(--surface); border-radius: 22px; box-shadow: var(--lift); overflow: hidden; }
    .list:empty { display: none; }
    .row-card { position: relative; margin-top: -1px; border-top: 1px solid var(--line); display: flex; align-items: center; gap: 10px; min-height: 68px; padding-right: 10px; width: 100%; text-align: left; }
    .row-main { flex: 1; min-width: 0; padding: 11px 0 11px 16px; text-align: left; display: block; }
    button.row-main { align-self: stretch; }
    .row-title { display: block; font-weight: 650; font-size: 17px; line-height: 1.25; overflow-wrap: anywhere; }
    .go { white-space: nowrap; color: var(--muted); }
    .go::before { content: '\\2060'; }
    .go .ico { display: inline-block; width: 16px; height: 16px; vertical-align: -1px; margin-left: 2px; stroke-width: 2.4; }
    .row-sub { display: block; font-size: 14.5px; line-height: 1.35; color: var(--muted); margin-top: 2px; overflow-wrap: anywhere; }
    .bits > span { display: inline-block; }
    .bits > span:not(:last-child)::after { content: '\\00b7'; margin: 0 5px; }
    .cols .bits > span:not(:last-child) { display: inline; }
    .row-amt { text-align: right; flex: 0 0 auto; padding-top: 3px; }
    .row-amt:last-child { padding-right: 6px; }
    .amt { font-weight: 700; font-size: 18px; line-height: 1.2; white-space: nowrap; }
    .amt.ok, .amt.muted { color: var(--muted); font-weight: 600; font-size: 16px; }
    .amt.ok { display: inline-flex; align-items: center; gap: 6px; }
    .amt.struck { text-decoration: line-through; }
    .amt-sub { font-size: 13.5px; color: var(--muted); margin-top: 1px; }
    .row-actions { display: flex; gap: 6px; flex: 0 0 auto; align-items: center; }
    .row-actions:empty { display: none; }
    @media (max-width: 1023px) { .wide { display: none !important; } }
    @media (hover: hover) {
      button.row-main:hover .row-title { text-decoration: underline; text-decoration-thickness: 1.5px; text-underline-offset: 3px; }
      .row-card:hover { background: var(--fill); }
      .row-card:hover .btn-tint { background: var(--fill-2); }
    }
    button.row-main:active { background: var(--fill); }
    button.row-main:focus-visible, .row-card:focus-visible { outline-offset: -4px; border-radius: 20px; }
    .bead { width: 17px; height: 12px; flex: 0 0 auto; display: inline-block; vertical-align: -1px; stroke: currentColor; stroke-width: 1.6; fill: none; overflow: visible; }
    .bead .fillin { fill: currentColor; stroke: none; }
    .chip { display: inline-flex; align-items: center; gap: 5px; font-size: 13.5px; font-weight: 600; line-height: 1.3; padding: 4px 9px 1px; border-radius: 9px; white-space: nowrap; background: var(--fill); color: var(--ink); vertical-align: middle; }
    .chip .ico { width: 13px; height: 13px; stroke-width: 2.6; margin-top: -3px; }
    .chip.bad { color: var(--accent-text); background: var(--accent-soft); }
    .chips { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; margin-top: 5px; }
    .empty { text-align: center; color: var(--muted); padding: 36px 22px; background: var(--surface); border-radius: 22px; }
    .empty .big { font-size: 20px; font-weight: 700; color: var(--ink); margin-bottom: 4px; }
    .empty .btn { margin-top: 16px; }
    .menu-list .empty { padding: 16px; background: var(--fill); border-radius: 16px; }
    .nomatch { margin-top: 0; }

    /* ── Buttons ── */
    .btn { display: inline-flex; align-items: center; justify-content: center; gap: 7px; min-height: 48px; padding: var(--t) 18px 0; border-radius: 16px; font-size: 16px; font-weight: 650; line-height: 1.2; white-space: nowrap; background: var(--fill-2); color: var(--ink); text-decoration: none; transition: transform .4s var(--spring), background-color .15s; }
    .btn:active:not(:disabled) { transform: scale(.96); transition-duration: .08s, .08s; }
    .btn:disabled { opacity: .5; }
    .btn-primary { background: var(--ink); color: var(--on-ink); }
    .btn-pay { background: var(--accent); color: var(--on-accent); }
    .btn-pay:active { background: var(--accent-press); }
    .btn-danger { background: var(--accent-soft); color: var(--accent-text); box-shadow: inset 0 0 0 2px currentColor; }
    .btn-sm { min-height: 44px; padding: var(--t) 14px 0; font-size: 15px; border-radius: 13px; }
    .btn-tint { background: var(--fill); }
    .btn-card { background: var(--surface); }
    .btn > .ico { margin-top: calc(var(--t) * -1); }
    .btn-icon > .ico, .btn-send > .ico { margin-top: 0; }
    .btn-icon { flex: 0 0 auto; width: 44px; min-height: 44px; padding: 0; border-radius: 22px; background: none; }
    .btn-icon.spin .ico { animation: spin .8s linear infinite; }
    .text-danger { color: var(--accent-text); }
    @keyframes spin { to { transform: rotate(360deg); } }

    /* ── Month grid and other tables ── */
    .table-container { background: var(--surface); border-radius: 22px; box-shadow: var(--lift); overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; font-size: 15px; text-align: left; }
    th { padding: 10px 8px; font-size: 14px; font-weight: 600; color: var(--muted); border-bottom: 1px solid var(--line); white-space: nowrap; }
    td { padding: 10px 8px; border-bottom: 1px solid var(--line); }
    th:first-child, td:first-child { padding-left: 14px; }
    th:last-child, td:last-child { padding-right: 14px; }
    tr:last-child td { border-bottom: 0; }
    .grid-table { min-width: 620px; }
    .grid-table td:first-child, .grid-table th:first-child { position: sticky; left: 0; z-index: 1; background: var(--surface); width: 150px; min-width: 150px; max-width: 240px; padding-left: 16px; overflow-wrap: anywhere; box-shadow: 1px 0 0 var(--line); }
    .grid-table th:not(:first-child), .grid-table td:not(:first-child) { text-align: center; }
    .mark { display: inline-flex; flex-direction: column; align-items: center; gap: 4px; font-size: 13.5px; font-weight: 600; line-height: 1.2; white-space: nowrap; }
    .mark.paid { color: var(--muted); }
    .mark.unpaid { color: var(--accent-text); }
    .mark.none { color: var(--muted); font-weight: 400; }

    /* ── Sheets ── */
    .modal-backdrop { position: fixed; inset: 0; z-index: 100; display: flex; align-items: flex-end; justify-content: center; background: var(--scrim); visibility: hidden; opacity: 0; transition: opacity .16s, visibility 0s .16s; }
    .modal-backdrop.show { visibility: visible; opacity: 1; transition: opacity .2s; }
    .modal { width: 100%; max-width: 560px; max-height: 94vh; max-height: 94dvh; overflow-y: auto; overscroll-behavior: contain; background: var(--surface); border-radius: 28px 28px 0 0; padding: 22px 18px 0; transform: translateY(56px); transition: transform .16s ease-in; }
    .show > .modal { transform: none; transition: transform .55s var(--spring); }
    .modal:focus-visible { outline: none; }
    .modal h3 { font-size: 23px; font-stretch: 108%; letter-spacing: -.01em; margin-bottom: 14px; overflow-wrap: anywhere; }
    .modal .table-container { box-shadow: none; border-radius: 16px; border: 1px solid var(--line); }
    .btn-row { position: sticky; bottom: 0; z-index: 2; display: flex; gap: 10px; margin: 8px -18px 0; padding: 12px 18px calc(16px + env(safe-area-inset-bottom)); background: var(--surface); }
    .btn-row .btn { flex: 1; min-height: 52px; }
    .btn-row .btn-primary, .btn-row .btn-danger, .btn-row .btn-pay { flex: 1.6; }
    .sub { color: var(--muted); font-size: 15px; margin: -8px 0 10px; }
    .form-group { margin-bottom: 14px; }
    .proposal-box + #action-modal-inputs > .form-group:first-child { margin-top: 14px; }
    .form-group label, .group-label { display: block; font-size: 15px; font-weight: 600; margin-bottom: 6px; }
    .pair { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
    input, select { width: 100%; min-height: 50px; padding: var(--t) 14px 0; border: 1px solid var(--edge); border-radius: 14px; font-size: 16px; background: var(--surface); }
    select { appearance: none; -webkit-appearance: none; padding-right: 40px; text-overflow: ellipsis; background-image: linear-gradient(45deg, transparent 50%, currentColor 50%), linear-gradient(-45deg, transparent 50%, currentColor 50%); background-size: 6px 6px; background-position: right 21px center, right 15px center; background-repeat: no-repeat; }
    input:focus-visible, select:focus-visible { outline: 3px solid var(--ink); outline-offset: 1px; }
    .search:focus-visible { outline-offset: 0; }
    .big-input { font-size: 30px; font-weight: 700; font-stretch: 112%; min-height: 64px; }
    .big-input::placeholder { font-weight: 400; font-stretch: 100%; font-size: 20px; }
    input[type="radio"] { width: 24px; height: 24px; min-height: 0; accent-color: var(--ink); display: block; }
    input[type="file"] { display: none; }
    input.invalid, select.invalid { border-color: var(--accent-text); box-shadow: 0 0 0 1px var(--accent-text); }
    .field-msg { color: var(--accent-text); font-size: 15px; font-weight: 600; margin-top: 5px; }
    .form-error { display: none; margin-top: 12px; padding: 12px 14px; border-radius: 14px; background: var(--accent-soft); color: var(--accent-text); font-weight: 600; font-size: 15px; }
    .form-error.show { display: block; }
    .proposal-box { background: var(--fill); border-radius: 18px; padding: 14px 16px; line-height: 1.5; overflow-wrap: anywhere; }
    .proposal-box ul { margin: 4px 0 0 20px; }
    .proposal-box > * + * { margin-top: 8px; }
    .proposal-box table { margin: 10px -8px -4px; width: calc(100% + 16px); }
    .proposal-box th:first-child, .proposal-box td:first-child { padding-left: 8px; }
    .proposal-box th:last-child, .proposal-box td:last-child { padding-right: 8px; }
    .proposal-box th, .proposal-box .num { overflow-wrap: normal; }
    .proposal-box th { white-space: normal; vertical-align: bottom; }
    .big-change { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; font-size: 24px; font-weight: 700; font-stretch: 112%; line-height: 1.2; }
    .big-change .ico { margin-top: -.28em; }
    .note { display: flex; gap: 9px; margin-top: 10px; padding: 11px 13px; border-radius: 14px; background: var(--surface); box-shadow: inset 0 0 0 1px var(--edge); font-size: 15px; line-height: 1.4; }
    .note .ico { width: 19px; height: 19px; margin-top: 1px; }
    .pay-items th[style*="none"] + th { padding-left: 14px; }
    .pay-items th:nth-last-child(2):has(+ th[style*="none"]) { padding-right: 14px; }
    .pay-items label { display: block; cursor: pointer; }
    .split-input { width: 92px; min-height: 44px; padding: var(--t) 10px 0; text-align: right; }
    .split-sum { margin-top: 10px; font-size: 15px; }
    .menu-list { display: flex; flex-direction: column; margin: 0 -8px; }
    .menu-item { min-height: 62px; padding: 9px 8px; display: flex; align-items: center; gap: 14px; width: 100%; text-align: left; font-size: 17px; font-weight: 600; line-height: 1.25; border-radius: 16px; color: var(--ink); text-decoration: none; }
    .menu-item small { display: block; margin-top: 2px; font-weight: 400; font-size: 14.5px; color: var(--muted); }
    .menu-item:active { background: var(--fill); }
    .menu-ico { width: 44px; height: 44px; border-radius: 14px; background: var(--fill); display: grid; place-items: center; flex: 0 0 auto; }
    .menu-item.danger { color: var(--accent-text); }
    @media (hover: hover) { .menu-item:hover { background: var(--fill); } .menu-item:hover .menu-ico { background: var(--surface); } }

    /* ── Ledger ── */
    .ledger-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
    .ledger-top .btn-icon { margin: -8px -8px 0 0; background: var(--fill); }
    .mini-stats { display: grid; grid-template-columns: repeat(4, auto); justify-content: space-between; gap: 12px; }
    .month-fees { margin: 4px 2px 6px; }
    .month-fees .soft { grid-column: 1 / -1; font-size: 13px; }
    .mini .l { font-size: 14px; color: var(--muted); line-height: 1.3; }
    .mini .v { font-size: 19px; font-weight: 700; line-height: 1.25; white-space: nowrap; }
    #ledgerModal .table-container { margin-bottom: 14px; }
    #ledger-body-msg { margin: 0 0 14px; }
    .ledger-figures { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; margin-bottom: 14px; }
    .ledger-figures .mini:first-child { grid-column: 1 / -1; }
    .ledger-figures .mini:first-child .v { font-size: 40px; font-stretch: 125%; line-height: 1.1; }
    @media (max-width: 639px) {
      #ledgerModal thead { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
      #ledgerModal table, #ledgerModal tbody { display: block; }
      #ledgerModal tr { display: grid; grid-template-columns: 1fr auto; column-gap: 12px; padding: 10px 14px; border-bottom: 1px solid var(--line); }
      #ledgerModal tr:last-child { border-bottom: 0; }
      #ledgerModal td { border: 0; padding: 0; }
      #ledgerModal td.l-what { grid-area: 1 / 1; font-weight: 600; }
      #ledgerModal td.l-date { grid-area: 2 / 1; color: var(--muted); font-size: 14px; }
      #ledgerModal td.l-amt { grid-area: 1 / 2; }
      #ledgerModal td.l-none { display: none; }
      #ledgerModal td.l-bal { grid-area: 2 / 2; color: var(--muted); font-size: 14px; font-weight: 400; }
      #ledgerModal td.l-bal::before { content: 'Balance '; }
      #ledgerModal td.l-debit::before { content: '+ '; }
      #ledgerModal td.l-credit::before { content: '\\2212 '; }
      #ledgerModal td[colspan] { grid-column: 1 / -1; }
    }

    /* ── Toasts ── */
    #toasts { position: fixed; left: 0; right: 0; top: 12px; z-index: 300; display: flex; flex-direction: column; align-items: center; gap: 8px; pointer-events: none; padding: 0 12px; }
    .toast { pointer-events: auto; width: 100%; max-width: 460px; display: flex; align-items: center; gap: 11px; padding: 6px 6px 6px 16px; border-radius: 20px; background: var(--ink); color: var(--on-ink); box-shadow: var(--float); font-weight: 600; line-height: 1.3; animation: drop .55s var(--spring); }
    .toast.error { background: var(--accent); color: var(--on-accent); }
    .toast .t-msg { padding: 11px 0 7px; min-width: 0; overflow-wrap: anywhere; }
    .toast .t-x { margin-left: auto; width: 44px; height: 44px; flex: 0 0 auto; display: grid; place-items: center; border-radius: 15px; }
    .toast :focus-visible { outline-color: currentColor; outline-offset: -4px; }
    @keyframes drop { from { transform: translateY(-80px); } }

    /* ── Events ── */
    .evt-top { display: flex; align-items: center; justify-content: space-between; margin-bottom: 14px; }
    .event-hero { background: var(--surface); border-radius: 24px; box-shadow: var(--lift); padding: 18px 18px 16px; margin-bottom: 14px; }
    .event-hero h2 { font-size: 23px; font-stretch: 108%; letter-spacing: -.01em; overflow-wrap: anywhere; }
    .event-hero .when { color: var(--muted); font-size: 15px; margin-top: 3px; }
    .event-hero .mini-stats { border-top: 1px solid var(--line); margin-top: 14px; padding-top: 12px; }
    .event-hero .note { box-shadow: none; background: var(--fill); }
    .evt-actions { display: flex; gap: 8px; flex-wrap: wrap; margin: 0 0 12px; }
    .evt-actions .searchbox { flex: 1 1 200px; }
    .evt-actions .btn { flex: 1 0 auto; }
    .seg.pick { background: none !important; padding: 0; gap: 8px; }
    .seg.pick::before { display: none; }
    .seg.pick > button { flex: 0 0 auto; display: inline-flex; align-items: center; gap: 8px; min-height: 48px; max-width: 280px; padding: var(--t) 16px 0 13px; border-radius: 16px; background: var(--surface); }
    .seg.pick > button span { overflow: hidden; text-overflow: ellipsis; }
    .seg.pick > button.on { background: var(--ink); color: var(--on-ink); }
    .seg.pick .ico { width: 19px; height: 19px; }
    .seg.pick > button:focus-visible { outline-offset: -3px; }
    .past { margin-top: 26px; }
    .sel-bar { position: sticky; top: 8px; z-index: 5; display: flex; align-items: center; justify-content: space-between; gap: 10px; background: var(--ink); color: var(--on-ink); border-radius: 18px; padding: 6px 6px 6px 18px; margin-bottom: 12px; box-shadow: var(--float); }
    .sel-bar > span { padding-top: var(--t); }
    .sel-bar .btn { background: var(--on-ink); color: var(--ink); }
    .chk { width: 26px; height: 26px; margin-left: 14px; border-radius: 9px; box-shadow: inset 0 0 0 2px var(--edge); flex: 0 0 auto; display: grid; place-items: center; color: transparent; }
    .chk.on { background: var(--ink); color: var(--on-ink); box-shadow: none; }
    .chk .ico { width: 17px; height: 17px; stroke-width: 3; }
    .chk + .row-main { padding-left: 4px; }
    .row-card.sel { background: var(--fill); }
    .row-card.locked-row .chk { visibility: hidden; }

    /* ── Chat ── */
    .chat-wrapper { display: flex; flex-direction: column; height: calc(100vh - 176px); height: calc(100dvh - 176px - env(safe-area-inset-bottom)); min-height: 340px; background: var(--surface); border-radius: 24px; box-shadow: var(--lift); overflow: hidden; }
    .chat-head { padding: 13px 18px 11px; border-bottom: 1px solid var(--line); color: var(--muted); font-size: 15px; }
    .chat-head h2 { display: inline; font-size: 17px; color: var(--ink); margin-right: 8px; }
    .chat-messages { flex: 1; overflow-y: auto; overscroll-behavior: contain; padding: 14px; display: flex; flex-direction: column; gap: 10px; }
    .chat-bubble { max-width: 90%; padding: 11px 15px; border-radius: 20px; line-height: 1.45; overflow-wrap: anywhere; }
    .chat-bubble.user { align-self: flex-end; background: var(--ink); color: var(--on-ink); border-bottom-right-radius: 6px; }
    .chat-bubble.bot { align-self: flex-start; background: var(--fill); border-bottom-left-radius: 6px; }
    .chat-bubble .with-ico { display: flex; align-items: center; gap: 8px; }
    .chat-bubble .hint { font-size: 15px; color: var(--muted); margin-top: 6px; }
    .chat-loading-indicator { display: none; padding: 4px 18px 10px; color: var(--muted); font-size: 15px; align-items: center; gap: 10px; }
    .count-beads { position: relative; display: inline-flex; width: 54px; height: 12px; align-items: center; }
    .count-beads::before { content: ''; position: absolute; left: 0; right: 0; height: 2px; background: var(--rod); }
    .count-beads i { position: relative; width: 11px; height: 12px; clip-path: polygon(50% 0, 100% 20%, 100% 80%, 50% 100%, 0 80%, 0 20%); background: var(--accent); animation: count 1.5s infinite var(--spring); }
    .count-beads i:nth-child(2) { animation-delay: .12s; }
    .count-beads i:nth-child(3) { animation-delay: .24s; }
    @keyframes count { 0%, 12% { transform: translateX(0); } 50%, 62% { transform: translateX(21px); } 100% { transform: translateX(0); } }
    .chat-input-bar { display: flex; gap: 6px; padding: 10px; border-top: 1px solid var(--line); align-items: center; }
    .chat-input { flex: 1; min-width: 0; border-radius: 24px; min-height: 48px; padding: var(--t) 18px 0; }
    .btn-send { width: 48px; min-height: 48px; padding: 0; border-radius: 24px; }
    .choice-container { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
    .choice-title { width: 100%; font-size: 15px; font-weight: 600; color: var(--muted); }
    .choice-pill, .shot-opt { background: var(--surface); box-shadow: inset 0 0 0 1px var(--edge); }
    .choice-pill { min-height: 44px; padding: 9px 16px 5px; border-radius: 22px; font-size: 15.5px; font-weight: 600; text-align: left; }
    .choice-pill:disabled, .shot-opt:disabled { opacity: .55; }
    .shot-options { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; margin-top: 10px; }
    .shot-opt { width: 100%; text-align: left; border-radius: 16px; padding: 11px 14px; display: flex; flex-direction: column; gap: 2px; }
    .shot-opt.best { box-shadow: inset 0 0 0 2px var(--ink); }
    .so-name { font-weight: 700; font-size: 17px; display: flex; flex-wrap: wrap; gap: 4px 8px; align-items: center; }
    .so-sub, .so-why { font-size: 14.5px; color: var(--muted); }
    .remember-row { background: var(--surface); border-radius: 16px; padding: 13px 14px; margin-top: 10px; }
    .remember-row .btn-row, .proposal-card-actions { position: static; margin: 12px 0 0; padding: 0; display: flex; flex-wrap: wrap; gap: 8px; background: none; }
    .remember-row .btn { min-height: 44px; }
    .chat-proposal-card { background: var(--surface); border-radius: 18px; padding: 14px; margin-top: 10px; }
    .chat-proposal-card h4 { font-size: 14.5px; font-weight: 600; color: var(--muted); }
    .chat-proposal-card .who { font-size: 18px; font-weight: 700; line-height: 1.3; }
    .chat-proposal-card .much { font-size: 30px; font-weight: 700; font-stretch: 120%; line-height: 1.15; }
    .chat-proposal-card table { margin: 10px -6px 0; width: calc(100% + 12px); font-size: 14.5px; }
    .chat-proposal-card th, .chat-proposal-card td { padding: 7px 6px !important; white-space: normal; }
    .proposal-card-actions .btn { flex: 1 1 auto; padding: var(--t) 14px 0; }
    .proposal-card-actions .btn-primary { flex: 1 0 100%; }
    .proposal-status-success { display: block; margin-top: 12px; padding: 12px 14px; border-radius: 14px; background: var(--ink); color: var(--on-ink); font-weight: 600; }
    .proposal-status-cancelled { color: var(--muted); margin-top: 10px; }

    /* ── Tablet and computer ── */
    @media (min-width: 640px) {
      .modal-backdrop { align-items: center; padding: 20px; }
      .modal { border-radius: 26px; padding: 26px 26px 0; transform: translateY(24px) scale(.98); }
      .modal.roomy { max-width: 740px; }
      .pay-items { max-height: 270px; overflow-y: auto; }
      .btn-row { margin: 8px -26px 0; padding: 14px 26px 22px; justify-content: flex-end; }
      .btn-row .btn { flex: 0 1 auto !important; min-width: 130px; }
      .hero .soroban, .digits { max-width: 400px; }
      .evt-actions .btn { flex: 0 0 auto; }
      .grid-table td:first-child { min-width: 200px; }
    }
    @media (min-width: 1024px) {
      :root { --pad: 28px; }
      body { padding-bottom: 40px; }
      .frame { max-width: 1440px; display: grid; grid-template-columns: 348px minmax(0, 1fr); gap: 36px; align-items: start; }
      .side { position: sticky; top: 0; max-height: 100vh; overflow-y: auto; scrollbar-width: none; margin: 0 -14px; padding: 8px 14px 20px; display: flex; flex-direction: column; }
      .side::-webkit-scrollbar { display: none; }
      .side > * { flex: 0 0 auto; }
      .main { padding-top: 24px; }
      .dock { position: static; padding: 0; margin: 2px 0 14px; pointer-events: auto; }
      .dock-pay, .dock::before { display: none; }
      .dock-nav { flex-direction: column; max-width: none; padding: 0; background: none; box-shadow: none; -webkit-backdrop-filter: none; backdrop-filter: none; --kr: 16px; --knob-bg: var(--surface); --knob: var(--lift); }
      .nav-btn { flex: none; flex-direction: row; justify-content: flex-start; gap: 13px; min-height: 48px; padding: 0 16px; font-size: 17px; border-radius: 16px; }
      .nav-btn span { padding-top: var(--t); }
      body .hero { display: block !important; }
      .digits { font-size: 40px; height: 42px; }
      .side-actions { display: grid; gap: 8px; }
      .side-actions .btn { min-height: 52px; }
      .phone-only { display: none !important; }
      .seg { display: inline-flex; max-width: 100%; }
      .seg > button { padding: var(--t) 18px 0; }
      .stick { padding: 8px 0; margin: -8px 0 0; }
      .stick .toolbar { margin-bottom: 12px; }
      .stick ~ .panel { padding-top: 6px; }
      .row-card { min-height: 62px; padding-right: 12px; gap: 14px; }
      .row-main { padding-left: 20px; }
      .row-card.cols .row-amt { min-width: 104px; }
      .chat-wrapper { height: calc(100vh - 48px); }
      .chat-bubble { max-width: 640px; }
      .proposal-card-actions .btn-primary { flex: 1 1 auto; }
      .chat-proposal-card { min-width: 440px; }
      #toasts { left: 384px; }
    }
    @media (max-width: 379px) {
      :root { --pad: 12px; }
      .seg > button { padding: var(--t) 6px 0; font-size: 14.5px; }
      .brand { font-size: 17px; }
      .digits { font-size: 42px; }
      .fact { font-size: 13px; }
      .fact b { font-size: 17px; }
      .row-card { gap: 8px; }
      .row-main { padding-left: 14px; }
      .mini .v { font-size: 17px; }
    }
    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after { animation-duration: .01ms !important; animation-iteration-count: 1 !important; transition-duration: .01ms !important; transition-delay: 0s !important; }
    }
  </style>
</head>
<body data-screen="students">
  <div id="toasts" aria-live="polite"></div>

  <div class="frame">
  <div class="side">
    <header class="topbar">
      <h1 class="brand">Abacus Ledger</h1>
      <div class="theme" id="theme-switch" data-slide="theme" role="group" aria-label="Colour theme">
        <button data-theme-set="light" aria-label="Light" title="Light"><i data-ico="sun"></i></button>
        <button data-theme-set="auto" aria-label="Same as this device" title="Same as this device"><i data-ico="device"></i></button>
        <button data-theme-set="dark" aria-label="Dark" title="Dark"><i data-ico="moon"></i></button>
      </div>
      <button class="btn btn-icon" id="btn-refresh" data-act="refresh" aria-label="Refresh" title="Refresh"><i data-ico="refresh"></i></button>
    </header>

    <div class="dock">
      <nav class="dock-nav" data-slide="nav" aria-label="Main">
        <button class="nav-btn active" data-tab="students"><i data-ico="people"></i><span>Students</span></button>
        <button class="nav-btn" data-tab="money"><i data-ico="rupee"></i><span>Money</span></button>
        <button class="nav-btn" data-tab="events"><i data-ico="calendar"></i><span>Events</span></button>
        <button class="nav-btn" data-tab="chat"><i data-ico="chat"></i><span>Chat</span></button>
      </nav>
      <button class="dock-pay" data-act="pay" aria-label="Record a payment"><i data-ico="plus"></i><span>Pay</span></button>
    </div>

    <section class="hero" aria-label="Totals">
      <div class="hero-label"><strong>To collect</strong><span class="count-of"><span id="stat-cont">0</span> students</span><b class="sr" id="stat-dues">₹0</b></div>
      <div class="soroban" id="soroban" aria-hidden="true"></div>
      <div class="digits" id="digits" aria-hidden="true"></div>
      <div class="facts">
        <div class="fact"><b id="stat-collected">₹0</b>collected <span id="stat-col-period">this month</span></div>
        <div class="fact"><b id="stat-dropped-dues">₹0</b>owed by <span id="stat-dropped-count">0</span> who left</div>
        <div class="fact"><b><span id="stat-active">0</span> active</b><span id="stat-hold">0</span> on hold</div>
      </div>
    </section>

    <div class="side-actions">
      <button class="btn btn-pay" id="btn-top-pay" data-act="pay"><i data-ico="plus"></i>Record payment</button>
      <button class="btn btn-card" data-act="add-student"><i data-ico="useradd"></i>Add student</button>
    </div>
  </div>

  <main class="main">

    <!-- ═════ TAB: STUDENTS ═════ -->
    <section id="tab-students" class="tab active" aria-label="Students">
      <div class="stick">
        <div class="toolbar">
          <div class="searchbox"><i data-ico="search"></i><input type="search" id="searchInput" class="search" aria-label="Search students" placeholder="Name, code or batch" oninput="filterCurrentScreen()"></div>
          <button class="btn btn-card phone-only" data-act="add-student"><i data-ico="useradd"></i>Add</button>
        </div>
        <div class="seg" id="cont-filter" data-group="students" data-slide="students">
          <button class="on" data-filter="all">All<span class="count" id="seg-cont-n"></span></button>
          <button data-filter="owes">Owes<span class="wide"> money</span><span class="count" id="seg-owes-n"></span></button>
          <button data-filter="hold">On hold<span class="count" id="seg-hold-n"></span></button>
          <button data-seg="dropped">Left<span class="wide">, still owes</span><span class="count" id="seg-drop-n"></span></button>
        </div>
      </div>
      <div id="panel-continuing" class="panel on">
        <div class="list" id="continuing-list"></div>
      </div>
      <div id="panel-dropped" class="panel">
        <div class="panel-head"><span>Students who left but still owe fees</span><strong id="dropped-total-label"></strong></div>
        <div class="list" id="dropped-list"></div>
      </div>
    </section>

    <!-- ═════ TAB: MONEY ═════ -->
    <section id="tab-money" class="tab" aria-label="Money">
      <div class="stick">
        <div class="toolbar">
          <div class="searchbox"><i data-ico="search"></i><input type="search" id="searchInput2" class="search" aria-label="Search by student name" placeholder="Student name" oninput="filterCurrentScreen()"></div>
        </div>
        <div class="seg" data-group="money" data-slide="money">
          <button class="on" data-seg="pending">Pending</button>
          <button data-seg="history">Payments</button>
          <button data-seg="month">Month<span class="wide"> report</span></button>
          <button data-seg="grid">Grid</button>
          <button data-seg="loss">Discounts</button>
        </div>
      </div>

      <div id="panel-pending" class="panel on">
        <div class="panel-head"><span>Every unpaid charge, oldest first</span><strong id="pending-total-label"></strong></div>
        <div class="list" id="pending-list"></div>
      </div>

      <div id="panel-history" class="panel">
        <div class="panel-head">
          <span>Recorded payments</span>
          <span class="panel-tools">
            <input type="month" id="history-month-input" aria-label="Month to show" onchange="loadPaymentHistory()">
            <button class="btn btn-sm btn-card" data-act="history-all">All months</button>
          </span>
        </div>
        <div class="list" id="history-list"></div>
      </div>

      <div id="panel-month" class="panel">
        <div class="panel-head">
          <label for="collections-month-input">Money received in</label>
          <input type="month" id="collections-month-input" onchange="loadCollectionsForMonth(this.value)">
        </div>
        <div class="mini-stats month-fees" id="month-fees"></div>
        <div class="list" id="collections-list"></div>
      </div>

      <div id="panel-grid" class="panel">
        <div class="panel-head"><span>Tuition by month</span><span class="legend" id="grid-legend"></span></div>
        <div class="table-container"><table class="grid-table"><thead id="grid-thead"></thead><tbody id="grid-tbody"></tbody></table></div>
      </div>

      <div id="panel-loss" class="panel">
        <div class="panel-head"><span>Discounts and written-off dues</span><strong id="loss-total-label"></strong></div>
        <div class="list" id="loss-list"></div>
      </div>
    </section>

    <!-- ═════ TAB: EVENTS ═════ -->
    <section id="tab-events" class="tab" aria-label="Events">
      <div id="events-root"></div>
    </section>

    <!-- ═════ TAB: CHAT ═════ -->
    <section id="tab-chat" class="tab" aria-label="Chat">
      <div class="chat-wrapper">
        <div class="chat-head"><h2>Assistant</h2>English, Hinglish, <span lang="hi">हिंदी</span></div>
        <div id="chat-messages" class="chat-messages" role="log" aria-label="Messages">
          <div class="chat-bubble bot">
            <div>Hello! Tell me what happened and I will prepare it for your approval. Nothing is saved until you tap Approve.</div>
            <div class="hint">Try: “Rahul ne 1000 diye”, “Who has pending fees?” or “Yash ne dedh hazaar diye”</div>
          </div>
        </div>
        <div id="chat-loading-indicator" class="chat-loading-indicator" role="status"><span class="count-beads" aria-hidden="true"><i></i><i></i><i></i></span> Thinking…</div>
        <div class="chat-input-bar">
          <button class="btn btn-icon" id="btn-chat-attach" title="Attach a payment screenshot" aria-label="Attach a payment screenshot" onclick="el('chat-file').click()"><i data-ico="picture"></i></button>
          <input type="file" id="chat-file" accept="image/*" aria-label="Payment screenshot" onchange="onChatFile_(this)">
          <input type="text" id="chat-input" class="chat-input" aria-label="Message" placeholder="Type a message" autocomplete="off" onkeydown="if(event.key==='Enter') sendChatMessage()">
          <button class="btn btn-primary btn-send" id="btn-chat-send" aria-label="Send" title="Send" onclick="sendChatMessage()"><i data-ico="send"></i></button>
        </div>
      </div>
    </section>
  </main>
  </div>

  <!-- ═════ SHEETS ═════ -->

  <!-- Record payment -->
  <div id="paymentModal" class="modal-backdrop">
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="pay-title" tabindex="-1">
      <h3 id="pay-title">Record a payment</h3>
      <div id="pay-step-input">
        <div class="form-group"><label for="pay-student-code">Student</label><select id="pay-student-code" onchange="onStudentSelectedForPayment(this.value)"></select></div>
        <div class="form-group"><label for="pay-amount">Amount (₹)</label><input type="number" inputmode="numeric" class="big-input" id="pay-amount" placeholder="e.g. 1000" min="1" oninput="updateCustomSplitRemaining()"></div>
        <div class="pair">
          <div class="form-group"><label for="pay-date">Date</label><input type="date" id="pay-date"></div>
          <div class="form-group"><label for="pay-method">Paid by</label>
            <select id="pay-method">
              <option value="UPI">UPI / GPay / PhonePe</option>
              <option value="CASH">Cash</option>
              <option value="BANK_TRANSFER">Bank transfer</option>
              <option value="OTHER">Other</option>
            </select>
          </div>
        </div>
        <div class="form-group"><label for="pay-ref">Reference (optional)</label><input type="text" id="pay-ref" placeholder="Transaction ID or a note"></div>

        <div class="group-label" id="pay-mode-label">Which fee does this pay?</div>
        <div class="seg" data-slide="paymode" role="group" aria-labelledby="pay-mode-label">
          <button class="active" id="pill-oldest" data-mode="OLDEST_FIRST">Oldest first</button>
          <button id="pill-specific" data-mode="SPECIFIC_ITEM">One item</button>
          <button id="pill-custom" data-mode="CUSTOM_SPLIT">Split it myself</button>
        </div>
        <div id="pay-items-container" style="display:none;">
          <div class="table-container pay-items">
            <table>
              <thead><tr><th id="th-select" style="display:none;"><span class="sr">Choose</span></th><th>Item</th><th class="num">Total</th><th class="num">Owed</th><th id="th-apply" class="num" style="display:none;">Pay now</th></tr></thead>
              <tbody id="pay-items-tbody"></tbody>
            </table>
          </div>
          <div id="custom-split-summary" class="split-sum" style="display:none;">
            <div>Split: <strong id="custom-split-total">₹0</strong> of <span id="custom-split-target">₹0</span></div>
            <div id="custom-split-leftover"></div>
          </div>
        </div>
        <div class="form-error" id="err-pay-input" role="alert"></div>
        <div class="btn-row">
          <button class="btn" data-act="close-pay">Cancel</button>
          <button class="btn btn-primary" data-act="review-pay">Review</button>
        </div>
      </div>

      <div id="pay-step-review" style="display:none;">
        <div class="proposal-box" id="pay-proposal-details"></div>
        <div class="form-error" id="err-pay-review" role="alert"></div>
        <div class="btn-row">
          <button class="btn" data-act="back-pay">Back</button>
          <button class="btn btn-primary" id="btn-confirm-commit" data-act="commit-pay">Confirm &amp; record</button>
        </div>
      </div>
    </div>
  </div>

  <!-- Cancel payment -->
  <div id="cancelPaymentModal" class="modal-backdrop">
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="cancel-title" tabindex="-1">
      <h3 id="cancel-title">Cancel this payment</h3>
      <div id="cancel-preview-content" class="proposal-box">Loading…</div>
      <div class="form-group" style="margin-top:14px;"><label for="cancel-payment-reason">Reason (required)</label><input type="text" id="cancel-payment-reason" placeholder="e.g. wrong amount entered, bounced"></div>
      <div class="form-error" id="err-cancel" role="alert"></div>
      <div class="btn-row">
        <button class="btn" data-act="close-cancel">Keep payment</button>
        <button class="btn btn-danger" id="btn-confirm-cancel-pmt" data-act="confirm-cancel">Cancel payment</button>
      </div>
    </div>
  </div>

  <!-- Move payment -->
  <div id="movePaymentModal" class="modal-backdrop">
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="move-title" tabindex="-1">
      <h3 id="move-title">Move payment to another student</h3>
      <div id="move-source-details" class="proposal-box">Loading…</div>
      <div class="form-group" style="margin-top:14px;"><label for="move-target-student">Move to</label><select id="move-target-student" onchange="previewMoveTarget(this.value)"></select></div>
      <div id="move-target-preview" class="proposal-box" style="display:none;"></div>
      <div class="form-group" style="margin-top:14px;"><label for="move-payment-reason">Reason (required)</label><input type="text" id="move-payment-reason" placeholder="e.g. entered on sibling by mistake"></div>
      <div class="form-error" id="err-move" role="alert"></div>
      <div class="btn-row">
        <button class="btn" data-act="close-move">Cancel</button>
        <button class="btn btn-primary" id="btn-confirm-move-pmt" data-act="confirm-move">Move payment</button>
      </div>
    </div>
  </div>

  <!-- Ledger -->
  <div id="ledgerModal" class="modal-backdrop">
    <div class="modal roomy" role="dialog" aria-modal="true" aria-labelledby="ledger-title" tabindex="-1">
      <div class="ledger-top">
        <h3 id="ledger-title">Ledger</h3>
        <button class="btn btn-icon" data-act="close-ledger" aria-label="Close" title="Close"><i data-ico="x"></i></button>
      </div>
      <div id="ledger-body-msg" class="form-error" role="alert"></div>
      <div class="ledger-figures">
        <div class="mini"><div class="l">Owes now</div><div class="v" id="ledger-stat-balance">₹0</div></div>
        <div class="mini"><div class="l">Charged</div><div class="v" id="ledger-stat-charged">₹0</div></div>
        <div class="mini"><div class="l">Paid</div><div class="v" id="ledger-stat-paid">₹0</div></div>
        <div class="mini"><div class="l">Taken off</div><div class="v" id="ledger-stat-lost">₹0</div></div>
      </div>
      <div class="table-container">
        <table>
          <thead><tr><th>Date</th><th>What</th><th class="num">Charge</th><th class="num">Paid</th><th class="num">Balance</th></tr></thead>
          <tbody id="ledger-tbody"></tbody>
        </table>
      </div>
      <div class="btn-row">
        <button class="btn" id="ledger-manage" data-act="manage">Manage</button>
        <button class="btn btn-pay" id="ledger-pay" data-act="pay-student">Record payment</button>
      </div>
    </div>
  </div>

  <!-- Add student -->
  <div id="addStudentModal" class="modal-backdrop">
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="add-title" tabindex="-1">
      <h3 id="add-title">Add a new student</h3>
      <div id="add-student-step-input">
        <div class="form-group"><label for="add-student-name">Full name *</label><input type="text" id="add-student-name" placeholder="e.g. Rahul Patil" autocomplete="off"></div>
        <div class="pair">
          <div class="form-group"><label for="add-student-level">Starting level *</label>
            <select id="add-student-level"><option value="Jr1">Jr1</option><option value="Jr2">Jr2</option><option value="Jr3">Jr3</option><option value="Jr4">Jr4</option><option value="Level 1">Level 1</option><option value="Level 2">Level 2</option><option value="Level 3">Level 3</option><option value="Level 4">Level 4</option><option value="Level 5">Level 5</option><option value="Level 6">Level 6</option><option value="Level 7">Level 7</option><option value="Level 8">Level 8</option><option value="Level 9">Level 9</option><option value="Level 10">Level 10</option><option value="Level 11">Level 11</option></select>
          </div>
          <div class="form-group"><label for="add-student-adm-date">Admission date *</label><input type="date" id="add-student-adm-date"></div>
        </div>
        <div class="form-group"><label for="add-student-code">Company ID (optional, you can add it later)</label><input type="text" id="add-student-code" placeholder="Leave empty if you do not have it yet" autocomplete="off"></div>
        <div class="form-group"><label for="add-student-batch">Batch (optional)</label><input type="text" id="add-student-batch" placeholder="e.g. Weekend A"></div>
        <div class="form-group"><label for="add-student-instructor">Instructor (optional)</label><input type="text" id="add-student-instructor" placeholder="e.g. Swati Mam"></div>
        <div class="form-group"><label for="add-student-dob">Date of birth (optional)</label><input type="date" id="add-student-dob"></div>
        <div class="form-error" id="err-add-input" role="alert"></div>
        <div class="btn-row">
          <button class="btn" data-act="close-add">Cancel</button>
          <button class="btn btn-primary" data-act="review-add">Review</button>
        </div>
      </div>
      <div id="add-student-step-review" style="display:none;">
        <div class="proposal-box" id="add-student-review-box"></div>
        <div class="form-error" id="err-add-review" role="alert"></div>
        <div class="btn-row">
          <button class="btn" data-act="back-add">Back</button>
          <button class="btn btn-primary" id="btn-confirm-add-student" data-act="confirm-add">Confirm &amp; add</button>
        </div>
      </div>
    </div>
  </div>

  <!-- Menu sheet (manage a student, a payment, a parent, or pick an event kind) -->
  <div id="manageModal" class="modal-backdrop">
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="manage-title" tabindex="-1">
      <h3 id="manage-title">Manage</h3>
      <div id="manage-sub" class="sub"></div>
      <div class="menu-list" id="manage-items"></div>
      <div class="btn-row"><button class="btn" data-act="close-manage">Close</button></div>
    </div>
  </div>

  <!-- Generic confirm sheet (hold, release, level up, drop, write-off, attendance) -->
  <div id="actionModal" class="modal-backdrop">
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="action-modal-title" tabindex="-1">
      <h3 id="action-modal-title">Confirm</h3>
      <div id="action-modal-review" class="proposal-box"></div>
      <div id="action-modal-inputs"></div>
      <div class="form-error" id="action-modal-error" role="alert"></div>
      <div class="btn-row">
        <button class="btn" id="btn-action-cancel" data-act="close-action">Cancel</button>
        <button class="btn btn-primary" id="btn-action-confirm">Confirm</button>
      </div>
    </div>
  </div>

  <!-- Create event -->
  <div id="createEventModal" class="modal-backdrop">
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="event-title" tabindex="-1">
      <h3 id="event-title">Create an event</h3>
      <div id="create-event-step-input">
        <div class="form-group"><label for="evt-new-name">Event name *</label><input type="text" id="evt-new-name" placeholder="e.g. Annual Competition"></div>
        <div class="form-group"><label for="evt-new-date">Event date *</label><input type="date" id="evt-new-date"></div>
        <div class="form-group"><label for="evt-new-amount">Fee per student (₹) *</label><input type="number" inputmode="numeric" id="evt-new-amount" value="500" min="1"></div>
        <div class="form-error" id="err-event-input" role="alert"></div>
        <div class="btn-row">
          <button class="btn" data-act="close-event">Cancel</button>
          <button class="btn btn-primary" data-act="review-event">Review</button>
        </div>
      </div>
      <div id="create-event-step-review" style="display:none;">
        <div class="proposal-box" id="create-event-review-box"></div>
        <div class="form-error" id="err-event-review" role="alert"></div>
        <div class="btn-row">
          <button class="btn" data-act="back-event">Back</button>
          <button class="btn btn-primary" id="btn-confirm-create-event" data-act="confirm-event">Create &amp; charge</button>
        </div>
      </div>
    </div>
  </div>

  <script>
    var currentData = ${initialJson};
    var currentTab = 'students';
    var segState = { students: 'continuing', money: 'pending' };
    var contFilter = 'all';
    var activeToken = null;
    var activePayName = '';
    var payPendingItems = [];
    var currentPayMode = 'OLDEST_FIRST';
    var currentCancelPaymentId = null;
    var currentMovePaymentId = null;
    var selectedEventId = null;
    var eventList = [];
    var eventDetails = null;

    // ───────── small helpers ─────────
    function el(id) { return document.getElementById(id); }
    function p2(n) { return (n < 10 ? '0' : '') + n; }
    function localToday() { var d = new Date(); return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()); }
    function inr(n) { return '₹' + Number(n || 0).toLocaleString('en-IN'); }
    function escapeHtml(str) {
      if (str === null || str === undefined) return '';
      return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }
    function hasBackend() { return typeof google !== 'undefined' && google.script && google.script.run; }
    function run_(fn, args, ok, fail) {
      if (!hasBackend()) { if (fail) fail(new Error('Not connected to the server.')); return; }
      var r = google.script.run
        .withSuccessHandler(function (x) { if (ok) ok(x); })
        .withFailureHandler(function (e) { if (fail) fail(e); });
      r[fn].apply(r, args || []);
    }
    function cleanErr(e) {
      var m = (e && e.message) ? e.message : String(e || 'Something went wrong');
      return m.replace(/^Error: /, '').replace(/^[A-Z_]{4,}: /, '');
    }
    function findStudent_(code) {
      var all = (currentData.continuing || []).concat(currentData.dropped || []);
      for (var i = 0; i < all.length; i++) if (all[i].student_code === code) return all[i];
      return null;
    }
    function nameOf(code) { var s = findStudent_(code); return s ? s.full_name : code; }

    // ───────── look: icons, friendly dates, the abacus, sliding controls ─────────
    var ICONS = {
      people: '<circle cx="9" cy="8" r="3.6"/><path d="M2.5 20c.4-3.9 3-6 6.5-6s6.1 2.1 6.5 6"/><path d="M16 4.8a3.6 3.6 0 0 1 0 6.5M18 14.4c2 .8 3.2 2.7 3.5 5.6"/>',
      rupee: '<path d="M6.5 4h11M6.5 8.8h11M6.5 4h3.3c6.2 0 6.2 9.6 0 9.6H6.5L15 20.5"/>',
      calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="3.5"/><path d="M3.5 10h17M8 2.8v4M16 2.8v4"/>',
      chat: '<path d="M20.5 11.5c0 4.4-3.8 7.7-8.5 7.7-1.2 0-2.4-.2-3.4-.6L4 20l1.2-3.9a7.3 7.3 0 0 1-1.7-4.6c0-4.4 3.8-7.7 8.5-7.7s8.5 3.3 8.5 7.7z"/>',
      plus: '<path d="M12 5v14M5 12h14"/>',
      useradd: '<circle cx="10" cy="8" r="3.8"/><path d="M3 20.5c.4-4 3.2-6.2 7-6.2 1.4 0 2.7.3 3.7.9M18.5 14.5v6M15.5 17.5h6"/>',
      search: '<circle cx="10.8" cy="10.8" r="6.5"/><path d="M15.7 15.7l4.8 4.8"/>',
      refresh: '<path d="M20 11.5A8 8 0 1 0 18 17.3M20 5v6.5h-6.5"/>',
      sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.5 1.5M17.2 17.2l1.5 1.5M18.7 5.3l-1.5 1.5M6.8 17.2l-1.5 1.5"/>',
      moon: '<path d="M20 14.3A8.3 8.3 0 0 1 9.7 4a8.3 8.3 0 1 0 10.3 10.3z"/>',
      device: '<rect x="6.5" y="2.8" width="11" height="18.4" rx="2.8"/><path d="M10.8 18h2.4"/>',
      x: '<path d="M6 6l12 12M18 6L6 18"/>',
      check: '<path d="M5 12.5l4.7 4.7L19.5 7"/>',
      alert: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.2M12 16.3v.1"/>',
      info: '<circle cx="12" cy="12" r="9"/><path d="M12 11.3v5.2M12 7.7v.1"/>',
      go: '<path d="M9.5 6l6 6-6 6"/>',
      right: '<path d="M4.5 12h15M13.5 6l6 6-6 6"/>',
      book: '<path d="M5 5.5A2.5 2.5 0 0 1 7.5 3H19v18H7.5A2.5 2.5 0 0 1 5 18.5zM5 18.5A2.5 2.5 0 0 1 7.5 16H19"/>',
      pause: '<path d="M8.5 5.5v13M15.5 5.5v13"/>',
      play: '<path d="M8 5l11 7-11 7z"/>',
      tag: '<path d="M3.5 11.5v-6a2 2 0 0 1 2-2h6l9 9-8 8zM8 8v.1"/>',
      cap: '<path d="M12 4.5L2.5 9.5l9.5 5 9.5-5zM6.5 12v4.5c1.5 1.5 3.3 2.2 5.5 2.2s4-.7 5.5-2.2V12M21.5 9.5v5"/>',
      exit: '<path d="M14 4H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h7M10.5 12H21M17 8l4 4-4 4"/>',
      strike: '<path d="M7 3.5h10a2 2 0 0 1 2 2v15l-3.5-2-3.5 2-3.5-2-3.5 2v-15a2 2 0 0 1 2-2zM9.5 8l5 5M14.5 8l-5 5"/>',
      swap: '<path d="M4 8.5h15M15 4.5l4 4-4 4M20 15.5H5M9 11.5l-4 4 4 4"/>',
      phone: '<path d="M8.3 3.5H5.5a2 2 0 0 0-2 2.2c.6 8 6.8 14.2 14.8 14.8a2 2 0 0 0 2.2-2v-2.8l-4.5-1.7-2 2a13 13 0 0 1-6-6l2-2z"/>',
      undo: '<path d="M8.5 5l-5 5 5 5M3.5 10H14a6 6 0 0 1 0 10h-3"/>',
      trash: '<path d="M4 6.5h16M9 6.5V4h6v2.5M6 6.5l1 14h10l1-14M10 11v5.5M14 11v5.5"/>',
      bell: '<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15zM10 21h4"/>',
      smile: '<circle cx="12" cy="12" r="9"/><path d="M8.3 14.3c2 2.4 5.4 2.4 7.4 0M9 9.5v.1M15 9.5v.1"/>',
      ban: '<circle cx="12" cy="12" r="9"/><path d="M5.7 5.7l12.6 12.6"/>',
      pencil: '<path d="M4 20l1-4.5L16.5 4l3.5 3.5L8.5 19zM14 6.5l3.5 3.5"/>',
      trophy: '<path d="M7.5 4h9v5.5a4.5 4.5 0 0 1-9 0zM7.5 5.5H4c0 3.5 1.5 5 3.7 5M16.5 5.5H20c0 3.5-1.5 5-3.7 5M12 14v3.5M8 20.5h8c0-2-1.5-3-4-3s-4 1-4 3z"/>',
      copy: '<rect x="8.5" y="8.5" width="12" height="12" rx="3"/><path d="M15.5 8.5V6a2.5 2.5 0 0 0-2.5-2.5H6A2.5 2.5 0 0 0 3.5 6v7A2.5 2.5 0 0 0 6 15.5h2.5"/>',
      picture: '<rect x="3.5" y="4" width="17" height="16" rx="3.5"/><circle cx="9" cy="9.5" r="1.6"/><path d="M4 17l4.5-4 3.5 3 4-4.5 4.5 4.5"/>',
      send: '<path d="M12 19.5v-15M5.5 11L12 4.5l6.5 6.5"/>'
    };
    function ico_(name) { return '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">' + (ICONS[name] || '') + '</svg>'; }
    function drawIcons_() { document.querySelectorAll('[data-ico]').forEach(function (n) { n.outerHTML = ico_(n.dataset.ico); }); }
    function note_(html) { return '<div class="note">' + ico_('alert') + '<div>' + html + '</div></div>'; }
    // A bead as a mark: full = paid, half = part paid, empty = due.
    function bead_(state) {
      var shape = 'M1 6L4.5 1h8L16 6l-3.500 5h-8z';
      return '<svg class="bead" viewBox="0 0 17 12" aria-hidden="true">' +
        (state === 'paid' ? '<path class="fillin" d="' + shape + '"/>' : (state === 'partial' ? '<path class="fillin" d="M1 6h15l-3.500 5h-8z"/>' : '')) + '<path d="' + shape + '"/></svg>';
    }

    var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    // These return text that is already safe to put in HTML. Anything unexpected is shown as it came.
    function niceDate_(v) {
      var m = /^([0-9]{4})-([0-9]{2})-([0-9]{2})/.exec(String(v || ''));
      return m && MONTHS[m[2] - 1] ? Number(m[3]) + ' ' + MONTHS[m[2] - 1] + ' ' + m[1] : escapeHtml(v);
    }
    function niceMonth_(v, short) {
      var m = /^([0-9]{4})-([0-9]{2})$/.exec(String(v || ''));
      return m && MONTHS[m[2] - 1] ? MONTHS[m[2] - 1] + (short && Number(m[1]) === new Date().getFullYear() ? '' : ' ' + m[1]) : escapeHtml(v);
    }
    function niceMethod_(v) { return { CASH: 'Cash', BANK_TRANSFER: 'Bank transfer', OTHER: 'Other' }[v] || escapeHtml(v); }
    function niceCharge_(type, period) {
      var t = { TUITION: 'Tuition', KIT: 'Registration kit', BOOK: 'Book', EVENT: 'Event', OPENING: 'Opening balance' }[type] || escapeHtml(type);
      return type === 'KIT' || !period ? t : t + ', ' + niceMonth_(period);
    }

    // The abacus. One rod per digit: the top bead is 5, each lower bead is 1, and a bead counts when it touches the bar.
    function rodsHtml_(n) {
      var rod = '<span class="rod"><b style="top:0"></b>';
      for (var i = 0; i < 4; i++) rod += '<b class="down" style="top:calc(var(--b) + var(--gap) + 5px + var(--b) * ' + i + ')"></b>';
      return new Array(n + 1).join(rod + '</span>');
    }
    function setAbacus_(total) {
      var text = Math.max(0, Math.round(Number(total) || 0)).toLocaleString('en-IN');
      var digits = text.replace(/,/g, ''), n = Math.max(7, digits.length + 1), box = el('soroban');
      if (box.children.length !== n) { box.innerHTML = rodsHtml_(n); void box.offsetWidth; }
      var html = '', blank = n - digits.length;
      for (var i = 0; i < n; i++) {
        var d = i < blank ? 0 : Number(digits.charAt(i - blank));
        var b = box.children[i].children;
        box.children[i].style.transitionDelay = (n - 1 - i) * 35 + 'ms';
        b[0].className = d >= 5 ? 'set down' : '';
        for (var k = 0; k < 4; k++) b[k + 1].className = k < d % 5 ? 'set' : 'down';
      }
      for (var s = 0; s < blank - 1; s++) html += '<span></span>';
      html += '<span class="rupee">₹</span>';
      for (var j = 0; j < text.length; j++) {
        if (text.charAt(j) === ',') continue;
        html += '<span>' + text.charAt(j) + (text.charAt(j + 1) === ',' ? '<i>,</i>' : '') + '</span>';
      }
      el('digits').innerHTML = html;
    }

    // Sliding controls: one knob per [data-slide] box, springing to whichever button is on.
    var slideAt = {};
    function setKnob_(box, p) {
      box.style.setProperty('--kx', p.x + 'px'); box.style.setProperty('--ky', p.y + 'px');
      box.style.setProperty('--kw', p.w + 'px'); box.style.setProperty('--kh', p.h + 'px');
    }
    function paintSlide_(box) {
      var on = box.querySelector('button.on, button.active'), nav = box.dataset.slide === 'nav';
      box.querySelectorAll('button').forEach(function (b) {
        if (!nav) b.setAttribute('aria-pressed', b === on ? 'true' : 'false');
        else if (b === on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
      });
      if (!on || !on.offsetWidth) return;
      var key = box.dataset.slide, now = { x: on.offsetLeft, y: on.offsetTop, w: on.offsetWidth, h: on.offsetHeight };
      var fits = box.scrollWidth <= box.clientWidth + 1;
      box.classList.toggle('fits', fits);
      if (!fits) box.scrollLeft = now.x - (box.clientWidth - now.w) / 2;
      if (!box.classList.contains('live')) {
        setKnob_(box, slideAt[key] || now);
        void box.offsetWidth;
        box.classList.add('live');
      }
      setKnob_(box, now);
      slideAt[key] = now;
    }
    function paintSlides_() { document.querySelectorAll('[data-slide]').forEach(paintSlide_); }

    // The knob can also be dragged from stop to stop.
    var drag = null;
    function nearest_(box, x) {
      var best = null, gap = Infinity;
      box.querySelectorAll('button').forEach(function (b) {
        var r = b.getBoundingClientRect(), g = Math.abs(r.left + r.width / 2 - x);
        if (g < gap) { gap = g; best = b; }
      });
      return best;
    }
    document.addEventListener('pointerdown', function (e) {
      var box = e.target.closest ? e.target.closest('[data-slide]') : null;
      if (!box || e.button || !box.classList.contains('fits') || box.classList.contains('pick') || getComputedStyle(box).flexDirection === 'column') return;
      drag = { box: box, x: e.clientX, moved: false };
    });
    document.addEventListener('pointermove', function (e) {
      if (!drag || (!drag.moved && Math.abs(e.clientX - drag.x) < 8)) return;
      drag.moved = true;
      drag.box.classList.add('held');
      var near = nearest_(drag.box, e.clientX), at = slideAt[drag.box.dataset.slide], r = drag.box.getBoundingClientRect(), w = near.offsetWidth;
      var x = Math.max(near.parentNode.firstElementChild.offsetLeft, Math.min(e.clientX - r.left - w / 2, r.width - w - 4));
      setKnob_(drag.box, { x: x, y: at.y, w: w, h: at.h });
    });
    document.addEventListener('pointerup', function (e) {
      var d = drag; drag = null;
      if (!d || !d.moved) return;
      void d.box.offsetWidth;
      d.box.classList.remove('held');
      var near = nearest_(d.box, e.clientX);
      if (near.classList.contains('on') || near.classList.contains('active')) paintSlide_(d.box); else near.click();
    });
    document.addEventListener('pointercancel', function () {
      if (drag) { drag.box.classList.remove('held'); paintSlide_(drag.box); drag = null; }
    });

    function setTheme_(mode) {
      themeMode = mode;
      try { localStorage.setItem('abacus-theme', mode); } catch (e) {}
      paintTheme_();
      markTheme_();
    }
    function markTheme_() {
      document.querySelectorAll('[data-theme-set]').forEach(function (b) { b.classList.toggle('on', b.dataset.themeSet === themeMode); });
      paintSlide_(el('theme-switch'));
    }

    // ───────── feedback: toasts, inline errors, field errors ─────────
    function toast(msg, type, ms) {
      var box = el('toasts');
      var t = document.createElement('div');
      t.className = 'toast ' + (type || 'info');
      if (type === 'error') t.setAttribute('role', 'alert');
      var ic = type === 'error' ? 'alert' : (type === 'success' ? 'check' : 'info');
      t.innerHTML = ico_(ic) + '<span class="t-msg"></span><button class="t-x" aria-label="Dismiss">' + ico_('x') + '</button>';
      t.querySelector('.t-msg').textContent = msg;
      t.querySelector('.t-x').onclick = function () { if (t.parentNode) t.parentNode.removeChild(t); };
      box.appendChild(t);
      setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, ms || (type === 'error' ? 7000 : 4200));
      return t;
    }
    function showErr(id, msg) { var n = el(id); n.textContent = msg; n.classList.add('show'); }
    function hideErr(id) { var n = el(id); n.textContent = ''; n.classList.remove('show'); }
    function fieldErr(inputId, msg) {
      var inp = el(inputId);
      inp.classList.add('invalid');
      var n = inp.parentNode.querySelector('.field-msg');
      if (!n) { n = document.createElement('div'); n.className = 'field-msg'; inp.parentNode.appendChild(n); }
      n.textContent = msg;
      try { inp.focus(); } catch (e) {}
      return false;
    }
    function clearFields(root) {
      root.querySelectorAll('.invalid').forEach(function (i) { i.classList.remove('invalid'); });
      root.querySelectorAll('.field-msg').forEach(function (n) { n.parentNode.removeChild(n); });
    }
    function clearOnEdit_(e) {
      var t = e.target;
      if (t && t.classList && t.classList.contains('invalid')) {
        t.classList.remove('invalid');
        var n = t.parentNode.querySelector('.field-msg');
        if (n) n.parentNode.removeChild(n);
      }
    }
    document.addEventListener('input', clearOnEdit_);
    document.addEventListener('change', clearOnEdit_);

    var focusBack = null;
    function openModal(id) {
      var m = el(id), sheet = m.querySelector('.modal');
      if (!topModal_()) focusBack = document.activeElement;
      m.classList.add('show');
      document.body.classList.add('locked');
      sheet.scrollTop = 0;
      sheet.focus({ preventScroll: true });
      paintSlides_();
    }
    function topModal_() { var all = document.querySelectorAll('.modal-backdrop.show'); return all[all.length - 1] || null; }
    // Escape works like the sheet's own Cancel / Back button, and does nothing while something is being saved.
    function leaveModal_(m) {
      var out = [].slice.call(m.querySelectorAll('[data-act^="close-"], [data-act^="back-"]')).filter(function (b) { return b.offsetParent && !b.disabled; })[0];
      var busy = [].slice.call(m.querySelectorAll('.btn-row .btn-primary, .btn-row .btn-danger')).some(function (b) { return b.offsetParent && b.disabled; });
      if (out && !busy) out.click();
    }
    document.addEventListener('keydown', function (e) {
      var m = topModal_();
      if (!m) return;
      if (e.key === 'Escape') { leaveModal_(m); return; }
      if (e.key !== 'Tab') return;
      var list = [].slice.call(m.querySelectorAll('button, input, select, a[href]')).filter(function (n) { return n.offsetParent && !n.disabled; });
      if (!list.length) return;
      var first = list[0], last = list[list.length - 1], at = document.activeElement;
      if (e.shiftKey && (at === first || at === m.querySelector('.modal'))) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && at === last) { e.preventDefault(); first.focus(); }
    });
    // Tapping outside closes only the sheets where nothing can be lost.
    document.addEventListener('click', function (e) {
      if (e.target.id === 'manageModal' || e.target.id === 'ledgerModal') closeModal(e.target.id);
    });
    function closeModal(id) {
      if (!el(id).classList.contains('show')) return;
      el(id).classList.remove('show');
      if (topModal_()) return;
      document.body.classList.remove('locked');
      if (focusBack && document.contains(focusBack)) focusBack.focus({ preventScroll: true });
    }

    // ───────── start-up ─────────
    window.onload = function () {
      drawIcons_();
      markTheme_();
      var today = localToday();
      var month = currentData.period || today.substring(0, 7);
      el('pay-date').value = today;
      el('add-student-adm-date').value = today;
      el('evt-new-date').value = today;
      el('collections-month-input').value = month;
      el('history-month-input').value = month;
      renderAll(currentData);   // also shows the events list and loads the open event
      paintSlides_();
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(paintSlides_);
    };
    window.addEventListener('resize', paintSlides_);

    // ───────── navigation ─────────
    function switchTab(tabId) {
      currentTab = tabId;
      document.body.setAttribute('data-screen', tabId);
      ['students', 'money', 'events', 'chat'].forEach(function (t) {
        el('tab-' + t).classList.toggle('active', t === tabId);
      });
      document.querySelectorAll('.nav-btn').forEach(function (b) { b.classList.toggle('active', b.dataset.tab === tabId); });
      if (tabId === 'events') loadEventsTab();
      if (tabId === 'money' && segState.money === 'history') loadPaymentHistory();
      filterCurrentScreen();
      paintSlides_();
      window.scrollTo(0, 0);
    }

    function showSeg(group, seg) {
      segState[group] = seg;
      var bar = document.querySelector('.seg[data-group="' + group + '"]');
      bar.querySelectorAll('button').forEach(function (b) {
        b.classList.toggle('on', b.dataset.seg ? b.dataset.seg === seg : (seg === 'continuing' && b.dataset.filter === contFilter));
      });
      var panels = group === 'students' ? ['continuing', 'dropped'] : ['pending', 'history', 'month', 'grid', 'loss'];
      panels.forEach(function (p) { el('panel-' + p).classList.toggle('on', p === seg); });
      if (group === 'money' && seg === 'history') loadPaymentHistory();
      filterCurrentScreen();
      paintSlides_();
      // The bar stays at the top while scrolling; a new list should start from its first row.
      var top = bar.closest('.tab').getBoundingClientRect().top + window.scrollY;
      if (window.scrollY > top) window.scrollTo(0, top);
    }

    // One click handler for every button, so names/codes never sit inside inline script.
    document.addEventListener('click', function (ev) {
      var t = ev.target;
      var nav = t.closest ? t.closest('[data-tab]') : null;
      if (nav) { switchTab(nav.dataset.tab); return; }
      var seg = t.closest ? t.closest('.seg button[data-seg]') : null;
      if (seg) { showSeg(seg.parentNode.dataset.group, seg.dataset.seg); return; }
      var flt = t.closest ? t.closest('[data-filter]') : null;
      if (flt) {
        contFilter = flt.dataset.filter;
        sortContinuing_();
        showSeg('students', 'continuing');
        return;
      }
      var th = t.closest ? t.closest('[data-theme-set]') : null;
      if (th) { setTheme_(th.dataset.themeSet); return; }
      var efl = t.closest ? t.closest('[data-efilter]') : null;
      if (efl) { evFilter = efl.dataset.efilter; rerenderEvent_(); return; }
      var dfl = t.closest ? t.closest('[data-dfilter]') : null;
      if (dfl) { demoFilter = dfl.dataset.dfilter; var bx = el('event-detail-box'); if (bx) bx.innerHTML = eventDetailHtml_(selectedEventId); paintSlides_(); return; }
      var mode = t.closest ? t.closest('[data-mode]') : null;
      if (mode) { setPayMode(mode.dataset.mode); return; }
      var a = t.closest ? t.closest('[data-act]') : null;
      if (!a || a.disabled) return;
      var act = a.dataset.act, code = a.dataset.code, id = a.dataset.id;
      switch (act) {
        case 'pay': openPaymentModal(); break;
        case 'pay-student': closeModal('ledgerModal'); openPaymentModal(code); break;
        case 'pay-charge': openPaymentModal(code, a.dataset.charge); break;
        case 'ledger': openStudentLedger(code); break;
        case 'manage': closeModal('ledgerModal'); openManage(code); break;
        case 'close-manage': closeModal('manageModal'); break;
        case 'manage-do': closeModal('manageModal'); manageDo_(a.dataset.what, code); break;
        case 'add-student': openAddStudentModal(); break;
        case 'refresh': refreshData(true); break;
        case 'history-all': loadPaymentHistory(true); break;
        case 'close-pay': closePaymentModal(); break;
        case 'review-pay': reviewPaymentProposal(); break;
        case 'back-pay': backToPayInput(); break;
        case 'commit-pay': confirmPaymentCommit(); break;
        case 'pay-row': openPaymentMenu_(id); break;
        case 'cancel-pay-row': closeModal('manageModal'); openCancelPaymentModal(id); break;
        case 'undo-discount': promptUndoDiscount(id); break;
        case 'move-pay-row': closeModal('manageModal'); openMovePaymentModal(id); break;
        case 'close-cancel': closeCancelPaymentModal(); break;
        case 'confirm-cancel': confirmCancelPayment(); break;
        case 'close-move': closeMovePaymentModal(); break;
        case 'confirm-move': confirmMovePayment(); break;
        case 'close-ledger': closeLedgerModal(); break;
        case 'close-add': closeAddStudentModal(); break;
        case 'review-add': reviewAddStudent(); break;
        case 'back-add': backToAddStudentInput(); break;
        case 'confirm-add': confirmAddStudent(); break;
        case 'close-action': closeActionModal(); break;
        case 'new-event': openNewEventChooser(); break;
        case 'newevt-do': closeModal('manageModal'); if (a.dataset.what === 'demo') promptNewDemo(); else openCreateEventModal(); break;
        case 'add-prospect': promptAddProspect(id); break;
        case 'copy-numbers': copyNumbers_(); break;
        case 'prospect-more': prospectMore_(id); break;
        case 'prospect-join': var pj = prospectById_(id); if (pj) promptJoinProspect(pj); break;
        case 'prospect-do': closeModal('manageModal'); prospectDo_(a.dataset.what, id, a.dataset.adv); break;
        case 'close-event': closeCreateEventModal(); break;
        case 'review-event': previewCreateEventModal(); break;
        case 'back-event': backToCreateEventInput(); break;
        case 'confirm-event': confirmCreateEvent(); break;
        case 'pick-event': selectEvent_(id); break;
        case 'enrol-mode': enrolMode = !enrolMode; if (!enrolMode) enrolSel = {}; rerenderEvent_(); break;
        case 'enrol-toggle': enrolSel[code] = !enrolSel[code]; rerenderEvent_(code); break;
        case 'enrol-confirm': promptNotEnrolledBulk(); break;
        case 'absent': promptMarkAbsent(a.dataset.event, code); break;
        case 'present': promptMarkPresent(a.dataset.event, code); break;
      }
    });

    // ───────── rendering ─────────
    function renderAll(d) {
      currentData = d;
      var s = d.summary;
      el('stat-cont').textContent = s.continuing_count;
      el('stat-active').textContent = s.active_count;
      el('stat-hold').textContent = s.on_hold_count;
      el('stat-dues').textContent = inr(s.total_outstanding);
      setAbacus_(s.total_outstanding);
      el('stat-collected').textContent = inr(s.month_collections);
      el('stat-col-period').textContent = 'in ' + niceMonth_(d.period, true);
      el('stat-dropped-dues').textContent = inr(s.dropped_dues_total);
      el('stat-dropped-count').textContent = s.dropped_dues_count;
      el('seg-cont-n').textContent = d.continuing.length;
      el('seg-drop-n').textContent = d.dropped.length;
      el('seg-owes-n').textContent = d.continuing.filter(function (x) { return x.outstanding > 0; }).length;
      el('seg-hold-n').textContent = d.continuing.filter(function (x) { return x.status === 'ON_HOLD'; }).length;

      renderContinuing(d.continuing);
      renderPending(d.pending);
      renderGrid(d.grid);
      renderDropped(d.dropped);
      renderLosses(d.losses, d.discounts || []);
      renderMonthFees(d.month_fees, d.period);
      renderCollections(d.collections);
      if (d.payment_history) renderPaymentHistory(d.payment_history);
      if (d.events) { eventList = d.events; renderEvents(); }
      populateStudentDropdowns(d.continuing, d.dropped);
      filterCurrentScreen();
      paintSlides_();
    }

    // cleared = true draws an abacus set to zero, for lists that are empty because the amount is zero
    function emptyBox(big, small, cleared) {
      return '<div class="empty">' + (cleared ? '<div class="soroban mini" aria-hidden="true">' + rodsHtml_(5) + '</div>' : '') +
        '<div class="big">' + escapeHtml(big) + '</div><div>' + escapeHtml(small || '') + '</div></div>';
    }
    function card(cls, html, search) {
      var d = document.createElement('div');
      d.className = 'row-card ' + (cls || '');
      if (search !== undefined) d.dataset.search = String(search).toLowerCase();
      d.innerHTML = html;
      return d;
    }
    // The name side of a student row: a button that opens the ledger. bits are already escaped.
    function nameButton_(code, name, bits, chip) {
      return '<button class="row-main" data-act="ledger" data-code="' + escapeHtml(code) + '" title="Open ledger"><span class="row-title">' + escapeHtml(name) + '<span class="go phone-only">' + ico_('go') + '</span>' + (chip || '') + '</span>' +
        '<span class="row-sub bits">' + bits.map(function (b) { return '<span>' + b + '</span>'; }).join('') + '</span></button>';
    }
    function smallBtn_(act, code, label, cls) {
      return '<button class="btn btn-sm btn-tint ' + (cls || '') + '" data-act="' + act + '" data-code="' + escapeHtml(code) + '">' + label + '</button>';
    }

    function renderContinuing(students) {
      var box = el('continuing-list');
      box.innerHTML = '';
      if (!students.length) { box.innerHTML = emptyBox('No students yet', 'Use the Add button at the top to add the first one.'); return; }
      students.forEach(function (s, i) {
        var hold = s.status === 'ON_HOLD';
        var c = card('cols',
          nameButton_(s.student_code, s.full_name, [
            escapeHtml(s.current_level), escapeHtml(s.batch || 'No batch'), escapeHtml(s.student_code)],
            hold ? ' <span class="chip">' + ico_('pause') + 'On hold</span>' : '') +
          '<div class="row-amt">' + (s.outstanding > 0 ? '<div class="amt">' + inr(s.outstanding) + '</div>' : '<div class="amt ok">' + bead_('paid') + 'Paid up</div>') + '</div>' +
          '<div class="row-actions">' + smallBtn_('pay-student', s.student_code, 'Pay') +
            smallBtn_('ledger', s.student_code, 'Ledger', 'wide') + smallBtn_('manage', s.student_code, 'Manage', 'wide') + '</div>',
          s.student_code + ' ' + s.full_name + ' ' + (s.batch || ''));
        c.dataset.owes = s.outstanding > 0 ? '1' : '0';
        c.dataset.status = s.status;
        c.dataset.amount = s.outstanding;
        c.dataset.place = i;
        box.appendChild(c);
      });
      sortContinuing_();
    }
    // "Owes" lists the biggest amount first. Every other view keeps the normal order.
    function sortContinuing_() {
      var box = el('continuing-list'), key = contFilter === 'owes' ? 'amount' : 'place', way = contFilter === 'owes' ? -1 : 1;
      [].slice.call(box.querySelectorAll('.row-card')).sort(function (a, b) {
        return way * (a.dataset[key] - b.dataset[key]) || a.dataset.place - b.dataset.place;
      }).forEach(function (r) { box.appendChild(r); });
    }

    function renderDropped(dropped) {
      var box = el('dropped-list');
      box.innerHTML = '';
      var tot = 0;
      if (!dropped.length) box.innerHTML = emptyBox('Nobody owes after leaving', 'Dropped students with unpaid fees will show up here.', true);
      dropped.forEach(function (d) {
        tot += d.outstanding;
        box.appendChild(card('',
          nameButton_(d.student_code, d.full_name, ['Left ' + (niceDate_(d.drop_date) || '—'), escapeHtml(d.student_code)]) +
          '<div class="row-amt"><div class="amt">' + inr(d.outstanding) + '</div></div>' +
          '<div class="row-actions">' + smallBtn_('ledger', d.student_code, 'Ledger', 'wide') + smallBtn_('manage', d.student_code, 'Manage') + '</div>',
          d.student_code + ' ' + d.full_name));
      });
      el('dropped-total-label').textContent = dropped.length ? inr(tot) + ' to chase' : '';
    }

    function renderPending(pending) {
      var box = el('pending-list');
      box.innerHTML = '';
      var tot = 0;
      if (!pending.length) box.innerHTML = emptyBox('Everything is paid', 'No unpaid charges right now.', true);
      pending.forEach(function (p) {
        tot += p.outstanding;
        box.appendChild(card('',
          nameButton_(p.student_code, p.student_name, [niceCharge_(p.type, p.period), 'due ' + niceDate_(p.due_date)]) +
          '<div class="row-amt"><div class="amt">' + inr(p.outstanding) + '</div>' +
          (p.allocated > 0 ? '<div class="amt-sub">left of ' + inr(p.amount) + '</div>' : '') + '</div>' +
          '<div class="row-actions">' + smallBtn_('pay-student', p.student_code, 'Pay') + '</div>',
          p.student_code + ' ' + p.student_name));
      });
      el('pending-total-label').textContent = pending.length ? inr(tot) + ' pending' : '';
    }

    function loadPaymentHistory(allMonths) {
      var m = allMonths ? '' : el('history-month-input').value;
      run_('apiGetPaymentHistory', [m, ''], renderPaymentHistory,
        function (e) { toast('Could not load payments: ' + cleanErr(e), 'error'); });
    }

    var shownPayments = [];
    function renderPaymentHistory(payments) {
      shownPayments = payments;
      var box = el('history-list');
      box.innerHTML = '';
      if (!payments.length) box.innerHTML = emptyBox('No payments', 'Nothing recorded for this selection.');
      payments.forEach(function (p) {
        var v = p.is_void, id = escapeHtml(p.clean_id);
        var about = '<span class="row-title">' + escapeHtml(p.student_name) + (v ? ' <span class="chip bad">Cancelled</span>' : '') + '</span>' +
          '<span class="row-sub bits"><span>' + niceDate_(p.date) + '</span><span>' + niceMethod_(p.method) + '</span>' + (p.reference ? '<span>' + escapeHtml(p.reference) + '</span>' : '') + '</span>' +
          (p.items_paid ? '<span class="row-sub">' + escapeHtml(p.items_paid) + '</span>' : '');
        box.appendChild(card(v ? 'void' : '',
          (v ? '<div class="row-main">' + about + '</div>' : '<button class="row-main" data-act="pay-row" data-id="' + id + '" title="Move or cancel this payment">' + about + '</button>') +
          '<div class="row-amt"><div class="amt ' + (v ? 'muted struck' : '') + '">' + inr(p.amount) + '</div></div>' +
          (v ? '' : '<div class="row-actions">' +
            '<button class="btn btn-sm btn-tint wide" data-act="move-pay-row" data-id="' + id + '">Move</button>' +
            '<button class="btn btn-sm btn-tint wide text-danger" data-act="cancel-pay-row" data-id="' + id + '">Cancel</button>' +
            '<button class="btn btn-sm btn-tint phone-only" data-act="pay-row" data-id="' + id + '">Change</button></div>'),
          p.student_code + ' ' + p.student_name + ' ' + (p.reference || '')));
      });
      filterCurrentScreen();
    }

    function menuItem_(act, what, icon, label, sub, danger, attrs) {
      return '<button class="menu-item ' + (danger ? 'danger' : '') + '" data-act="' + act + '" data-what="' + what + '"' + attrs + '>' +
        '<span class="menu-ico">' + ico_(icon) + '</span><span>' + label + '<small>' + sub + '</small></span></button>';
    }

    function openPaymentMenu_(id) {
      var p = shownPayments.filter(function (x) { return x.clean_id === id; })[0];
      if (!p) return;
      el('manage-title').textContent = inr(p.amount) + ' from ' + p.student_name;
      el('manage-sub').innerHTML = niceDate_(p.date) + ', ' + niceMethod_(p.method) + (p.reference ? ', ' + escapeHtml(p.reference) : '');
      var at = ' data-id="' + escapeHtml(id) + '"';
      el('manage-items').innerHTML = menuItem_('move-pay-row', '', 'swap', 'Move to another student', 'It was entered for the wrong person', false, at) +
        menuItem_('cancel-pay-row', '', 'trash', 'Cancel this payment', 'The fees it paid become unpaid again', true, at);
      openModal('manageModal');
    }

    function renderCollections(cols) {
      var box = el('collections-list');
      box.innerHTML = '';
      if (!cols.length) box.innerHTML = emptyBox('No money received', 'Nothing was recorded in this month.', true);
      cols.forEach(function (c) {
        box.appendChild(card('',
          '<div class="row-main"><span class="row-title">' + escapeHtml(c.student_name || c.student_code) + '</span>' +
          '<span class="row-sub bits"><span>' + niceDate_(c.date) + '</span><span>' + niceMethod_(c.method) + '</span>' + (c.reference ? '<span>' + escapeHtml(c.reference) + '</span>' : '') + '</span></div>' +
          '<div class="row-amt"><div class="amt">' + inr(c.amount) + '</div>' +
          (c.unallocated_amount > 0 ? '<div class="amt-sub strong">' + inr(c.unallocated_amount) + ' extra credit</div>' : '') + '</div>',
          c.student_code + ' ' + (c.student_name || '')));
      });
    }

    function renderGrid(grid) {
      var thead = el('grid-thead'), tbody = el('grid-tbody');
      el('grid-legend').innerHTML = [['paid', 'Paid'], ['partial', 'Part'], ['unpaid', 'Due']].map(function (x) { return '<span>' + bead_(x[0]) + x[1] + '</span>'; }).join('');
      var h = '<tr><th>Student</th>';
      grid.periods.forEach(function (p) { h += '<th>' + niceMonth_(p) + '</th>'; });
      thead.innerHTML = h + '</tr>';
      tbody.innerHTML = '';
      if (!grid.rows.length) tbody.innerHTML = '<tr><td class="soft" colspan="' + (grid.periods.length + 1) + '">No students yet.</td></tr>';
      grid.rows.forEach(function (r) {
        var tr = document.createElement('tr');
        tr.className = 'grid-row';
        tr.style.display = '';
        tr.dataset.search = (r.student_code + ' ' + r.full_name).toLowerCase();
        var html = '<td><div class="strong">' + escapeHtml(r.full_name) + '</div><div class="row-sub">' + escapeHtml(r.current_level) + (r.status === 'ON_HOLD' ? ', on hold' : '') + '</div></td>';
        grid.periods.forEach(function (p) {
          var m = r.months[p] || { status: 'NONE' };
          var cls = 'none', label = '–';
          if (m.status === 'PAID') { cls = 'paid'; label = 'Paid'; }
          else if (m.status === 'PARTIAL') { cls = 'partial'; label = inr(m.outstanding) + ' left'; }
          else if (m.status === 'UNPAID') { cls = 'unpaid'; label = 'Due'; }
          html += '<td><span class="mark ' + cls + '">' + (cls === 'none' ? '' : bead_(cls)) + label + '</span></td>';
        });
        tr.innerHTML = html;
        tbody.appendChild(tr);
      });
    }

    // What the fees of the chosen month add up to. Full price - discounts = paid + still owed.
    function renderMonthFees(f, period) {
      el('month-fees').innerHTML = !f ? '' : [['Full price', f.full], ['Discounts', f.discount], ['Paid so far', f.paid], ['Still owed', f.pending]].map(function (x) {
        return '<div class="mini"><div class="l">' + x[0] + '</div><div class="v">' + inr(x[1]) + '</div></div>';
      }).join('') + '<div class="soft">Fees due in ' + niceMonth_(period, true) + ', without old balances. Monthly fees are added on the 1st of the next month. The list below is money received, for any month.</div>';
    }

    function renderLosses(losses, discounts) {
      var box = el('loss-list');
      box.innerHTML = '';
      var tot = 0;
      if (!losses.length && !discounts.length) box.innerHTML = emptyBox('No discounts yet', 'To give one, open Manage on a student who owes a fee.', true);
      var given = 0;
      discounts.forEach(function (x) {
        given += x.amount;
        box.appendChild(card('',
          '<div class="row-main"><span class="row-title">' + escapeHtml(x.student_name || x.student_code) + '</span>' +
          '<span class="row-sub">' + escapeHtml(x.label) + ', ' + escapeHtml(x.reason) + '</span>' +
          '<span class="row-sub">' + niceDate_(x.date) + ', approved by ' + escapeHtml(x.approved_by) + '</span></div>' +
          '<div class="row-amt"><div class="amt">' + inr(x.amount) + '</div></div>' +
          '<div class="row-actions"><button class="btn btn-sm btn-tint text-danger" data-act="undo-discount" data-id="' + escapeHtml(x.adjustment_id) + '">Take back</button></div>',
          x.student_code + ' ' + (x.student_name || '')));
      });
      losses.forEach(function (l) {
        tot += l.amount;
        box.appendChild(card('',
          '<div class="row-main"><span class="row-title">' + escapeHtml(l.student_name || l.student_code) + ' <span class="chip bad">Written off</span></span>' +
          '<span class="row-sub">' + escapeHtml(l.reason || 'no reason noted') + '</span>' +
          '<span class="row-sub">' + niceDate_(l.date) + ', approved by ' + escapeHtml(l.approved_by) + '</span></div>' +
          '<div class="row-amt"><div class="amt">' + inr(l.amount) + '</div></div>',
          l.student_code + ' ' + (l.student_name || '')));
      });
      el('loss-total-label').textContent = [given ? inr(given) + ' discounts' : '', tot ? inr(tot) + ' written off' : ''].filter(Boolean).join(', ');
    }

    function populateStudentDropdowns(continuing, dropped) {
      var paySel = el('pay-student-code'), moveSel = el('move-target-student');
      var keepPay = paySel.value;
      paySel.innerHTML = '<option value="">Choose a student…</option>';
      moveSel.innerHTML = '<option value="">Choose a student…</option>';
      var all = continuing.concat(dropped);
      all.sort(function (a, b) { return a.full_name.localeCompare(b.full_name); });
      all.forEach(function (s) {
        var o1 = document.createElement('option');
        o1.value = s.student_code;
        o1.textContent = s.full_name + ' (' + s.student_code + ')' + (s.outstanding > 0 ? ' — owes ' + inr(s.outstanding) : '');
        paySel.appendChild(o1);
        var o2 = document.createElement('option');
        o2.value = s.student_code;
        o2.textContent = s.full_name + ' (' + s.student_code + ')';
        moveSel.appendChild(o2);
      });
      if (keepPay) paySel.value = keepPay;
    }

    function filterCurrentScreen() {
      var inp = currentTab === 'money' ? el('searchInput2') : el('searchInput');
      var q = (inp.value || '').toLowerCase().trim();
      var tab = el('tab-' + currentTab);
      tab.querySelectorAll('[data-search]').forEach(function (r) {
        var ok = !q || r.dataset.search.indexOf(q) !== -1;
        if (ok && r.parentNode && r.parentNode.id === 'continuing-list') {
          if (contFilter === 'owes' && r.dataset.owes !== '1') ok = false;
          if (contFilter === 'hold' && r.dataset.status !== 'ON_HOLD') ok = false;
        }
        r.style.display = ok ? '' : 'none';
      });
      // Say so when a search or filter leaves a list with nothing in it.
      tab.querySelectorAll('.panel').forEach(function (panel) {
        var rows = [].slice.call(panel.querySelectorAll('[data-search]'));
        var none = rows.length > 0 && rows.every(function (r) { return r.style.display === 'none'; });
        var holder = panel.querySelector('.list, .table-container'), msg = panel.querySelector('.nomatch');
        holder.style.display = none ? 'none' : '';
        if (!msg) { msg = document.createElement('div'); msg.className = 'empty nomatch'; panel.appendChild(msg); }
        msg.style.display = none ? '' : 'none';
        msg.textContent = !none ? '' : (q ? 'No match for “' + inp.value.trim() + '”.' : (contFilter === 'hold' ? 'Nobody is on hold.' : 'Nobody owes money right now.'));
      });
    }

    function refreshData(manual) {
      var m = el('collections-month-input').value;
      var b = el('btn-refresh');
      if (b) b.classList.add('spin');
      run_('apiGetDashboardData', [m], function (d) {
        if (b) b.classList.remove('spin');
        renderAll(d);
        if (segState.money === 'history' && currentTab === 'money') loadPaymentHistory();
        if (manual) toast('Up to date.', 'success', 1800);
      }, function (e) {
        if (b) b.classList.remove('spin');
        toast('Could not refresh: ' + cleanErr(e), 'error');
      });
    }

    function loadCollectionsForMonth(m) {
      if (!m) return;
      run_('apiGetDashboardData', [m], renderAll, function (e) { toast('Could not load that month: ' + cleanErr(e), 'error'); });
    }

    // ───────── Manage menu + generic confirm modal ─────────
    function openManage(code) {
      var s = findStudent_(code);
      var name = s ? s.full_name : code;
      el('manage-title').textContent = name;
      var items = '';
      function item(what, icon, label, sub, danger) { return menuItem_('manage-do', what, icon, label, sub, danger, ' data-code="' + escapeHtml(code) + '"'); }
      if (s && s.status === 'DROPPED') {
        el('manage-sub').innerHTML = 'Left ' + niceDate_(s.drop_date) + ', owes ' + inr(s.outstanding);
        if (s.dues_state === 'OPEN' && s.outstanding > 0) {
          items += item('lost', 'strike', 'Write off the dues', 'Give up on ' + inr(s.outstanding) + ' (recorded as a loss)', true);
        } else {
          items += '<div class="empty">Nothing to do here.</div>';
        }
      } else {
        el('manage-sub').textContent = (s ? s.current_level + ', ' + (s.status === 'ON_HOLD' ? 'on hold' : 'active') : '');
        if (s && s.status === 'ON_HOLD') items += item('release', 'play', 'Release hold', 'Back to active', false);
        else items += item('hold', 'pause', 'Put on hold', 'Pause the student, tuition still charged', false);
        if (/^NEW[0-9]+$/.test(code)) items += item('setcode', 'tag', 'Set company ID', 'Now ' + escapeHtml(code) + ' (temporary)', false);
        if (s && s.outstanding > 0) items += item('discount', 'tag', 'Give a discount', 'Let them pay less for one fee', false);
        items += item('level', 'cap', 'Level up', 'Finished the book? Move to the next level', false);
        items += item('drop', 'exit', 'Drop student', 'Student has left the centre', true);
      }
      el('manage-items').innerHTML = items;
      openModal('manageModal');
    }

    function manageDo_(what, code) {
      if (what === 'hold') promptHold(code);
      else if (what === 'release') promptReleaseHold(code);
      else if (what === 'level') promptCompleteLevel(code);
      else if (what === 'setcode') promptSetCode(code);
      else if (what === 'discount') promptDiscount(code);
      else if (what === 'drop') promptDrop(code);
      else if (what === 'lost') {
        var s = findStudent_(code);
        promptMarkLost(code, s ? s.outstanding : 0);
      }
    }

    function closeActionModal() { closeModal('actionModal'); }

    // All confirm pop-ups share one Confirm button. Always hand it out fresh and enabled,
    // otherwise a button disabled after one success stays dead for the next pop-up.
    function armActionButton_() {
      var b = el('btn-action-confirm');
      b.disabled = false;
      b.onclick = null;
      el('btn-action-cancel').disabled = false;
      return b;
    }
    function setActionBusy(on) {
      var b = el('btn-action-confirm');
      b.disabled = on;
      if (on) { b.dataset.label = b.textContent; b.textContent = 'Working…'; }
      else if (b.dataset.label) { b.textContent = b.dataset.label; b.dataset.label = ''; }
      el('btn-action-cancel').disabled = on;
    }
    function actionFail(err) { setActionBusy(false); showErr('action-modal-error', cleanErr(err)); }
    function actionDone(msg, after) {
      setActionBusy(false);
      closeActionModal();
      toast(msg, 'success');
      if (after) after(); else refreshData();
    }
    // o: {title, review(html), inputs(html), confirmLabel, danger, validate(), submit()}
    function openAction(o) {
      el('action-modal-title').textContent = o.title;
      var rv = el('action-modal-review');
      rv.innerHTML = o.review || '';
      rv.style.display = o.review ? 'block' : 'none';
      el('action-modal-inputs').innerHTML = o.inputs || '';
      hideErr('action-modal-error');
      var b = armActionButton_();
      b.textContent = o.confirmLabel || 'Confirm';
      b.className = 'btn ' + (o.danger ? 'btn-danger' : 'btn-primary');
      b.onclick = function () {
        hideErr('action-modal-error');
        clearFields(el('actionModal'));
        if (o.validate && !o.validate()) return;
        setActionBusy(true);
        o.submit();
      };
      openModal('actionModal');
      return b;
    }

    function promptHold(sc) {
      var name = nameOf(sc);
      openAction({
        title: 'Put ' + name + ' on hold?',
        review: '<strong>' + escapeHtml(name) + '</strong> stays on your list, marked “On hold”. Monthly tuition keeps being charged.',
        confirmLabel: 'Put on hold',
        submit: function () { run_('apiSetHold', [sc], function () { actionDone(name + ' is now on hold.'); }, actionFail); }
      });
    }

    function promptReleaseHold(sc) {
      var name = nameOf(sc);
      openAction({
        title: 'Release ' + name + '?',
        review: '<strong>' + escapeHtml(name) + '</strong> goes back to active.',
        confirmLabel: 'Release hold',
        submit: function () { run_('apiReleaseHold', [sc], function () { actionDone(name + ' is active again.'); }, actionFail); }
      });
    }

    function promptCompleteLevel(sc) {
      var name = nameOf(sc), from = '';
      var b = openAction({
        title: 'Level up ' + name,
        review: 'Checking the next level…',
        confirmLabel: 'Level up',
        submit: function () {
          run_('apiCompleteLevel', [sc, '', from], function (res) {
            actionDone(name + ' moved to ' + res.new_level + '. ' + inr(res.book_amount) + ' book is due today.');
          }, actionFail);
        }
      });
      b.disabled = true;
      var mine = b.onclick;   // a late reply must not fill a dialog opened after this one
      run_('apiPreviewCompleteLevel', [sc], function (p) {
        if (b.onclick !== mine) return;
        from = p.from_level;
        el('action-modal-review').innerHTML =
          '<div><strong>' + escapeHtml(p.full_name) + '</strong> has finished the ' + escapeHtml(p.from_level) + ' book.</div>' +
          '<div class="big-change">' + escapeHtml(p.from_level) + ico_('right') + escapeHtml(p.to_level) + '</div>' +
          '<div>' + inr(p.book_amount) + ' book charge is added, due today.</div>';
        b.textContent = 'Move to ' + p.to_level;
        b.disabled = false;
      }, function (e) {
        if (b.onclick !== mine) return;
        el('action-modal-review').textContent = name + ' cannot be moved up right now.';
        showErr('action-modal-error', cleanErr(e));
      });
    }

    function promptSetCode(sc, suggested) {
      var name = nameOf(sc);
      openAction({
        title: 'Company ID for ' + name,
        review: '<strong>' + escapeHtml(name) + '</strong> currently has the temporary ID <strong>' + escapeHtml(sc) + '</strong>. Enter the real company ID. All fees and payments move over to it.',
        inputs: '<div class="form-group"><label for="new-code-input">Company ID *</label><input type="text" id="new-code-input" placeholder="e.g. STU15" value="' + escapeHtml(suggested || '') + '"></div>',
        confirmLabel: 'Save ID',
        validate: function () { if (!el('new-code-input').value.trim()) return fieldErr('new-code-input', 'Type the company ID.'); return true; },
        submit: function () {
          var nc = el('new-code-input').value.trim();
          run_('apiSetStudentCode', [sc, nc], function () { actionDone(name + ' now has company ID ' + nc + '.'); }, actionFail);
        }
      });
    }

    function promptDrop(sc) {
      var name = nameOf(sc);
      openAction({
        title: 'Mark ' + name + ' as dropped?',
        review: 'Unpaid charges after the drop month are cancelled. Older unpaid fees stay owed and appear under “Left”. If a later month is already paid, the drop is blocked.',
        inputs: '<div class="form-group"><label for="drop-date-input">Date they left *</label><input type="date" id="drop-date-input" value="' + localToday() + '"></div>',
        confirmLabel: 'Mark as dropped',
        danger: true,
        validate: function () { if (!el('drop-date-input').value) return fieldErr('drop-date-input', 'Pick the date the student left.'); return true; },
        submit: function () {
          run_('apiMarkDropped', [sc, el('drop-date-input').value, 'Dropped'], function (res) {
            actionDone(name + ' marked as dropped. ' + (res.outstanding > 0 ? 'Still owes ' + inr(res.outstanding) + '.' : 'Nothing owed.'));
          }, actionFail);
        }
      });
    }

    function promptDiscount(sc, pre) {   // pre: what the assistant already understood {charge_id, amount, reason}
      var name = nameOf(sc), fees = [];
      function fee() { return fees[Number(el('disc-fee').value)]; }
      var b = openAction({
        title: 'Discount for ' + name,
        review: 'Loading unpaid fees…',
        confirmLabel: 'Give discount',
        validate: function () {
          if (el('disc-fee').value === '') return fieldErr('disc-fee', 'Choose which fee the discount is for.');
          var a = Number(el('disc-amount').value), owed = fee().outstanding;
          if (!(a > 0) || a !== Math.floor(a)) return fieldErr('disc-amount', 'Enter the discount in whole rupees.');
          if (a > owed) return fieldErr('disc-amount', 'Only ' + inr(owed) + ' is unpaid on this fee.');
          if (!el('disc-reason').value.trim()) return fieldErr('disc-reason', 'Please write a short reason.');
          return true;
        },
        submit: function () {
          run_('apiGiveDiscount', [sc, fee().charge_id, Number(el('disc-amount').value), el('disc-reason').value.trim(), fee().outstanding], function (r) {
            actionDone(inr(r.amount) + ' discount given to ' + name + '. Now owes ' + inr(r.owes) + '.');
          }, actionFail);
        }
      });
      b.disabled = true;
      var mine = b.onclick;   // a late reply must not fill a dialog opened after this one
      run_('apiGetPendingItemsForStudent', [sc], function (list) {
        if (b.onclick !== mine) return;
        fees = list;
        if (!list.length) { el('action-modal-review').textContent = name + ' owes nothing, so there is nothing to discount.'; return; }
        el('action-modal-review').innerHTML = 'The fee stays on record and the discount is taken off it. It is not counted as money received.';
        el('action-modal-inputs').innerHTML =
          '<div class="form-group"><label for="disc-fee">Which fee? *</label><select id="disc-fee">' + list.map(function (f, i) { return '<option value="' + i + '">' + escapeHtml(f.label) + ' (' + inr(f.outstanding) + ' unpaid)</option>'; }).join('') + '</select></div>' +
          '<div class="form-group"><label for="disc-amount">Discount in rupees *</label><input type="number" inputmode="numeric" min="1" step="1" id="disc-amount" placeholder="e.g. 500"></div>' +
          '<div class="form-group"><label for="disc-reason">Why? *</label><input type="text" id="disc-reason" maxlength="100" placeholder="e.g. with us for years"></div>';
        if (pre) {
          if (pre.charge_id) list.forEach(function (f, i) { if (f.charge_id === pre.charge_id) el('disc-fee').value = String(i); });
          else if (pre.amount && list.length > 1) { el('disc-fee').insertAdjacentHTML('afterbegin', '<option value="">Choose the fee</option>'); el('disc-fee').value = ''; }
          if (pre.amount) el('disc-amount').value = pre.amount;
          if (pre.reason) el('disc-reason').value = pre.reason;
        }
        b.disabled = false;
      }, function (e) {
        if (b.onclick !== mine) return;
        el('action-modal-review').textContent = 'Could not load the fees.';
        showErr('action-modal-error', cleanErr(e));
      });
    }

    function promptUndoDiscount(id) {
      var x = (currentData.discounts || []).filter(function (d) { return d.adjustment_id === id; })[0];
      if (!x) return;
      openAction({
        title: 'Take back this discount?',
        review: '<strong>' + escapeHtml(x.student_name) + '</strong> will owe <strong>' + inr(x.amount) + '</strong> again for ' + escapeHtml(x.label) + '.',
        confirmLabel: 'Take back',
        danger: true,
        submit: function () { run_('apiCancelDiscount', [id], function () { actionDone('Discount taken back.'); }, actionFail); }
      });
    }

    function promptMarkLost(sc, outstanding) {
      var name = nameOf(sc);
      openAction({
        title: 'Write off ' + name + '’s dues?',
        review: 'This gives up on <strong>' + inr(outstanding) + '</strong> that ' + escapeHtml(name) + ' still owes. It is recorded as a loss and can be audited later.',
        inputs: '<div class="form-group"><label for="lost-reason-input">Why? (required) *</label><input type="text" id="lost-reason-input" placeholder="e.g. moved out of city, not reachable"></div>',
        confirmLabel: 'Write off',
        danger: true,
        validate: function () { if (!el('lost-reason-input').value.trim()) return fieldErr('lost-reason-input', 'Please write a short reason.'); return true; },
        submit: function () {
          run_('apiMarkLost', [sc, outstanding, el('lost-reason-input').value.trim()], function () {
            actionDone(inr(outstanding) + ' written off for ' + name + '.');
          }, actionFail);
        }
      });
    }

    // ───────── Record a payment ─────────
    // chargeId (optional): opens on "One item" with that fee already picked.
    var payWantCharge = null;
    function openPaymentModal(sc, chargeId) {
      payWantCharge = chargeId || null;
      el('pay-step-input').style.display = 'block';
      el('pay-step-review').style.display = 'none';
      hideErr('err-pay-input'); hideErr('err-pay-review');
      clearFields(el('paymentModal'));
      activeToken = null;
      el('pay-amount').value = '';
      el('pay-ref').value = '';
      el('pay-date').value = localToday();
      el('pay-student-code').value = sc || '';
      if (sc) onStudentSelectedForPayment(sc);
      else { payPendingItems = []; el('pay-items-container').style.display = 'none'; }
      setPayMode(chargeId ? 'SPECIFIC_ITEM' : 'OLDEST_FIRST');
      openModal('paymentModal');
    }
    function closePaymentModal() { closeModal('paymentModal'); activeToken = null; }

    function onStudentSelectedForPayment(sc) {
      if (!sc) { el('pay-items-container').style.display = 'none'; payPendingItems = []; return; }
      run_('apiGetPendingItemsForStudent', [sc], function (items) {
        payPendingItems = items || [];
        renderPendingItemsTable();
      }, function (e) { showErr('err-pay-input', 'Could not load what ' + nameOf(sc) + ' owes: ' + cleanErr(e)); });
    }

    function setPayMode(mode) {
      currentPayMode = mode;
      el('pill-oldest').classList.toggle('active', mode === 'OLDEST_FIRST');
      el('pill-specific').classList.toggle('active', mode === 'SPECIFIC_ITEM');
      el('pill-custom').classList.toggle('active', mode === 'CUSTOM_SPLIT');
      paintSlides_();
      renderPendingItemsTable();
    }

    function renderPendingItemsTable() {
      if (!payPendingItems || payPendingItems.length === 0) { el('pay-items-container').style.display = 'none'; return; }
      el('pay-items-container').style.display = 'block';
      el('th-select').style.display = (currentPayMode === 'SPECIFIC_ITEM') ? '' : 'none';
      el('th-apply').style.display = (currentPayMode === 'CUSTOM_SPLIT') ? '' : 'none';
      el('custom-split-summary').style.display = (currentPayMode === 'CUSTOM_SPLIT') ? 'block' : 'none';
      var tbody = el('pay-items-tbody');
      tbody.innerHTML = '';
      payPendingItems.forEach(function (c, idx) {
        var tr = document.createElement('tr');
        var cid = escapeHtml(c.charge_id), forId = '';
        var sel = '', apply = '';
        if (currentPayMode === 'SPECIFIC_ITEM') {
          forId = 'item_' + cid;
          sel = '<td><input type="radio" name="specific_charge" id="' + forId + '" value="' + cid + '" ' + ((payWantCharge ? c.charge_id === payWantCharge : idx === 0) ? 'checked' : '') + '></td>';
        } else if (currentPayMode === 'CUSTOM_SPLIT') {
          forId = 'split_' + cid;
          apply = '<td class="num"><input type="number" inputmode="numeric" class="split-input" id="' + forId + '" data-charge="' + cid + '" max="' + c.outstanding + '" min="0" placeholder="0" oninput="updateCustomSplitRemaining()"></td>';
        }
        var about = '<span class="strong">' + escapeHtml(c.label) + '</span><span class="row-sub">due ' + niceDate_(c.due_date) + '</span>';
        tr.innerHTML = sel + '<td>' + (forId ? '<label for="' + forId + '">' + about + '</label>' : about) + '</td>' +
          '<td class="num soft">' + inr(c.amount) + '</td><td class="num strong">' + inr(c.outstanding) + '</td>' + apply;
        tbody.appendChild(tr);
      });
      updateCustomSplitRemaining();
    }

    function updateCustomSplitRemaining() {
      if (currentPayMode !== 'CUSTOM_SPLIT') return;
      var pmt = Number(el('pay-amount').value) || 0;
      var total = 0;
      document.querySelectorAll('.split-input').forEach(function (inp) { total += Number(inp.value) || 0; });
      el('custom-split-total').textContent = inr(total);
      el('custom-split-target').textContent = inr(pmt);
      var lo = el('custom-split-leftover');
      if (total > pmt) {
        lo.className = 'warn-text';
        lo.textContent = 'The split (' + inr(total) + ') is more than the payment (' + inr(pmt) + ').';
      } else {
        lo.className = 'soft';
        lo.textContent = total < pmt ? inr(pmt - total) + ' will be kept as extra credit.' : '';
      }
    }

    function reviewPaymentProposal() {
      hideErr('err-pay-input');
      clearFields(el('pay-step-input'));
      var sc = el('pay-student-code').value;
      var amt = Number(el('pay-amount').value);
      var dt = el('pay-date').value;
      if (!sc) return fieldErr('pay-student-code', 'Choose who paid.');
      if (!amt || amt <= 0) return fieldErr('pay-amount', 'Enter the amount received.');
      if (!dt) return fieldErr('pay-date', 'Pick the payment date.');
      var params = { student_code: sc, amount: amt, date: dt, method: el('pay-method').value, reference: el('pay-ref').value, mode: currentPayMode };

      if (currentPayMode === 'SPECIFIC_ITEM') {
        var rad = document.querySelector('input[name="specific_charge"]:checked');
        if (!rad) { showErr('err-pay-input', 'Pick which item this pays.'); return; }
        params.specific_charge_id = rad.value;
      } else if (currentPayMode === 'CUSTOM_SPLIT') {
        var map = {}, total = 0;
        document.querySelectorAll('.split-input').forEach(function (inp) {
          var v = Number(inp.value) || 0;
          if (v > 0) { map[inp.dataset.charge] = v; total += v; }
        });
        if (total > amt) { showErr('err-pay-input', 'The split (' + inr(total) + ') is more than the payment (' + inr(amt) + ').'); return; }
        params.custom_split = map;
      }
      var btn = document.querySelector('[data-act="review-pay"]');
      btn.disabled = true;
      run_('apiProposePayment', [params], function (prop) { btn.disabled = false; showPaymentReview(prop); },
        function (e) { btn.disabled = false; showErr('err-pay-input', cleanErr(e)); });
    }

    function showPaymentReview(prop) {
      activeToken = prop.token;
      activePayName = prop.student_name;
      var html = '<div class="big-change">' + inr(prop.payment.amount) + '</div><div><strong>' + escapeHtml(prop.student_name) + '</strong> pays by ' + niceMethod_(prop.payment.method) + '</div>';
      html += '<table><thead><tr><th>Item</th><th class="num">Owed</th><th class="num">Paid now</th><th class="num">Left</th></tr></thead><tbody>';
      prop.pending_items_table.forEach(function (item) {
        html += '<tr><td>' + escapeHtml(item.label) + '</td><td class="num">' + inr(item.outstanding) + '</td>' +
          '<td class="num ' + (item.applied > 0 ? 'strong' : 'soft') + '">' + inr(item.applied) + '</td><td class="num">' + inr(item.remaining_after) + '</td></tr>';
      });
      html += '</tbody></table>';
      if (prop.unallocated > 0) html += note_(inr(prop.unallocated) + ' is more than what is owed. It is kept as extra credit and pays the next monthly fee when that fee is added.');
      (prop.warnings || []).forEach(function (w) { html += note_(escapeHtml(w)); });
      el('pay-proposal-details').innerHTML = html;
      hideErr('err-pay-review');
      el('pay-step-input').style.display = 'none';
      el('pay-step-review').style.display = 'block';
    }

    function backToPayInput() {
      el('pay-step-input').style.display = 'block';
      el('pay-step-review').style.display = 'none';
    }

    function confirmPaymentCommit() {
      if (!activeToken) { showErr('err-pay-review', 'This review has expired. Go back and review again.'); return; }
      var btn = el('btn-confirm-commit');
      hideErr('err-pay-review');
      btn.disabled = true;
      btn.textContent = 'Saving…';
      var amt = Number(el('pay-amount').value) || 0;
      var who = activePayName;
      run_('apiCommitPayment', [activeToken], function (res) {
        btn.disabled = false; btn.textContent = 'Confirm & record';
        closePaymentModal();
        toast(inr(amt) + ' recorded for ' + who + '.', 'success');
        refreshData();
      }, function (e) {
        btn.disabled = false; btn.textContent = 'Confirm & record';
        showErr('err-pay-review', cleanErr(e));
      });
    }

    // ───────── Cancel a payment ─────────
    function openCancelPaymentModal(paymentId) {
      currentCancelPaymentId = paymentId;
      el('cancel-payment-reason').value = '';
      clearFields(el('cancelPaymentModal'));
      hideErr('err-cancel');
      el('cancel-preview-content').textContent = 'Loading…';
      var b = el('btn-confirm-cancel-pmt'); b.disabled = true;
      openModal('cancelPaymentModal');
      run_('apiPreviewCancelPayment', [paymentId], function (p) { showCancelPreview(p); b.disabled = false; },
        function (e) { el('cancel-preview-content').textContent = 'Could not load this payment.'; showErr('err-cancel', cleanErr(e)); });
    }

    function showCancelPreview(p) {
      var html = '<div><strong>' + escapeHtml(p.student_name) + '</strong> paid ' + inr(p.amount) + ' on ' + niceDate_(p.date) + ' by ' + niceMethod_(p.method) + '</div>' +
        '<div class="strong">These become unpaid again:</div><ul>';
      p.charges_restored.forEach(function (c) { html += '<li>' + escapeHtml(c.label) + ': ' + inr(c.amount_freed) + '</li>'; });
      html += '</ul>';
      if (p.unallocated_freed > 0) html += '<div>Extra credit removed: ' + inr(p.unallocated_freed) + '</div>';
      html += '<div>Owes</div><div class="big-change" style="margin-top:0;">' + inr(p.current_outstanding) + ico_('right') + inr(p.new_outstanding) + '</div>';
      el('cancel-preview-content').innerHTML = html;
    }

    function closeCancelPaymentModal() { closeModal('cancelPaymentModal'); currentCancelPaymentId = null; }

    function confirmCancelPayment() {
      hideErr('err-cancel'); clearFields(el('cancelPaymentModal'));
      var reason = el('cancel-payment-reason').value.trim();
      if (!reason) return fieldErr('cancel-payment-reason', 'Please say why you are cancelling.');
      var btn = el('btn-confirm-cancel-pmt');
      btn.disabled = true; btn.textContent = 'Cancelling…';
      run_('apiCancelPayment', [currentCancelPaymentId, reason], function () {
        btn.disabled = false; btn.textContent = 'Cancel payment';
        closeCancelPaymentModal();
        toast('Payment cancelled. The fees it paid are unpaid again.', 'success');
        refreshData();
        if (segState.money === 'history') loadPaymentHistory();
      }, function (e) {
        btn.disabled = false; btn.textContent = 'Cancel payment';
        showErr('err-cancel', cleanErr(e));
      });
    }

    // ───────── Move a payment ─────────
    function openMovePaymentModal(paymentId) {
      currentMovePaymentId = paymentId;
      el('move-payment-reason').value = '';
      el('move-target-student').value = '';
      clearFields(el('movePaymentModal'));
      hideErr('err-move');
      el('move-source-details').textContent = 'Loading…';
      el('move-target-preview').style.display = 'none';
      openModal('movePaymentModal');
      run_('apiPreviewCancelPayment', [paymentId], function (p) {
        el('move-source-details').innerHTML = '<div><strong>' + escapeHtml(p.student_name) + '</strong> paid ' + inr(p.amount) + ' on ' + niceDate_(p.date) + ' by ' + niceMethod_(p.method) + '</div>';
      }, function (e) { el('move-source-details').textContent = 'Could not load this payment.'; showErr('err-move', cleanErr(e)); });
    }

    function previewMoveTarget(targetSc) {
      hideErr('err-move');
      if (!targetSc || !currentMovePaymentId) { el('move-target-preview').style.display = 'none'; return; }
      run_('apiPreviewMovePayment', [currentMovePaymentId, targetSc], function (p) {
        var html = '<div class="strong">It will pay for ' + escapeHtml(p.target_student.full_name) + ':</div><ul>';
        p.target_proposal.allocations.forEach(function (a) { html += '<li>' + niceCharge_(a.type, a.period) + ': ' + inr(a.this_payment) + '</li>'; });
        html += '</ul>';
        if (p.target_proposal.unallocated > 0) html += '<div class="strong">Kept as extra credit: ' + inr(p.target_proposal.unallocated) + '</div>';
        el('move-target-preview').innerHTML = html;
        el('move-target-preview').style.display = 'block';
      }, function (e) { el('move-target-preview').style.display = 'none'; showErr('err-move', cleanErr(e)); });
    }

    function closeMovePaymentModal() { closeModal('movePaymentModal'); currentMovePaymentId = null; }

    function confirmMovePayment() {
      hideErr('err-move'); clearFields(el('movePaymentModal'));
      var target = el('move-target-student').value;
      var reason = el('move-payment-reason').value.trim();
      if (!target) return fieldErr('move-target-student', 'Choose who should get this payment.');
      if (!reason) return fieldErr('move-payment-reason', 'Please say why you are moving it.');
      var btn = el('btn-confirm-move-pmt');
      btn.disabled = true; btn.textContent = 'Moving…';
      run_('apiMovePayment', [currentMovePaymentId, target, reason], function () {
        btn.disabled = false; btn.textContent = 'Move payment';
        closeMovePaymentModal();
        toast('Payment moved to ' + nameOf(target) + '.', 'success');
        refreshData();
        if (segState.money === 'history') loadPaymentHistory();
      }, function (e) {
        btn.disabled = false; btn.textContent = 'Move payment';
        showErr('err-move', cleanErr(e));
      });
    }

    // ───────── Ledger ─────────
    function openStudentLedger(code) {
      el('ledger-title').textContent = nameOf(code);
      ['ledger-manage', 'ledger-pay'].forEach(function (b) { el(b).dataset.code = code; });
      // Someone written off is on neither list any more, so there is nothing to manage or collect here.
      el('ledger-manage').parentNode.style.display = findStudent_(code) ? '' : 'none';
      hideErr('ledger-body-msg');
      ['balance', 'charged', 'paid', 'lost'].forEach(function (k) { el('ledger-stat-' + k).textContent = '–'; });
      el('ledger-tbody').innerHTML = '<tr><td colspan="5" class="soft">Loading…</td></tr>';
      openModal('ledgerModal');
      run_('apiGetStudentLedger', [code], function (ledger) {
        if (el('ledger-pay').dataset.code !== code) return;
        el('ledger-title').textContent = ledger.full_name;
        el('ledger-stat-charged').textContent = inr(ledger.total_charged);
        el('ledger-stat-paid').textContent = inr(ledger.total_paid);
        el('ledger-stat-lost').textContent = inr(ledger.total_lost + ledger.total_cancelled);
        el('ledger-stat-balance').textContent = inr(ledger.current_balance);
        var tbody = el('ledger-tbody');
        tbody.innerHTML = '';
        if (!ledger.entries.length) tbody.innerHTML = '<tr><td colspan="5" class="soft">No entries yet.</td></tr>';
        ledger.entries.forEach(function (e) {
          var tr = document.createElement('tr');
          tr.innerHTML = '<td class="l-date">' + niceDate_(e.date) + '</td>' +
            '<td class="l-what">' + escapeHtml(e.description) + '</td>' +
            '<td class="num l-amt ' + (e.debit > 0 ? 'l-debit' : 'l-none') + '">' + (e.debit > 0 ? inr(e.debit) : '–') + '</td>' +
            '<td class="num l-amt ' + (e.credit > 0 ? 'strong l-credit' : 'l-none') + '">' + (e.credit > 0 ? inr(e.credit) : '–') + '</td>' +
            '<td class="num strong l-bal">' + inr(e.running_balance) + '</td>';
          tbody.appendChild(tr);
        });
      }, function (e) {
        if (el('ledger-pay').dataset.code !== code) return;
        el('ledger-tbody').innerHTML = '';
        showErr('ledger-body-msg', 'Could not load the ledger: ' + cleanErr(e));
      });
    }
    function closeLedgerModal() { closeModal('ledgerModal'); }

    // ───────── Add student ─────────
    function openAddStudentModal() {
      ['code', 'name', 'batch', 'instructor', 'dob'].forEach(function (k) { el('add-student-' + k).value = ''; });
      el('add-student-adm-date').value = localToday();
      clearFields(el('addStudentModal'));
      hideErr('err-add-input'); hideErr('err-add-review');
      el('add-student-step-input').style.display = 'block';
      el('add-student-step-review').style.display = 'none';
      openModal('addStudentModal');
    }
    function closeAddStudentModal() { closeModal('addStudentModal'); }

    function addStudentParams_() {
      return {
        student_code: el('add-student-code').value.trim(),
        full_name: el('add-student-name').value.trim(),
        start_level: el('add-student-level').value,
        admission_date: el('add-student-adm-date').value,
        batch: el('add-student-batch').value.trim(),
        instructor: el('add-student-instructor').value.trim(),
        dob: el('add-student-dob').value
      };
    }

    function reviewAddStudent() {
      hideErr('err-add-input'); clearFields(el('add-student-step-input'));
      var p = addStudentParams_();
      if (!p.full_name) return fieldErr('add-student-name', 'Enter the student’s full name.');
      if (!p.admission_date) return fieldErr('add-student-adm-date', 'Pick the admission date.');
      var btn = document.querySelector('[data-act="review-add"]');
      btn.disabled = true;
      run_('apiPreviewAddStudent', [p], function (preview) {
        btn.disabled = false;
        var html = '<div><strong>' + escapeHtml(preview.full_name) + '</strong>' + (preview.code_auto ? ' · ID assigned automatically' : ' (' + escapeHtml(preview.student_code) + ')') + '</div>' +
          '<div>Starts at ' + escapeHtml(preview.start_level) + ' on ' + niceDate_(preview.admission_date) + '</div>' +
          '<div class="strong">' + escapeHtml(preview.review_text) + '</div>';
        (preview.warnings || []).forEach(function (w) { html += note_(escapeHtml(w)); });
        el('add-student-review-box').innerHTML = html;
        hideErr('err-add-review');
        el('add-student-step-input').style.display = 'none';
        el('add-student-step-review').style.display = 'block';
      }, function (e) { btn.disabled = false; showErr('err-add-input', cleanErr(e)); });
    }

    function backToAddStudentInput() {
      el('add-student-step-input').style.display = 'block';
      el('add-student-step-review').style.display = 'none';
    }

    function confirmAddStudent() {
      var p = addStudentParams_();
      var btn = el('btn-confirm-add-student');
      hideErr('err-add-review');
      btn.disabled = true; btn.textContent = 'Adding…';
      run_('apiAddStudent', [p], function (res) {
        btn.disabled = false; btn.textContent = 'Confirm & add';
        closeAddStudentModal();
        toast(p.full_name + ' added at ' + p.start_level + '. Kit and book charges are created.' + (!p.student_code && res && res.student_code ? ' Temporary ID ' + res.student_code + ': set the company ID later from Manage.' : ''), 'success', 7000);
        refreshData();
      }, function (e) {
        btn.disabled = false; btn.textContent = 'Confirm & add';
        showErr('err-add-review', cleanErr(e));
      });
    }

    // ───────── Events: annual (all students) and parent demo rounds ─────────
    var detailCache = {};
    var demoFilter = 'all';
    var START_LEVEL_LIST = ['Jr1', 'Jr2', 'Jr3', 'Jr4', 'Level 1', 'Level 2', 'Level 3', 'Level 4', 'Level 5', 'Level 6', 'Level 7', 'Level 8', 'Level 9', 'Level 10', 'Level 11'];
    var PROSPECT_LABEL = { REGISTERED: 'Details only', INTERESTED: 'Interested', FOLLOW_UP: 'Follow up', JOINED: 'Joined', NOT_INTERESTED: 'Not joining' };

    function todayMinus_(days) {
      var d = new Date(); d.setDate(d.getDate() - days);
      return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
    }
    function isDemo_(e) { return !!e && e.type === 'DEMO'; }
    function isComp_(e) { return !!e && e.type === 'COMPETITION'; }
    function eventById_(id) {
      for (var i = 0; i < eventList.length; i++) if (eventList[i].event_id === id) return eventList[i];
      return null;
    }
    function eventIsLive_(e) {
      // live = within the last 14 days or in the future; a demo round also stays live while parents are undecided
      if (isDemo_(e) && Number(e.open_count || 0) > 0) return true;
      return String(e.date) >= todayMinus_(14);
    }

    function loadEventsTab(quiet) {
      run_('apiGetEventList', [], function (list) {
        eventList = list || [];
        renderEvents();
      }, function (e) { if (!quiet) toast('Could not load events: ' + cleanErr(e), 'error'); });
    }

    function renderEvents() {
      var root = el('events-root');
      var live = eventList.filter(eventIsLive_).sort(function (a, b) { return String(a.date) < String(b.date) ? -1 : 1; });
      var past = eventList.filter(function (e) { return !eventIsLive_(e); }).sort(function (a, b) { return String(a.date) < String(b.date) ? 1 : -1; });
      if (selectedEventId && !eventById_(selectedEventId)) selectedEventId = null;
      if (!selectedEventId && live.length) selectedEventId = live[0].event_id;

      var html = '<div class="evt-top"><h2 class="page-title">Events</h2><button class="btn btn-primary" data-act="new-event">' + ico_('plus') + 'New event</button></div>';
      if (!eventList.length) {
        html += '<div class="empty"><div class="big">No events yet</div>' +
          '<div>Two kinds: the yearly competition for all students, or a parent demo round where you collect parents and front fees.</div>' +
          '<button class="btn btn-primary" data-act="new-event">Create an event</button></div>';
        root.innerHTML = html;
        return;
      }
      if (live.length > 1) {
        html += '<div class="seg pick" data-slide="events" role="group" aria-label="Current events">';
        live.forEach(function (e) { html += '<button class="' + (e.event_id === selectedEventId ? 'on' : '') + '" data-act="pick-event" data-id="' + escapeHtml(e.event_id) + '">' + ico_(isDemo_(e) ? 'people' : 'trophy') + '<span>' + escapeHtml(e.name) + '</span></button>'; });
        html += '</div>';
      } else if (!live.length) {
        html += '<div class="empty" style="margin-bottom:14px;"><div class="big">Nothing in progress</div><div>Start a new event, or open an old one below.</div></div>';
      }
      html += '<div id="event-detail-box">' + eventDetailHtml_(selectedEventId) + '</div>';

      if (past.length) {
        html += '<div class="panel-head past"><h2>Earlier events</h2></div><div class="list">';
        past.forEach(function (e) {
          html += '<div class="row-card"><div class="row-main"><div class="row-title">' + escapeHtml(e.name) + '</div><div class="row-sub">' + niceDate_(e.date) + (isDemo_(e) ? ' · parent demo round' : (isComp_(e) ? ' · competition' : ' · ' + inr(e.amount) + ' per student')) + '</div></div>' +
            '<div class="row-actions"><button class="btn btn-sm btn-tint" data-act="pick-event" data-id="' + escapeHtml(e.event_id) + '">View</button></div></div>';
        });
        html += '</div>';
      }
      root.innerHTML = html;
      filterEventRows_();
      paintSlides_();
      if (selectedEventId) loadSelectedEventDetails();
    }

    function selectEvent_(id) { selectedEventId = id; demoFilter = 'all'; evFilter = 'all'; enrolMode = false; enrolSel = {}; evSearch = ''; renderEvents(); }

    // The event name always comes from the list, so the header never disappears while details load.
    function eventDetailHtml_(id) {
      var le = eventById_(id);
      if (!id || !le) return '';
      var d = detailCache[id];
      if (!d) {
        return '<div class="event-hero"><h2>' + escapeHtml(le.name) + '</h2><div class="when">' + niceDate_(le.date) + ' · loading…</div></div>';
      }
      if (isComp_(le)) return compDetailHtml_(d, le);
      return isDemo_(le) ? demoDetailHtml_(d, le) : annualDetailHtml_(d, le);
    }

    function loadSelectedEventDetails() {
      if (!selectedEventId) return;
      var id = selectedEventId;
      var e = eventById_(id);
      var fn = isDemo_(e) ? 'apiGetDemoEventDetails' : (isComp_(e) ? 'apiGetCompetitionDetails' : 'apiGetEventDetails');
      run_(fn, [id], function (d) {
        detailCache[id] = d;
        if (id === selectedEventId && el('event-detail-box')) { el('event-detail-box').innerHTML = eventDetailHtml_(id); filterEventRows_(); paintSlides_(); }
      }, function (e) {
        var b = el('event-detail-box');
        if (b && id === selectedEventId && !detailCache[id]) b.innerHTML += '<div class="form-error show">Could not load this event: ' + escapeHtml(cleanErr(e)) + '</div>';
      });
    }
    function reloadEvents_() { detailCache = {}; enrolSel = {}; loadEventsTab(true); }

    var enrolMode = false, enrolSel = {}, evFilter = 'all', evSearch = '';

    function rerenderEvent_(focusCode) {
      var b = el('event-detail-box');
      if (!b) return;
      b.innerHTML = eventDetailHtml_(selectedEventId);
      filterEventRows_();
      paintSlides_();
      if (focusCode) b.querySelectorAll('[data-act="enrol-toggle"]').forEach(function (r) { if (r.dataset.code === focusCode) r.focus({ preventScroll: true }); });
    }
    function filterEventRows_() {
      var q = (evSearch || '').toLowerCase().trim();
      var b = el('event-detail-box');
      if (!b) return;
      var rows = b.querySelectorAll('[data-es]'), seen = 0;
      rows.forEach(function (r) { var ok = !q || r.dataset.es.indexOf(q) !== -1; if (ok) seen++; r.style.display = ok ? '' : 'none'; });
      var none = el('evt-nomatch');
      if (none) none.style.display = rows.length && !seen ? '' : 'none';
    }

    // Annual event: every active student is listed. Enrolled = charged (default). Not enrolled = fee cancelled.
    function figure_(label, value) { return '<div class="mini"><div class="l">' + label + '</div><div class="v">' + value + '</div></div>'; }
    function annualDetailHtml_(details, le) {
      eventDetails = details;
      var ev = details.event, tot = details.totals;
      var live = eventIsLive_(le || ev);
      var sts = details.students.slice().sort(function (a, b) { return String(a.full_name).toLowerCase() < String(b.full_name).toLowerCase() ? -1 : 1; });
      var isNot = function (s) { return s.attendance_status === 'ABSENT'; };
      var nNot = sts.filter(isNot).length;
      var nEnr = sts.length - nNot;
      var nUnpaid = sts.filter(function (s) { return !isNot(s) && s.outstanding > 0; }).length;
      var nPaid = sts.filter(function (s) { return !isNot(s) && s.outstanding <= 0 && s.allocated > 0; }).length;
      var selN = Object.keys(enrolSel).filter(function (c) { return enrolSel[c]; }).length;

      var html = '<div class="event-hero"><h2>' + escapeHtml(ev.name) + '</h2>' +
        '<div class="when">Annual event on ' + niceDate_(ev.date) + (live ? '' : ', finished') + '. ' + inr(ev.amount) + ' per student, ' + inr(tot.expected) + ' expected.</div>' +
        '<div class="mini-stats">' + figure_('Enrolled', nEnr) + figure_('Not enrolled', nNot) + figure_('Collected', inr(tot.collected)) + figure_('Still owed', inr(tot.outstanding)) + '</div>' +
        (live && nNot === 0 && !enrolMode ? '<div class="note">' + ico_('info') + '<div>Everyone starts as Enrolled. Tap “Select not enrolled”, tick the students who are not taking part, and confirm once.</div></div>' : '') +
        '</div>';

      html += '<div class="evt-actions"><div class="searchbox">' + ico_('search') + '<input type="search" class="search" id="evt-search" aria-label="Search student in this event" placeholder="Search student" value="' + escapeHtml(evSearch) + '" oninput="evSearch = this.value; filterEventRows_()"></div>' +
        (live ? '<button class="btn ' + (enrolMode ? 'btn-primary' : 'btn-card') + '" data-act="enrol-mode">' + (enrolMode ? 'Done' : 'Select not enrolled') + '</button>' : '') + '</div>';
      if (live && enrolMode) {
        html += '<div class="sel-bar"><span><strong>' + selN + '</strong> selected</span>' +
          '<button class="btn btn-sm" data-act="enrol-confirm"' + (selN ? '' : ' disabled') + '>Mark not enrolled</button></div>';
      }
      html += '<div class="seg" data-slide="efilter" role="group" aria-label="Show">' + [['all', 'All', sts.length], ['unpaid', 'Unpaid', nUnpaid], ['paid', 'Paid', nPaid], ['not', 'Not enrolled', nNot]]
        .map(function (x) { return '<button class="' + (evFilter === x[0] ? 'on' : '') + '" data-efilter="' + x[0] + '">' + x[1] + '<span class="count">' + x[2] + '</span></button>'; }).join('') + '</div>';

      html += '<div class="list">';
      var shown = 0;
      sts.forEach(function (s) {
        var not = isNot(s);
        if (evFilter === 'unpaid' && (not || s.outstanding <= 0)) return;
        if (evFilter === 'paid' && (not || s.outstanding > 0 || s.allocated <= 0)) return;
        if (evFilter === 'not' && !not) return;
        shown++;
        var pay = String(s.payment_status || '').toLowerCase();
        var picking = live && enrolMode;
        var canPick = picking && !not && s.allocated <= 0;
        var at = ' data-event="' + escapeHtml(ev.event_id) + '" data-code="' + escapeHtml(s.student_code) + '"';
        var action = '';
        if (live && !enrolMode) {
          if (not) action = '<button class="btn btn-sm btn-tint" data-act="present"' + at + '>Enrol</button>';
          else if (s.allocated <= 0) action = '<button class="btn btn-sm btn-tint" data-act="absent"' + at + '>Not enrolled</button>';
        }
        var on = canPick && enrolSel[s.student_code], tag = canPick ? 'button' : 'div';
        html += '<' + tag + ' class="row-card' + (on ? ' sel' : '') + (picking && !canPick ? ' locked-row' : '') + '" data-es="' + escapeHtml((s.student_code + ' ' + s.full_name).toLowerCase()) + '"' +
          (canPick ? ' role="checkbox" aria-checked="' + (on ? 'true' : 'false') + '" data-act="enrol-toggle" data-code="' + escapeHtml(s.student_code) + '"' : '') + '>' +
          (picking ? '<span class="chk' + (on ? ' on' : '') + '">' + ico_('check') + '</span>' : '') +
          '<span class="row-main"><span class="row-title">' + escapeHtml(s.full_name) + '</span>' +
          '<span class="row-sub">' + (not ? 'Not enrolled' : 'Enrolled, ' + (pay === 'paid' ? 'paid' : (pay === 'partial' ? 'part paid' : (pay === 'cancelled' ? 'nothing to pay' : 'unpaid')))) + '</span></span>' +
          '<span class="row-amt">' + (not ? '<span class="amt muted">–</span>' : (s.outstanding > 0 ? '<span class="amt">' + inr(s.outstanding) + '</span>' : '<span class="amt ok">' + bead_('paid') + 'Paid</span>')) + '</span>' +
          (action ? '<span class="row-actions">' + action + '</span>' : '') + '</' + tag + '>';
      });
      if (!shown) html += '<div class="empty">Nobody in this list.</div>';
      return html + '</div><div class="empty" id="evt-nomatch" style="display:none;">No student matches that search.</div>';
    }

    // ── competition view: only the entered students are listed. Entering and withdrawing is done in Telegram. ──
    function compDetailHtml_(d, le) {
      var ev = d.event, t = d.totals;
      var rows = d.entries.filter(function (e) { return e.status === 'ACTIVE'; })
        .sort(function (a, b) { return String(a.full_name).toLowerCase() < String(b.full_name).toLowerCase() ? -1 : 1; });
      var html = '<div class="event-hero"><h2>' + escapeHtml(ev.name) + '</h2>' +
        '<div class="when">Competition on ' + niceDate_(ev.date) + (eventIsLive_(le) ? '' : ', finished') + '. ' + inr(t.expected) + ' in fees.</div>' +
        '<div class="mini-stats">' + figure_('Students', t.entrants) + figure_('Collected', inr(t.collected)) + figure_('Still owed', inr(t.owed)) + '</div></div>';
      html += '<div class="evt-actions"><div class="searchbox">' + ico_('search') + '<input type="search" class="search" id="evt-search" aria-label="Search student in this event" placeholder="Search student" value="' + escapeHtml(evSearch) + '" oninput="evSearch = this.value; filterEventRows_()"></div></div>';
      html += '<div class="seg" data-slide="efilter" role="group" aria-label="Show">' + [['all', 'All', t.entrants], ['unpaid', 'Owes', t.unpaid], ['paid', 'Paid', t.entrants - t.unpaid]]
        .map(function (x) { return '<button class="' + (evFilter === x[0] ? 'on' : '') + '" data-efilter="' + x[0] + '">' + x[1] + '<span class="count">' + x[2] + '</span></button>'; }).join('') + '</div>';

      html += '<div class="list">';
      var shown = 0;
      rows.forEach(function (s) {
        if (evFilter === 'unpaid' && s.owed <= 0) return;
        if (evFilter === 'paid' && s.owed > 0) return;
        shown++;
        html += '<div class="row-card" data-es="' + escapeHtml((s.student_code + ' ' + s.full_name + ' ' + s.category).toLowerCase()) + '">' +
          nameButton_(s.student_code, s.full_name, [escapeHtml(s.category), s.paid > 0 ? 'paid ' + inr(s.paid) + ' of ' + inr(s.paid + s.owed) : (s.owed > 0 ? 'fee ' + inr(s.owed) : 'nothing to pay')]) +
          '<div class="row-amt">' + (s.owed > 0 ? '<div class="amt">' + inr(s.owed) + '</div>' : '<div class="amt ok">' + bead_('paid') + 'Paid</div>') + '</div>' +
          (s.owed > 0 ? '<div class="row-actions"><button class="btn btn-sm btn-tint" data-act="pay-charge" data-code="' + escapeHtml(s.student_code) + '" data-charge="' + escapeHtml(s.charge_id) + '">Pay</button></div>' : '') + '</div>';
      });
      if (!shown) html += '<div class="empty">Nobody in this list.</div>';
      return html + '</div><div class="empty" id="evt-nomatch" style="display:none;">No student matches that search.</div>';
    }

    // ── parent demo round view ──
    function demoMatchesFilter_(p) {
      if (demoFilter === 'all') return true;
      if (demoFilter === 'undecided') return p.status === 'REGISTERED' || p.status === 'INTERESTED';
      return p.status === demoFilter;
    }

    function demoDetailHtml_(d, le) {
      var ev = d.event, f = d.funnel, t = d.totals;
      var html = '<div class="event-hero"><h2>' + escapeHtml(ev.name) + '</h2>' +
        '<div class="when">Parent demo round on ' + niceDate_(ev.date) + '. Front fee from ' + inr(ev.min_advance) + '.</div>' +
        '<div class="mini-stats">' + figure_('Parents', f.total) + figure_('Interested', f.interested) + figure_('Joined', f.joined) + figure_('Advance held', inr(t.held)) + '</div>' +
        (t.held_for_not_interested > 0 ? note_(inr(t.held_for_not_interested) + ' is held for parents who are not joining. Give it back and record the refund.') : '') +
        '</div>';
      html += '<div class="evt-actions"><button class="btn btn-primary" data-act="add-prospect" data-id="' + escapeHtml(ev.event_id) + '">' + ico_('plus') + 'Add parent</button>' +
        '<button class="btn btn-card" data-act="copy-numbers">' + ico_('copy') + 'Copy numbers</button></div>';
      html += '<div class="seg" id="demo-filter" data-slide="dfilter" role="group" aria-label="Show">' +
        [['all', 'All', f.total], ['undecided', 'Undecided', f.registered + f.interested], ['FOLLOW_UP', 'Follow up', f.follow_up], ['JOINED', 'Joined', f.joined], ['NOT_INTERESTED', 'Not joining', f.not_interested]]
          .map(function (x) { return '<button class="' + (demoFilter === x[0] ? 'on' : '') + '" data-dfilter="' + x[0] + '">' + x[1] + '<span class="count">' + x[2] + '</span></button>'; }).join('') + '</div>';
      var rows = d.prospects.filter(demoMatchesFilter_);
      if (!d.prospects.length) {
        html += '<div class="empty"><div class="big">No parents yet</div><div>Tap Add parent to note down a name, phone number and front fee.</div></div>';
      } else if (!rows.length) {
        html += '<div class="empty">Nobody in this list.</div>';
      } else {
        html += '<div class="list">';
        rows.forEach(function (p) {
          var sub = [];
          if (p.child_name) sub.push('<span>Child: ' + escapeHtml(p.child_name) + '</span>');
          if (p.mobile) sub.push('<span>' + escapeHtml(p.mobile) + '</span>');
          html += '<div class="row-card">' +
            '<div class="row-main"><div class="row-title">' + escapeHtml(p.parent_name) + '</div>' +
            (sub.length ? '<div class="row-sub bits">' + sub.join('') + '</div>' : '') +
            '<div class="chips"><span class="chip">' + (PROSPECT_LABEL[p.status] || p.status) + '</span>' +
            (p.advance_held > 0 ? '<span class="chip">' + inr(p.advance_held) + ' advance</span>' : '') + '</div>' +
            (p.notes ? '<div class="row-sub">' + escapeHtml(p.notes) + '</div>' : '') + '</div>' +
            '<div class="row-actions">' +
            (p.status !== 'JOINED' && p.status !== 'NOT_INTERESTED' ? '<button class="btn btn-sm btn-primary" data-act="prospect-join" data-id="' + escapeHtml(p.prospect_id) + '">Join</button>' : '') +
            '<button class="btn btn-sm btn-tint" data-act="prospect-more" data-id="' + escapeHtml(p.prospect_id) + '">More</button></div></div>';
        });
        html += '</div>';
      }
      return html;
    }

    function prospectById_(id) {
      var d = detailCache[selectedEventId];
      if (!d || !d.prospects) return null;
      for (var i = 0; i < d.prospects.length; i++) if (d.prospects[i].prospect_id === id) return d.prospects[i];
      return null;
    }

    function copyNumbers_() {
      var d = detailCache[selectedEventId];
      if (!d) return;
      var lines = d.prospects.filter(function (p) { return p.mobile && p.status !== 'JOINED' && p.status !== 'NOT_INTERESTED'; })
        .map(function (p) { return p.parent_name + (p.child_name ? ' (' + p.child_name + ')' : '') + ' - ' + p.mobile; });
      if (!lines.length) { toast('No numbers to copy yet.', 'error'); return; }
      var text = lines.join(String.fromCharCode(10));
      var done = function () { toast(lines.length + ' numbers copied.', 'success'); };
      var fallback = function () {
        try {
          var ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
          document.execCommand('copy'); document.body.removeChild(ta); done();
        } catch (e) { toast('Could not copy. Please copy the numbers by hand.', 'error'); }
      };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, fallback); else fallback();
    }

    // ── new event: pick the kind ──
    function openNewEventChooser() {
      el('manage-title').textContent = 'New event';
      el('manage-sub').textContent = 'What kind of event is it?';
      el('manage-items').innerHTML =
        menuItem_('newevt-do', 'annual', 'trophy', 'Annual event', 'Competition or exam. Every active student pays the same fee.', false, '') +
        menuItem_('newevt-do', 'demo', 'people', 'Parent demo round', 'You present the classes. Collect parents, phone numbers and a front fee.', false, '');
      openModal('manageModal');
    }

    function promptNewDemo() {
      openAction({
        title: 'New parent demo round',
        review: 'A place to collect parents who attend your demo. Nobody is charged and no student is created until you press Join for a parent.',
        inputs: '<div class="form-group"><label for="demo-name-input">Name *</label><input type="text" id="demo-name-input" placeholder="e.g. Bhusawal Demo, November"></div>' +
          '<div class="form-group"><label for="demo-date-input">Date *</label><input type="date" id="demo-date-input" value="' + localToday() + '"></div>' +
          '<div class="form-group"><label for="demo-fee-input">Front fee (₹, usual amount)</label><input type="number" inputmode="numeric" id="demo-fee-input" value="500" min="1"></div>',
        confirmLabel: 'Create demo round',
        validate: function () {
          if (!el('demo-name-input').value.trim()) return fieldErr('demo-name-input', 'Give the demo round a name.');
          if (!el('demo-date-input').value) return fieldErr('demo-date-input', 'Pick the date.');
          return true;
        },
        submit: function () {
          var p = { name: el('demo-name-input').value.trim(), date: el('demo-date-input').value, min_advance: Number(el('demo-fee-input').value) || 500 };
          run_('apiCreateDemoEvent', [p], function (res) {
            selectedEventId = res.event_id;
            actionDone(res.name + ' created. Add parents as they sign up.', reloadEvents_);
          }, actionFail);
        }
      });
    }

    function methodSelectHtml_(id) {
      return '<select id="' + id + '"><option value="UPI">UPI / GPay / PhonePe</option><option value="CASH">Cash</option><option value="BANK_TRANSFER">Bank transfer</option><option value="OTHER">Other</option></select>';
    }
    function mobileOk_(v) { var d = String(v || '').replace(/[^0-9]/g, ''); return d.length === 0 || d.length >= 10; }

    function promptAddProspect(eventId, pre) {
      pre = pre || {};
      var le = eventById_(eventId);
      var fee = le ? le.amount : 500;
      openAction({
        title: 'Add a parent',
        review: 'Just a name is enough. Add the phone number so you can follow up later.',
        inputs: '<div class="form-group"><label for="pr-parent">Parent name *</label><input type="text" id="pr-parent" value="' + escapeHtml(pre.parent_name || '') + '"></div>' +
          '<div class="form-group"><label for="pr-child">Child name</label><input type="text" id="pr-child" value="' + escapeHtml(pre.child_name || '') + '"></div>' +
          '<div class="form-group"><label for="pr-mobile">Mobile number</label><input type="tel" inputmode="numeric" id="pr-mobile" placeholder="10 digits" value="' + escapeHtml(pre.mobile || '') + '"></div>' +
          '<div class="form-group"><label for="pr-notes">Note (optional)</label><input type="text" id="pr-notes" placeholder="e.g. call after Diwali"></div>' +
          '<div class="form-group"><label for="pr-adv">Front fee paid now (₹, leave empty if none)</label><input type="number" inputmode="numeric" id="pr-adv" min="1" placeholder="e.g. ' + fee + '" value="' + escapeHtml(pre.advance_amount || '') + '"></div>' +
          '<div class="form-group"><label for="pr-method">Paid by</label>' + methodSelectHtml_('pr-method') + '</div>',
        confirmLabel: 'Save parent',
        validate: function () {
          if (!el('pr-parent').value.trim()) return fieldErr('pr-parent', 'Type the parent name.');
          if (!mobileOk_(el('pr-mobile').value)) return fieldErr('pr-mobile', 'The mobile number needs 10 digits.');
          return true;
        },
        submit: function () {
          var p = { event_id: eventId, parent_name: el('pr-parent').value.trim(), child_name: el('pr-child').value.trim(), mobile: el('pr-mobile').value.trim(),
            notes: el('pr-notes').value.trim(), advance_amount: el('pr-adv').value ? Number(el('pr-adv').value) : 0, method: el('pr-method').value, date: localToday() };
          run_('apiAddProspect', [p], function () {
            actionDone(p.parent_name + ' added' + (p.advance_amount ? ' with ' + inr(p.advance_amount) + ' advance held.' : '.'), reloadEvents_);
          }, actionFail);
        }
      });
    }

    function prospectMore_(id) {
      var p = prospectById_(id);
      if (!p) return;
      el('manage-title').textContent = p.parent_name;
      el('manage-sub').textContent = (p.child_name ? 'Child: ' + p.child_name + ', ' : '') + (PROSPECT_LABEL[p.status] || p.status) + (p.advance_held > 0 ? ', ' + inr(p.advance_held) + ' held' : '');
      function item(what, ico, label, sub, danger, adv) {
        return '<button class="menu-item ' + (danger ? 'danger' : '') + '" data-act="prospect-do" data-what="' + what + '" data-id="' + escapeHtml(id) + '"' + (adv ? ' data-adv="' + escapeHtml(adv) + '"' : '') + '>' +
          '<span class="menu-ico">' + ico_(ico) + '</span><span>' + label + '<small>' + sub + '</small></span></button>';
      }
      var items = '';
      if (p.mobile) {
        items += '<a class="menu-item" href="tel:' + escapeHtml(p.mobile) + '"><span class="menu-ico">' + ico_('phone') + '</span><span>Call<small>' + escapeHtml(p.mobile) + '</small></span></a>';
        items += '<a class="menu-item" href="https://wa.me/91' + escapeHtml(p.mobile) + '" target="_blank" rel="noopener"><span class="menu-ico">' + ico_('chat') + '</span><span>WhatsApp<small>Opens a chat with this number</small></span></a>';
      }
      if (p.status !== 'JOINED') {
        items += item('join', 'cap', 'Join as student', 'Makes the student and applies any advance', false);
        items += item('advance', 'rupee', 'Add front fee', 'Money received from this parent', false);
        p.held_ids.forEach(function (a) {
          items += item('refund', 'undo', 'Give back ' + inr(a.amount), 'Paid ' + niceDate_(a.date) + '. Records that you returned it.', false, a.advance_id);
          items += item('void', 'trash', 'Entered by mistake: ' + inr(a.amount), 'Cancels this advance entry', true, a.advance_id);
        });
        if (p.status !== 'FOLLOW_UP') items += item('follow', 'bell', 'Follow up later', 'Keep in the list to call in free time', false);
        if (p.status === 'FOLLOW_UP' || p.status === 'NOT_INTERESTED') items += item('interested', 'smile', 'Interested again', 'Move back to interested', false);
        if (p.status !== 'NOT_INTERESTED') items += item('no', 'ban', 'Not joining', 'Parent decided not to continue', true);
      } else {
        items += '<div class="empty">Joined as ' + escapeHtml(p.student_code) + '.</div>';
      }
      items += item('edit', 'pencil', 'Edit details', 'Name, child, phone, note', false);
      el('manage-items').innerHTML = items;
      openModal('manageModal');
    }

    function prospectDo_(what, id, advId) {
      var p = prospectById_(id);
      if (!p) return;
      if (what === 'join') promptJoinProspect(p);
      else if (what === 'advance') promptAddAdvance(p);
      else if (what === 'refund') promptAdvanceChange(p, advId, 'refund');
      else if (what === 'void') promptAdvanceChange(p, advId, 'void');
      else if (what === 'edit') promptEditProspect(p);
      else if (what === 'follow') setProspectStatus_(p, 'FOLLOW_UP', p.parent_name + ' will stay in your follow-up list.');
      else if (what === 'interested') setProspectStatus_(p, 'INTERESTED', p.parent_name + ' is marked interested.');
      else if (what === 'no') promptNotJoining(p);
    }

    function setProspectStatus_(p, status, msg) {
      run_('apiSetProspectStatus', [p.prospect_id, status], function () { toast(msg, 'success'); reloadEvents_(); }, function (e) { toast(cleanErr(e), 'error'); });
    }

    function promptNotJoining(p) {
      openAction({
        title: p.parent_name + ' is not joining?',
        review: p.advance_held > 0
          ? 'They paid ' + inr(p.advance_held) + ' in advance. It stays marked as held until you give it back and record the refund (More, then Give back).'
          : 'They move to the Not joining list. You can change this later.',
        confirmLabel: 'Not joining',
        danger: true,
        submit: function () { run_('apiSetProspectStatus', [p.prospect_id, 'NOT_INTERESTED'], function () { actionDone(p.parent_name + ' marked as not joining.', reloadEvents_); }, actionFail); }
      });
    }

    function promptAddAdvance(p) {
      var le = eventById_(selectedEventId);
      openAction({
        title: 'Front fee from ' + p.parent_name,
        review: 'Kept aside as advance. It becomes the first payment when the child joins.',
        inputs: '<div class="form-group"><label for="adv-amount">Amount (₹) *</label><input type="number" inputmode="numeric" id="adv-amount" min="1" placeholder="e.g. ' + (le ? le.amount : 500) + '"></div>' +
          '<div class="form-group"><label for="adv-date">Date</label><input type="date" id="adv-date" value="' + localToday() + '"></div>' +
          '<div class="form-group"><label for="adv-method">Paid by</label>' + methodSelectHtml_('adv-method') + '</div>' +
          '<div class="form-group"><label for="adv-ref">Reference (optional)</label><input type="text" id="adv-ref"></div>',
        confirmLabel: 'Save advance',
        validate: function () {
          var a = Number(el('adv-amount').value);
          if (!a || a <= 0 || a !== Math.floor(a)) return fieldErr('adv-amount', 'Enter the amount in whole rupees.');
          return true;
        },
        submit: function () {
          var a = Number(el('adv-amount').value);
          run_('apiRecordAdvance', [{ prospect_id: p.prospect_id, amount: a, date: el('adv-date').value, method: el('adv-method').value, reference: el('adv-ref').value.trim() }],
            function () { actionDone(inr(a) + ' advance saved for ' + p.parent_name + '.', reloadEvents_); }, actionFail);
        }
      });
    }

    function promptAdvanceChange(p, advId, kind) {
      var h = null;
      p.held_ids.forEach(function (a) { if (a.advance_id === advId) h = a; });
      if (!h) return;
      var refund = kind === 'refund';
      openAction({
        title: refund ? 'Give back ' + inr(h.amount) + '?' : 'Cancel this advance entry?',
        review: refund ? 'Hand the ' + inr(h.amount) + ' back to <strong>' + escapeHtml(p.parent_name) + '</strong> yourself. This only records that it was returned.'
          : 'Use this only if ' + inr(h.amount) + ' was typed by mistake. The entry is cancelled, not deleted.',
        inputs: '<div class="form-group"><label for="adv-reason">Reason *</label><input type="text" id="adv-reason" placeholder="' + (refund ? 'e.g. decided not to join' : 'e.g. wrong amount') + '"></div>',
        confirmLabel: refund ? 'Record refund' : 'Cancel entry',
        danger: !refund,
        validate: function () { if (!el('adv-reason').value.trim()) return fieldErr('adv-reason', 'Write a short reason.'); return true; },
        submit: function () {
          run_(refund ? 'apiRefundAdvance' : 'apiVoidAdvance', [advId, el('adv-reason').value.trim()],
            function () { actionDone(refund ? 'Refund of ' + inr(h.amount) + ' recorded.' : 'Advance entry cancelled.', reloadEvents_); }, actionFail);
        }
      });
    }

    function promptEditProspect(p) {
      openAction({
        title: 'Edit ' + p.parent_name,
        inputs: '<div class="form-group"><label for="ed-parent">Parent name *</label><input type="text" id="ed-parent" value="' + escapeHtml(p.parent_name) + '"></div>' +
          '<div class="form-group"><label for="ed-child">Child name</label><input type="text" id="ed-child" value="' + escapeHtml(p.child_name) + '"></div>' +
          '<div class="form-group"><label for="ed-mobile">Mobile number</label><input type="tel" inputmode="numeric" id="ed-mobile" value="' + escapeHtml(p.mobile) + '"></div>' +
          '<div class="form-group"><label for="ed-notes">Note</label><input type="text" id="ed-notes" value="' + escapeHtml(p.notes) + '"></div>',
        confirmLabel: 'Save',
        validate: function () {
          if (!el('ed-parent').value.trim()) return fieldErr('ed-parent', 'Type the parent name.');
          if (!mobileOk_(el('ed-mobile').value)) return fieldErr('ed-mobile', 'The mobile number needs 10 digits.');
          return true;
        },
        submit: function () {
          run_('apiUpdateProspect', [p.prospect_id, { parent_name: el('ed-parent').value.trim(), child_name: el('ed-child').value.trim(), mobile: el('ed-mobile').value.trim(), notes: el('ed-notes').value.trim() }],
            function () { actionDone('Details saved.', reloadEvents_); }, actionFail);
        }
      });
    }

    function promptJoinProspect(p) {
      run_('apiPreviewConvertProspect', [p.prospect_id], function (pv) {
        var opts = START_LEVEL_LIST.map(function (l) { return '<option value="' + l + '">' + l + '</option>'; }).join('');
        openAction({
          title: 'Make ' + (p.child_name || p.parent_name) + ' a student',
          review: 'Joining fee ' + inr(pv.joining_total) + ' (kit and book). Advance held: <strong>' + inr(pv.advance_held) + '</strong>. ' +
            (pv.advance_held > 0 ? 'It is applied as the first payment, leaving <strong>' + inr(pv.still_to_pay) + '</strong> to pay.' : 'Nothing paid in advance.') +
            (pv.extra_credit > 0 ? ' The extra ' + inr(pv.extra_credit) + ' goes towards the first months of tuition.' : ''),
          inputs: '<div class="form-group"><label for="jn-name">Student full name *</label><input type="text" id="jn-name" value="' + escapeHtml(p.child_name || '') + '"></div>' +
            '<div class="form-group"><label for="jn-level">Starting level *</label><select id="jn-level">' + opts + '</select></div>' +
            '<div class="form-group"><label for="jn-date">Admission date *</label><input type="date" id="jn-date" value="' + localToday() + '"></div>' +
            '<div class="form-group"><label for="jn-batch">Batch (optional)</label><input type="text" id="jn-batch"></div>',
          confirmLabel: 'Join and apply advance',
          validate: function () {
            if (!el('jn-name').value.trim()) return fieldErr('jn-name', 'Type the child name.');
            if (!el('jn-date').value) return fieldErr('jn-date', 'Pick the admission date.');
            return true;
          },
          submit: function () {
            var nm = el('jn-name').value.trim();
            run_('apiConvertProspect', [{ prospect_id: p.prospect_id, full_name: nm, start_level: el('jn-level').value, admission_date: el('jn-date').value, batch: el('jn-batch').value.trim() }],
              function (r) {
                var extra = r.warnings && r.warnings.length ? ' ' + r.warnings[0] : '';
                actionDone(nm + ' joined (' + r.student_code + ').' + (r.applied_total ? ' ' + inr(r.applied_total) + ' advance applied.' : '') + extra, function () { reloadEvents_(); refreshData(); });
              }, actionFail);
          }
        });
      }, function (e) { toast(cleanErr(e), 'error'); });
    }

    // ── annual event creation (unchanged flow) ──
    function openCreateEventModal() {
      el('evt-new-name').value = '';
      el('evt-new-amount').value = '500';
      el('evt-new-date').value = localToday();
      clearFields(el('createEventModal'));
      hideErr('err-event-input'); hideErr('err-event-review');
      el('create-event-step-input').style.display = 'block';
      el('create-event-step-review').style.display = 'none';
      openModal('createEventModal');
    }
    function closeCreateEventModal() { closeModal('createEventModal'); }

    function eventParams_() {
      return { name: el('evt-new-name').value.trim(), date: el('evt-new-date').value, amount: Number(el('evt-new-amount').value) };
    }

    function previewCreateEventModal() {
      hideErr('err-event-input'); clearFields(el('create-event-step-input'));
      var p = eventParams_();
      if (!p.name) return fieldErr('evt-new-name', 'Give the event a name.');
      if (!p.date) return fieldErr('evt-new-date', 'Pick the event date.');
      if (!p.amount || p.amount <= 0) return fieldErr('evt-new-amount', 'Enter the fee per student.');
      var btn = document.querySelector('[data-act="review-event"]');
      btn.disabled = true;
      run_('apiPreviewCreateEvent', [p], function (r) {
        btn.disabled = false;
        el('create-event-review-box').innerHTML = '<div><strong>' + escapeHtml(r.name) + '</strong> · ' + niceDate_(r.date) + '</div>' +
          '<div class="strong">' + inr(r.amount) + ' will be charged to ' + r.continuing_count + ' students, ' + inr(r.total_amount) + ' in total. Everyone starts as Enrolled; you can mark who is not taking part right after.</div>' +
          '<div class="soft">Active and on-hold students only. Dropped students are left out.</div>';
        hideErr('err-event-review');
        el('create-event-step-input').style.display = 'none';
        el('create-event-step-review').style.display = 'block';
      }, function (e) { btn.disabled = false; showErr('err-event-input', cleanErr(e)); });
    }

    function backToCreateEventInput() {
      el('create-event-step-input').style.display = 'block';
      el('create-event-step-review').style.display = 'none';
    }

    function confirmCreateEvent() {
      var p = eventParams_();
      var btn = el('btn-confirm-create-event');
      hideErr('err-event-review');
      btn.disabled = true; btn.textContent = 'Creating…';
      run_('apiCreateEvent', [p], function (res) {
        btn.disabled = false; btn.textContent = 'Create & charge';
        closeCreateEventModal();
        selectedEventId = res.event_id || null;
        toast(res.name + ' created. ' + res.charges_created + ' students charged.', 'success');
        reloadEvents_();
        refreshData();
      }, function (e) {
        btn.disabled = false; btn.textContent = 'Create & charge';
        showErr('err-event-review', cleanErr(e));
      });
    }

    function promptNotEnrolledBulk() {
      var d = eventDetails;
      if (!d) return;
      var codes = Object.keys(enrolSel).filter(function (c) { return enrolSel[c]; });
      if (!codes.length) { toast('Tick the students who are not taking part first.', 'error'); return; }
      var fee = d.event.amount;
      var names = codes.slice(0, 6).map(nameOf).join(', ') + (codes.length > 6 ? ' and ' + (codes.length - 6) + ' more' : '');
      openAction({
        title: 'Mark ' + codes.length + ' not enrolled?',
        review: escapeHtml(names) + '. Their event fee (' + inr(fee) + ' each, ' + inr(fee * codes.length) + ' in total) is cancelled. You can enrol anyone again later.',
        confirmLabel: 'Mark ' + codes.length + ' not enrolled',
        submit: function () {
          run_('apiMarkNotEnrolledBulk', [d.event.event_id, codes], function (r) {
            var msg = r.marked + ' marked not enrolled.';
            if (r.blocked && r.blocked.length) msg += ' ' + r.blocked.length + ' skipped because they already paid: ' + r.blocked.map(function (b) { return b.full_name; }).join(', ') + '.';
            enrolMode = false; enrolSel = {};
            actionDone(msg, function () { reloadEvents_(); refreshData(); });
          }, actionFail);
        }
      });
    }

    function promptMarkAbsent(eventId, sc) {
      var name = nameOf(sc);
      var row = eventDetails && eventDetails.students ? eventDetails.students.filter(function (s) { return s.student_code === sc; })[0] : null;
      var fee = eventDetails ? eventDetails.event.amount : 0;
      if (row && row.allocated > 0) {
        toast(name + ' has already paid ' + inr(row.allocated) + ' for this event, so they cannot be marked not enrolled here. A refund or credit is your decision.', 'error', 8000);
        return;
      }
      openAction({
        title: 'Mark ' + name + ' not enrolled?',
        review: 'The ' + inr(fee) + ' event fee for <strong>' + escapeHtml(name) + '</strong> is cancelled. You can enrol them again later.',
        confirmLabel: 'Mark not enrolled',
        submit: function () {
          run_('apiMarkAbsent', [eventId, sc], function () {
            actionDone(name + ' marked not enrolled. Event fee cancelled.', function () { reloadEvents_(); refreshData(); });
          }, actionFail);
        }
      });
    }

    function promptMarkPresent(eventId, sc) {
      var name = nameOf(sc);
      var fee = eventDetails ? eventDetails.event.amount : 0;
      openAction({
        title: 'Enrol ' + name + '?',
        review: 'The ' + inr(fee) + ' event fee for <strong>' + escapeHtml(name) + '</strong> is added back.',
        confirmLabel: 'Enrol',
        submit: function () {
          run_('apiMarkPresent', [eventId, sc], function () {
            actionDone(name + ' enrolled. Event fee restored.', function () { reloadEvents_(); refreshData(); });
          }, actionFail);
        }
      });
    }

    // ───────── Chat ─────────
    var chatHistory = [];

    function sendChatMessage() {
      var input = el('chat-input');
      var text = input.value.trim();
      if (!text) return;
      input.value = '';
      appendChatBubble('user', text);
      chatHistory.push({ role: 'user', content: text });
      el('chat-loading-indicator').style.display = 'flex';
      el('btn-chat-send').disabled = true;
      run_('apiChat', [chatHistory], function (res) {
        el('chat-loading-indicator').style.display = 'none';
        el('btn-chat-send').disabled = false;
        handleChatReply(res);
      }, function (err) {
        el('chat-loading-indicator').style.display = 'none';
        el('btn-chat-send').disabled = false;
        appendChatBubble('bot', 'Sorry, that did not work: ' + cleanErr(err));
      });
    }

    // ───────── Chat: payment screenshots ─────────
    var shotAlias_ = {};

    function onChatFile_(input) {
      var f = input.files && input.files[0];
      input.value = '';
      if (!f) return;
      if (!/^image/.test(f.type || '')) { toast('Please choose a picture (a screenshot).', 'error'); return; }
      shrinkImage_(f, function (err, b64) {
        if (err) { toast(err, 'error'); return; }
        sendScreenshot_(b64);
      });
    }

    // Shrinks big phone photos to about 1400px so they upload fast and Gemini reads them just as well.
    function shrinkImage_(file, cb) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        var max = 1400, w = img.naturalWidth, h = img.naturalHeight, k = Math.min(1, max / Math.max(w, h));
        var c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        var data = c.toDataURL('image/jpeg', 0.82);
        URL.revokeObjectURL(url);
        cb(null, data.split(',')[1]);
      };
      img.onerror = function () { URL.revokeObjectURL(url); cb('Could not open that picture.'); };
      img.src = url;
    }

    function sendScreenshot_(b64) {
      var sent = document.createElement('div');
      sent.className = 'with-ico';
      sent.innerHTML = ico_('picture') + 'Payment screenshot';
      appendChatBubble('user', sent);
      el('chat-loading-indicator').style.display = 'flex';
      el('btn-chat-send').disabled = true; el('btn-chat-attach').disabled = true;
      var done = function () { el('chat-loading-indicator').style.display = 'none'; el('btn-chat-send').disabled = false; el('btn-chat-attach').disabled = false; };
      run_('apiReadScreenshot', [b64, 'image/jpeg'], function (res) { done(); renderShotResult_(res); },
        function (err) { done(); appendChatBubble('bot', 'I could not read that screenshot. Nothing was changed. ' + cleanErr(err)); });
    }

    function shotWarnHtml_(list) {
      return (list || []).map(function (w) { return note_(escapeHtml(w)); }).join('');
    }

    function renderShotResult_(res) {
      var bubble = document.createElement('div');
      bubble.className = 'chat-bubble bot';
      var ex = res.extracted || {};
      if (res.status !== 'OK') {
        bubble.innerHTML = '<div>' + escapeHtml(res.message || 'I could not use that screenshot.') + '</div>';
        appendChatBubble('bot', bubble);
        bubble.className = '';
        return;
      }
      var line = inr(ex.amount) + (ex.payer_name ? ' from <strong>' + escapeHtml(ex.payer_name) + '</strong>' : '') +
        (ex.payer_upi ? ' (' + escapeHtml(ex.payer_upi) + ')' : '') + ' on ' + niceDate_(ex.date) + (ex.reference ? ', ref ' + escapeHtml(ex.reference) : '');
      var html = '<div>I read this payment: ' + line + '.</div>' + shotWarnHtml_(res.warnings);
      html += '<div class="strong" style="margin-top:10px;">' + (res.candidates.length ? 'Which student is it for?' : 'I could not tell who it is for.') + '</div>';
      bubble.innerHTML = html;
      var box = document.createElement('div');
      box.className = 'shot-options';
      res.candidates.forEach(function (c, i) {
        var b = document.createElement('button');
        b.className = 'shot-opt' + (i === 0 && res.confident ? ' best' : '');
        b.innerHTML = '<span class="so-name">' + escapeHtml(c.full_name) + (i === 0 && res.confident ? ' <span class="chip">' + ico_('check') + 'Best match</span>' : '') + '</span>' +
          '<span class="so-sub">' + escapeHtml(c.current_level) + ', ' + (c.outstanding > 0 ? 'owes ' + inr(c.outstanding) : 'nothing pending') + '</span>' +
          '<span class="so-why">' + escapeHtml((c.reasons || []).join('. ')) + '</span>';
        b.onclick = function () { chooseShotStudent_(bubble, box, res, c); };
        box.appendChild(b);
      });
      var other = document.createElement('button');
      other.className = 'choice-pill';
      other.textContent = res.candidates.length ? 'Someone else…' : 'Choose student…';
      other.onclick = function () {
        openPaymentModal();
        el('pay-amount').value = ex.amount; el('pay-date').value = ex.date; el('pay-ref').value = ex.reference || '';
        box.querySelectorAll('button').forEach(function (x) { x.disabled = true; });
      };
      box.appendChild(other);
      bubble.appendChild(box);
      appendChatBubble('bot', bubble);
      bubble.className = '';
    }

    function chooseShotStudent_(bubble, box, res, c) {
      var ex = res.extracted;
      box.querySelectorAll('button').forEach(function (x) { x.disabled = true; });
      var note = document.createElement('div');
      note.className = 'soft';
      note.style.marginTop = '8px';
      note.textContent = 'Preparing the payment for ' + c.full_name + '…';
      bubble.appendChild(note);
      run_('apiProposeFromScreenshot', [{ student_code: c.student_code, amount: ex.amount, date: ex.date, reference: ex.reference, warnings: res.warnings }], function (prop) {
        note.remove();
        var items = [];
        if (ex.payer_name) items.push({ type: 'NAME', value: ex.payer_name });
        if (ex.payer_upi) items.push({ type: 'UPI', value: ex.payer_upi });
        if (ex.payer_mobile) items.push({ type: 'MOBILE', value: ex.payer_mobile });
        var known = (c.reasons || []).some(function (r) { return r.indexOf('You saved') === 0; });
        if (items.length && !known) shotAlias_[prop.token] = { items: items, student_code: c.student_code, student_name: c.full_name, payer: ex.payer_name || ex.payer_upi || ex.payer_mobile };
        bubble.appendChild(createProposalCardElement(prop));
        el('chat-messages').scrollTop = el('chat-messages').scrollHeight;
      }, function (err) {
        note.className = 'warn-text';
        note.textContent = cleanErr(err);
        box.querySelectorAll('button').forEach(function (x) { x.disabled = false; });
      });
    }

    // After the owner approves a screenshot payment: offer to remember who pays for whom.
    function offerRemember_(token, holder) {
      var a = shotAlias_[token];
      if (!a) return;
      delete shotAlias_[token];
      var row = document.createElement('div');
      row.className = 'remember-row';
      row.innerHTML = '<div>Remember that <strong>' + escapeHtml(a.payer) + '</strong> pays for <strong>' + escapeHtml(a.student_name) + '</strong>? Next time they come first.</div>';
      var yes = document.createElement('button'); yes.className = 'btn btn-sm btn-primary'; yes.textContent = 'Yes, remember';
      var no = document.createElement('button'); no.className = 'btn btn-sm'; no.textContent = 'No';
      yes.onclick = function () {
        yes.disabled = true; no.disabled = true;
        run_('apiSaveAliases', [a.items, a.student_code, ''], function () { row.remove(); toast('Saved. I will suggest ' + a.student_name + ' next time.', 'success'); },
          function (e) { yes.disabled = false; no.disabled = false; toast(cleanErr(e), 'error'); });
      };
      no.onclick = function () { row.remove(); };
      var bx = document.createElement('div'); bx.className = 'btn-row'; bx.appendChild(yes); bx.appendChild(no);
      row.appendChild(bx);
      holder.parentNode.insertBefore(row, holder.nextSibling);
    }

    function nl2br_(s) { return escapeHtml(s).split(String.fromCharCode(10)).join('<br>'); }

    function appendChatBubble(role, content) {
      var thread = el('chat-messages');
      var b = document.createElement('div');
      b.className = 'chat-bubble ' + role;
      if (typeof content === 'string') b.innerHTML = nl2br_(content); else b.appendChild(content);
      thread.appendChild(b);
      thread.scrollTop = thread.scrollHeight;
      return b;
    }

    function handleChatReply(res) {
      if (!res) return;
      chatHistory.push({ role: 'assistant', content: res.reply || '' });
      var bubble = document.createElement('div');
      bubble.className = 'chat-bubble bot';
      if (res.reply) { var t = document.createElement('div'); t.innerHTML = nl2br_(res.reply); bubble.appendChild(t); }

      if (res.clarification && res.clarification.options && res.clarification.options.length > 0) {
        var cb = document.createElement('div');
        cb.className = 'choice-container';
        if (res.clarification.title && res.clarification.title !== res.reply) {
          var tt = document.createElement('div');
          tt.className = 'choice-title';
          tt.textContent = res.clarification.title;
          cb.appendChild(tt);
        }
        res.clarification.options.forEach(function (opt) {
          var btn = document.createElement('button');
          btn.className = 'choice-pill';
          btn.textContent = opt.label;
          btn.onclick = function () { el('chat-input').value = opt.label; sendChatMessage(); };
          cb.appendChild(btn);
        });
        var other = document.createElement('button');
        other.className = 'choice-pill';
        other.textContent = 'Other…';
        other.onclick = function () { var i = el('chat-input'); i.focus(); i.placeholder = 'Type your answer'; };
        cb.appendChild(other);
        bubble.appendChild(cb);
      }
      if (res.proposal) bubble.appendChild(createProposalCardElement(res.proposal));
      if (res.form_action) handleChatFormAction(res.form_action);
      if (res.more_forms && res.more_forms.length) toast('Only one discount opens at a time here. Ask for the other one after this.', 'info', 7000);
      var thread = el('chat-messages');
      thread.appendChild(bubble);
      thread.scrollTop = thread.scrollHeight;
    }

    function createProposalCardElement(p) {
      var card = document.createElement('div');
      card.className = 'chat-proposal-card';
      card.id = 'proposal-card-' + p.token;
      var html = '<h4>Payment to approve</h4>';
      html += '<div class="much">' + inr(p.payment.amount) + '</div><div class="who">' + escapeHtml(p.student_name) + '</div>' +
        '<div class="soft">by ' + niceMethod_(p.payment.method) + ' on ' + niceDate_(p.payment.date) + '</div>';
      if (p.allocations && p.allocations.length > 0) {
        html += '<table><thead><tr><th>Item</th><th class="num">Fee</th><th class="num">Paid now</th><th class="num">Left</th></tr></thead><tbody>';
        p.allocations.forEach(function (a) {
          html += '<tr><td>' + escapeHtml(a.label) + '</td><td class="num">' + inr(a.charge_amount) + '</td><td class="num strong">' + inr(a.this_payment) + '</td><td class="num">' + inr(a.remaining_after) + '</td></tr>';
        });
        html += '</tbody></table>';
      }
      if (p.unallocated > 0) html += note_(inr(p.unallocated) + ' is extra and will be kept as credit.');
      if (p.warnings && p.warnings.length > 0) html += note_(p.warnings.map(escapeHtml).join('<br>'));
      html += '<div class="proposal-card-actions" id="actions-' + escapeHtml(p.token) + '">' +
        '<button class="btn btn-primary" data-chat="approve">Approve</button>' +
        '<button class="btn" data-chat="change">Change</button>' +
        '<button class="btn text-danger" data-chat="cancel">Discard</button></div>';
      card.innerHTML = html;
      card.querySelector('[data-chat="approve"]').addEventListener('click', function () { approveChatProposal(p.token, p.payment.amount, p.student_code, p.student_name); });
      card.querySelector('[data-chat="change"]').addEventListener('click', function () { changeChatProposal(p.token, p.student_code, p.payment.amount); });
      card.querySelector('[data-chat="cancel"]').addEventListener('click', function () { cancelChatProposal(p.token); });
      return card;
    }

    function approveChatProposal(token, amount, studentCode, studentName) {
      var actions = el('actions-' + token);
      if (actions) actions.innerHTML = '<span class="soft">Saving…</span>';
      run_('apiCommitPayment', [token], function (res) {
        var box = null;
        if (actions) {
          var holder = document.createElement('div');
          holder.className = 'proposal-status-success';
          holder.textContent = inr(amount) + ' recorded for ' + (studentName || nameOf(studentCode)) + '.';
          actions.parentNode.replaceChild(holder, actions);
          box = holder;
          offerRemember_(token, holder);
        }
        toast(inr(amount) + ' recorded for ' + (studentName || nameOf(studentCode)) + '.', 'success');
        refreshData();
        run_('apiGetStudentLedger', [studentCode], function (led) {
          if (box && led && led.summary) box.textContent += ' Now owes ' + inr(led.summary.outstanding) + '.';
        });
      }, function (err) {
        if (actions) actions.innerHTML = '<span class="warn-text">Could not save: ' + escapeHtml(cleanErr(err)) + '</span>';
      });
    }

    function changeChatProposal(token, studentCode, amount) {
      var actions = el('actions-' + token);
      if (actions) actions.innerHTML = '<span class="soft">Changed. Use the payment form.</span>';
      run_('apiCancelChatProposal', [token, 'Owner chose Change']);
      openPaymentModal(studentCode);
      el('pay-amount').value = amount;
    }

    function cancelChatProposal(token) {
      var actions = el('actions-' + token);
      if (actions) actions.innerHTML = '<span class="soft">Discarding…</span>';
      var done = function () { if (actions) actions.outerHTML = '<div class="proposal-status-cancelled">Discarded. Nothing was saved.</div>'; };
      if (!hasBackend()) { done(); return; }
      run_('apiCancelChatProposal', [token, 'Cancelled by owner from chat'], done, function (err) {
        if (actions) actions.innerHTML = '<span class="warn-text">Could not discard: ' + escapeHtml(cleanErr(err)) + '</span>';
      });
    }

    // Opens the add-parent form on the newest demo round (the one still open, else the latest).
    function openProspectFromChat_(pre) {
      var demos = eventList.filter(isDemo_).sort(function (a, b) { return String(a.date) < String(b.date) ? 1 : -1; });
      var pick = null;
      demos.forEach(function (e) { if (!pick && eventIsLive_(e)) pick = e; });
      if (!pick) pick = demos[0] || null;
      if (!pick) { toast('Create a parent demo round in the Events tab first.', 'error'); switchTab('events'); return; }
      selectedEventId = pick.event_id;
      switchTab('events');
      promptAddProspect(pick.event_id, pre || {});
    }

    function handleChatFormAction(fa) {
      if (!fa || !fa.kind) return;
      var p = fa.prefill || {};
      switch (fa.kind) {
        case 'add_student':
          openAddStudentModal();
          if (p.full_name) el('add-student-name').value = p.full_name;
          if (p.start_level) el('add-student-level').value = p.start_level;
          if (p.full_name) reviewAddStudent();   // name is enough: jump straight to the review step
          break;
        case 'set_company_id': if (p.student_code) promptSetCode(p.student_code, p.new_code); break;
        case 'hold': if (p.student_code) promptHold(p.student_code); break;
        case 'release_hold': if (p.student_code) promptReleaseHold(p.student_code); break;
        case 'complete_level': if (p.student_code) promptCompleteLevel(p.student_code); break;
        case 'drop': if (p.student_code) promptDrop(p.student_code); break;
        case 'mark_lost': if (p.student_code) promptMarkLost(p.student_code, p.amount || 0); break;
        case 'discount': if (p.student_code) promptDiscount(p.student_code, p); break;
        case 'event_attendance': switchTab('events'); break;
        case 'add_prospect': openProspectFromChat_(p); break;
      }
    }
  </script>
</body>
</html>`;
}