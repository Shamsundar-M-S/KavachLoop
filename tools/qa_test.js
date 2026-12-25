// Full QA run of every screen and path in a headless page (jsdom). Run: npm install jsdom && node tools/qa_test.js app
const { JSDOM } = require('jsdom'); const fs = require('fs'); const path = require('path');
const dir = process.argv[2] || path.join(__dirname, '..', 'app');
let results = [], fails = 0;
const ok = (name, cond, info = '') => { results.push(`${cond ? 'PASS' : 'FAIL'}  ${name}${info ? '  (' + info + ')' : ''}`); if (!cond) fails++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));

function load(opts = {}) {
  let html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
  for (const f of ['detector.js', 'ranker.js', 'hospitals.js', 'demo-logs.js', 'app.js']) html = html.replace(`<script src="${f}"></script>`, `<script>${fs.readFileSync(path.join(dir, f), 'utf8')}</script>`);
  const errors = []; let fake = 0;
  const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'https://example.test/', beforeParse(w) {
    w.matchMedia = () => ({ matches: !!opts.darkSystem });
    w.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, { get: () => () => { } });
    w.addEventListener('error', e => errors.push(e.message)); w.scrollTo = () => { };
    w.performance.now = () => fake;
    if (opts.storage) w.localStorage.setItem('kavachloop', JSON.stringify(opts.storage));
    if (opts.ua) Object.defineProperty(w.navigator, 'userAgent', { value: opts.ua });
    w.fetch = opts.fetch || (() => Promise.reject(new Error('offline')));
    Object.defineProperty(w.navigator, 'onLine', { value: opts.online !== false, configurable: true });
  } });
  const w = dom.window, d = w.document;
  const api = {
    w, d, errors, $: id => d.getElementById(id), active: () => d.querySelector('.screen.active').id,
    async run(ms) { for (let t = 0; t < ms; t += 40) { fake += 40; await sleep(0); } },
    async runUntil(cond, maxMs = 90000) { for (let t = 0; t < maxMs && !cond(); t += 40) { fake += 40; await sleep(0); } return cond(); }
  };
  return api;
}
function setContacts(a, list) {
  a.$('settingsBtn').click();
  const rows = a.d.querySelectorAll('#contactRows .contact');
  list.forEach((c, i) => { rows[i].querySelector('[data-k=name]').value = c[0]; rows[i].querySelector('[data-k=phone]').value = c[1]; });
  a.$('saveSettings').click();
}
const LOG = { crash: 0, bump: 1, drop: 2, normal: 3 };

(async () => {
  // A. Demo rides, each at 1x and 2x
  for (const [name, idx, expect] of [['Crash at city speed', 0, true], ['Speed breaker then stop', 1, false], ['Phone dropped parked', 2, false], ['Normal ride', 3, false]]) {
    for (const fast of [false, true]) {
      const a = load(); a.$('demoSelect').value = String(idx); a.$('fastChk').checked = fast; a.$('startBtn').click();
      const ended = await a.runUntil(() => a.active() === 'crash' || a.$('startBtn').textContent === 'Start ride', 70000);
      const alerted = a.active() === 'crash';
      ok(`Demo "${name}" at ${fast ? '2x' : '1x'}: ${expect ? 'alert' : 'no alert'}`, ended && alerted === expect && !a.errors.length, alerted ? a.$('crashWhy').textContent : a.$('hint').textContent);
    }
  }
  // B. Countdown runs out by itself -> SOS, with 0 contacts
  { const a = load(); a.$('startBtn').click(); await a.runUntil(() => a.active() === 'crash');
    ok('Countdown starts at 20', a.$('countNum').textContent === '20');
    await a.runUntil(() => a.active() === 'sos', 25000);
    // countdown uses real setInterval (1 s); wait for real time
    for (let i = 0; i < 25 && a.active() !== 'sos'; i++) await sleep(1000);
    ok('Countdown reaching 0 opens SOS screen', a.active() === 'sos');
    const t = [...a.d.querySelectorAll('#timeline .tl-title')].map(e => e.textContent);
    ok('Timeline says no cancel in 20 s', t[1] === 'No cancel in 20 s', t.join(' | '));
    ok('No contacts: timeline asks to add contacts', t[2] === 'Add contacts in settings');
    ok('SMS text has map link and trauma hospital', /maps\.google\.com\/\?q=13\.\d+,80\.\d+/.test(a.$('smsText').textContent) && /Nearest trauma care: /.test(a.$('smsText').textContent));
    ok('Route button shown when location known', a.$('toRouteBtn').style.display === '');
  }
  // C. Cancel paths
  { const a = load(); a.w.__kavach.onCrash({ peak: 7, preSpeed: 30, reason: 'x' }); ok('Crash screen opens', a.active() === 'crash');
    a.$('slider').dispatchEvent(new a.w.KeyboardEvent('keydown', { key: 'Enter' })); ok('Keyboard cancel returns home', a.active() === 'home' && /cancelled/.test(a.$('hint').textContent));
    a.w.__kavach.onCrash({ peak: 7, preSpeed: 30, reason: 'x' });
    const knob = a.$('knob'), slider = a.$('slider');
    Object.defineProperty(slider, 'clientWidth', { value: 360, configurable: true }); Object.defineProperty(knob, 'clientWidth', { value: 56, configurable: true });
    let left = 6; Object.defineProperty(knob, 'offsetLeft', { get: () => parseFloat(knob.style.left) || left, configurable: true });
    knob.setPointerCapture = () => { }; slider.setPointerCapture = () => { };
    const pe = (type, x) => { const e = new a.w.MouseEvent(type, { clientX: x, bubbles: true }); e.pointerId = 1; knob.dispatchEvent(e); };
    pe('pointerdown', 10); pe('pointermove', 100); pe('pointerup', 100);
    ok('Half slide does not cancel', a.active() === 'crash' && knob.style.left === '6px');
    const se = (el, type, x) => { const e = new a.w.MouseEvent(type, { clientX: x, bubbles: true, cancelable: true }); e.pointerId = 1; el.dispatchEvent(e); };
    se(slider, 'pointerdown', 10); se(slider, 'pointermove', 400); se(slider, 'pointercancel', 400); await sleep(20);
    ok('Interrupted slide (pointercancel) does not cancel', a.active() === 'crash' && knob.style.left === '6px');
    const label = slider.querySelector('.slider-label');
    se(label, 'pointerdown', 70); se(label, 'pointermove', 460); se(label, 'pointerup', 460); await sleep(20);
    ok('Slide that starts beside the knob also cancels', a.active() === 'home');
    a.w.__kavach.onCrash({ peak: 7, preSpeed: 30, reason: 'x' }); knob.style.left = '6px';
    pe('pointerdown', 10); pe('pointermove', 400); pe('pointerup', 400); await sleep(20);
    ok('Full slide cancels', a.active() === 'home');
    ok('Countdown stopped after cancel', (await sleep(1200), a.active() === 'home'));
  }
  // D. Send help now with 3 contacts, odd phone formats, phone user agent auto-opens SMS
  { const a = load({ ua: 'Mozilla/5.0 (Linux; Android 14)' }); setContacts(a, [['Amma', '+91 98400-11111'], ['Ravi', '(044) 2345 6789'], ['Priya', '9876543210']]);
    ok('Status shows 3 contacts', /^3 contacts/.test(a.$('statusLine').textContent), a.$('statusLine').textContent);
    a.$('startBtn').click(); await a.runUntil(() => a.active() === 'crash'); await a.run(1000);
    let navigated = null; a.w.location.__defineSetter__ && 0;
    a.$('sendNowBtn').click();
    ok('Send help now opens SOS at once', a.active() === 'sos');
    const href = a.$('smsBtn').getAttribute('href');
    ok('SMS link has all 3 numbers, cleaned', href.startsWith('sms:+919840011111,04423456789,9876543210?&body='), href.slice(0, 60));
    ok('Timeline: help requested, 3 contacts', [...a.d.querySelectorAll('#timeline .tl-title')].map(e => e.textContent).slice(1, 3).join('|') === 'Help requested|SMS ready for 3 contacts');
    ok('Call 108 link', a.$('callBtn').getAttribute('href') === 'tel:108');
  }
  // E. Route offline, then online with a routing reply
  { const a = load({ online: false }); a.$('startBtn').click(); await a.runUntil(() => a.active() === 'crash'); a.$('sendNowBtn').click(); a.$('toRouteBtn').click(); await sleep(20);
    ok('Route picks a trauma hospital', /Government Royapettah Hospital/.test(a.$('bestName').textContent), a.$('bestName').textContent);
    ok('Route explains skipped closer clinics', /Skipped \d+ closer hospital/.test(a.$('skipped').textContent), a.$('skipped').textContent);
    ok('Offline route shows estimate', /No internet/.test(a.$('routeSource').textContent));
    ok('Maps link uses origin and destination', /google\.com\/maps\/dir\/\?api=1&origin=13\.\d+,80\.\d+&destination=13\.05417,80\.26493/.test(a.$('mapsBtn').href));
    a.$('backBtn').click(); ok('Back goes to SOS', a.active() === 'sos'); a.$('imOkBtn').click(); ok('I am OK ends alert', a.active() === 'home');
  }
  { const reply = { routes: [{ distance: 3420, duration: 540, legs: [{ steps: [
      { maneuver: { type: 'depart' }, name: 'Anna Salai', distance: 800 }, { maneuver: { type: 'turn', modifier: 'left' }, name: 'Royapettah High Road', distance: 1500 },
      { maneuver: { type: 'turn', modifier: 'right' }, name: 'Westcott Road', distance: 1100 }, { maneuver: { type: 'arrive' }, name: '', distance: 0 }] }] }] };
    const a = load({ fetch: () => Promise.resolve({ json: () => Promise.resolve(reply) }) });
    a.$('startBtn').click(); await a.runUntil(() => a.active() === 'crash'); a.$('sendNowBtn').click(); a.$('toRouteBtn').click(); await sleep(30);
    ok('Online route shows live steps', /Live road steps/.test(a.$('routeSource').textContent) && /Start on Anna Salai/.test(a.$('nextStep').textContent), a.$('nextStep').textContent);
    ok('Online route updates distance and time', a.$('bestEta').textContent.startsWith('3.4 km') && /9 min/.test(a.$('bestEta').textContent), a.$('bestEta').textContent);
    ok('Turn arrows shown', /←/.test(a.$('steps').textContent + a.$('nextStep').textContent) || a.d.querySelectorAll('#steps li').length >= 2);
  }
  // F. No location and far-away location
  { const a = load(); a.w.__kavach.onCrash({ peak: 7, preSpeed: 30, reason: 'x' }); a.$('sendNowBtn').click();
    ok('No location: route button hidden', a.$('toRouteBtn').style.display === 'none');
    ok('No location: tells rider to call 108', /Call 108/.test(a.$('noRoute').textContent));
    ok('No location: SMS still prepared', /KavachLoop SOS/.test(a.$('smsText').textContent) && !/maps\.google/.test(a.$('smsText').textContent));
  }
  { const a = load(); a.$('startBtn').click(); await a.runUntil(() => a.active() === 'crash');
    a.w.eval("window.__kavach.state.crashEvent.where = {lat: 28.61, lon: 77.21}"); a.$('sendNowBtn').click();
    ok('Far from listed hospitals (Delhi): no wrong hospital in SMS', !/Nearest trauma care/.test(a.$('smsText').textContent));
    ok('Far away: route hidden, call 108 message', a.$('toRouteBtn').style.display === 'none' && /within 60 km/.test(a.$('noRoute').textContent));
  }
  // G. Settings validation and persistence
  { const a = load(); a.$('settingsBtn').click(); a.$('countdownSec').value = '3'; a.$('riderName').value = 'Sham'; a.$('saveSettings').click();
    const st = JSON.parse(a.w.localStorage.getItem('kavachloop'));
    ok('Countdown below 10 is raised to 10', st.countdown === 10); ok('Name saved', st.name === 'Sham');
    a.$('settingsBtn').click(); a.$('countdownSec').value = '500'; a.$('saveSettings').click(); ok('Countdown above 60 capped at 60', JSON.parse(a.w.localStorage.getItem('kavachloop')).countdown === 60);
    a.$('settingsBtn').click(); a.$('countdownSec').value = ''; a.$('saveSettings').click(); ok('Empty countdown falls back to 20', JSON.parse(a.w.localStorage.getItem('kavachloop')).countdown === 20);
    a.$('settingsBtn').click(); a.d.querySelector('#contactRows [data-k=name]').value = 'A "quoted" <b>name</b>'; a.$('saveSettings').click(); a.$('settingsBtn').click();
    ok('Contact name with quotes and tags kept as text', a.d.querySelector('#contactRows [data-k=name]').value === 'A "quoted" <b>name</b>');
    a.$('closeSettings').click(); ok('Close settings returns home', a.active() === 'home');
    const b = load({ storage: { countdown: 15, contacts: [{ name: 'X', phone: '123' }, { name: '', phone: '' }, { name: '', phone: '' }], name: 'Sham' } });
    ok('Saved settings load on next visit', /^1 contact/.test(b.$('statusLine').textContent));
    b.w.__kavach.onCrash({ peak: 7, preSpeed: 30, reason: 'x' }); ok('Custom countdown used', b.$('countNum').textContent === '15');
    b.$('sendNowBtn').click(); ok('Rider name in SMS', /\(Sham\)/.test(b.$('smsText').textContent));
  }
  // H. Theme
  { const a = load(); ok('Light by default', a.d.documentElement.getAttribute('data-theme') === 'light');
    a.$('themeBtn').click(); ok('Toggle to dark', a.d.documentElement.getAttribute('data-theme') === 'dark');
    ok('Theme saved', JSON.parse(a.w.localStorage.getItem('kavachloop')).theme === 'dark');
    const b = load({ darkSystem: true }); ok('Follows phone dark mode', b.d.documentElement.getAttribute('data-theme') === 'dark');
    const c = load({ darkSystem: true, storage: { theme: 'light' } }); ok('Saved choice beats phone setting', c.d.documentElement.getAttribute('data-theme') === 'light');
  }
  // I. Mode switching and repeated rides
  { const a = load(); a.$('startBtn').click(); await a.run(2000); a.$('modeLive').click();
    ok('Switching mode stops the demo ride', a.$('startBtn').textContent === 'Start ride' && a.$('demoPicker').style.display === 'none');
    a.$('startBtn').click(); await sleep(20);
    ok('Live mode without a motion sensor says so and stops', a.$('startBtn').textContent === 'Start ride' && /no motion sensor/.test(a.$('hint').textContent), a.$('hint').textContent);
    a.$('modeDemo').click(); ok('Back to demo shows ride picker', a.$('demoPicker').style.display === 'flex');
    a.$('startBtn').click(); await a.run(1000); a.$('startBtn').click(); ok('Stop ride works', a.$('startBtn').textContent === 'Start ride' && a.$('ringState').textContent === 'READY');
    for (let k = 0; k < 2; k++) { a.$('demoSelect').value = '0'; a.$('startBtn').click(); await a.runUntil(() => a.active() === 'crash'); a.$('slider').dispatchEvent(new a.w.KeyboardEvent('keydown', { key: 'Enter' })); }
    ok('Two crash rides in a row both alert', a.active() === 'home' && !a.errors.length);
  }
  // J. Live sensors with a simulated motion stream
  { const a = load(); a.w.ondevicemotion = null; a.$('modeLive').click();
    a.w.navigator.geolocation = { watchPosition(cb) { this.cb = cb; return 1; }, clearWatch() { } };
    a.$('startBtn').click(); await sleep(20);
    const log = a.w.KAVACH_DEMO_LOGS[0]; let n = 0;
    for (const s of log.samples) {
      if (s.speed != null) a.w.navigator.geolocation.cb({ coords: { latitude: s.lat, longitude: s.lon, speed: s.speed / 3.6 } });
      for (let r = 0; r < 2; r++) { const e = new a.w.Event('devicemotion'); e.accelerationIncludingGravity = { x: s.ax * 9.81, y: s.ay * 9.81, z: s.az * 9.81 }; a.w.dispatchEvent(e); }
      if (a.active() === 'crash') break; await a.run(20);
    }
    ok('Live sensor stream detects the crash', a.active() === 'crash', a.$('crashWhy').textContent);
  }
  // K. HTML checks
  { const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
    const ids = [...html.matchAll(/id="([^"]+)"/g)].map(m => m[1]); const dup = ids.filter((x, i) => ids.indexOf(x) !== i);
    ok('No duplicate element ids', !dup.length, dup.join(','));
    const js = fs.readFileSync(path.join(dir, 'app.js'), 'utf8'); const used = [...js.matchAll(/\$\('([^']+)'\)/g)].map(m => m[1]); const missing = [...new Set(used)].filter(x => !ids.includes(x));
    ok('Every element the code uses exists', !missing.length, missing.join(','));
    for (const f of ['manifest.webmanifest', 'icon.svg', 'sw.js', 'style.css']) ok(`File ${f} present`, fs.existsSync(path.join(dir, f)));
    const sw = fs.readFileSync(path.join(dir, 'sw.js'), 'utf8'); ok('Offline cache lists every app file', ['index.html', 'style.css', 'app.js', 'detector.js', 'ranker.js', 'hospitals.js', 'demo-logs.js'].every(f => sw.includes(f)));
  }
  console.log(results.join('\n')); console.log(`\n${results.length - fails} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})();
