/* KavachLoop app: screens, demo replay, live sensors, countdown, SMS and trauma routing. */
(function () {
  const $ = id => document.getElementById(id);
  const store = {
    get() { try { return JSON.parse(localStorage.getItem('kavachloop') || '{}'); } catch (e) { return {}; } },
    set(v) { localStorage.setItem('kavachloop', JSON.stringify(v)); }
  };
  const defaults = { name: '', contacts: [{ name: '', phone: '' }, { name: '', phone: '' }, { name: '', phone: '' }], countdown: 20, theme: null };
  let cfg = Object.assign({}, defaults, store.get());

  // ---------- theme ----------
  function applyTheme() {
    const dark = cfg.theme ? cfg.theme === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
  }
  $('themeBtn').onclick = () => { const cur = document.documentElement.getAttribute('data-theme'); cfg.theme = cur === 'dark' ? 'light' : 'dark'; store.set(cfg); applyTheme(); };
  applyTheme();

  // ---------- screens ----------
  function show(id) { document.querySelectorAll('.screen').forEach(s => s.classList.toggle('active', s.id === id)); window.scrollTo(0, 0); }

  // ---------- state ----------
  let beepCtx = null;
  let mode = 'demo', running = false, stream = null, replayTimer = null, lastFix = null, crashEvent = null, countdownTimer = null, sparkData = [];
  const ringFg = $('ringFg'), CIRC = 703.7;

  function setRing(state, speed, g) {
    const label = { ready: 'READY', on: 'PROTECTED', check: 'CHECKING', paused: 'PAUSED' }[state];
    $('ringState').textContent = label; $('ringState').className = 'ring-state ' + (state === 'on' ? 'on' : state === 'check' ? 'check' : '');
    ringFg.setAttribute('class', 'ring-fg ' + (state === 'on' ? 'on' : state === 'check' ? 'check' : ''));
    ringFg.style.strokeDashoffset = 0;
    if (speed != null) $('ringSpeed').textContent = Math.round(speed);
    if (g != null) $('ringG').textContent = g.toFixed(1) + ' g';
  }

  function drawSpark() {
    const c = $('spark'), x = c.getContext('2d'), w = c.width, h = c.height;
    x.clearRect(0, 0, w, h);
    const css = getComputedStyle(document.documentElement);
    x.strokeStyle = css.getPropertyValue('--line'); x.lineWidth = 1;
    const y4 = h - (4 / 8) * h; x.setLineDash([6, 6]); x.beginPath(); x.moveTo(0, y4); x.lineTo(w, y4); x.stroke(); x.setLineDash([]);
    x.fillStyle = css.getPropertyValue('--sub'); x.font = '20px sans-serif'; x.fillText('4 g impact line', 8, y4 - 6);
    x.strokeStyle = css.getPropertyValue('--pri'); x.lineWidth = 3; x.beginPath();
    sparkData.forEach((g, i) => { const px = i / 150 * w, py = h - Math.min(g, 8) / 8 * h; i ? x.lineTo(px, py) : x.moveTo(px, py); });
    x.stroke();
  }

  function contactsReady() { return cfg.contacts.filter(c => c.phone && c.phone.trim()).length; }
  function updateStatus() {
    const n = contactsReady();
    $('statusLine').textContent = (n ? `${n} contact${n > 1 ? 's' : ''}` : 'No contacts yet (add in settings)') + '. SMS ready. Works without internet.';
  }

  // ---------- detector wiring ----------
  function newStream() {
    let checking = false;
    return KavachDetector.createStream({}, ev => onCrash(ev), cand => { checking = false; if (!cand.crash) setRing('on'); });
  }
  function onSample(s) {
    const g = KavachDetector.magnitude(s);
    sparkData.push(g); if (sparkData.length > 150) sparkData.shift();
    if (s.lat != null) lastFix = { lat: s.lat, lon: s.lon, t: Date.now() };
    const checking = g >= KavachDetector.DEFAULTS.impactG;
    setRing(checking ? 'check' : ($('ringState').textContent === 'CHECKING' && !checking ? 'check' : 'on'), s.speed, g);
    stream.push(s);
  }

  // ---------- demo replay ----------
  const logs = window.KAVACH_DEMO_LOGS || [];
  logs.forEach((l, i) => { const o = document.createElement('option'); o.value = i; o.textContent = l.label; $('demoSelect').appendChild(o); });

  function startDemo() {
    const log = logs[+$('demoSelect').value]; if (!log) return;
    const speedUp = $('fastChk').checked ? 2 : 1;
    let i = 0; const t0 = performance.now(); stream = newStream(); sparkData = [];
    let shownSpeed = 0;
    replayTimer = setInterval(() => {
      const tNow = (performance.now() - t0) / 1000 * speedUp;
      while (i < log.samples.length && log.samples[i].t <= tNow) {
        const s = Object.assign({}, log.samples[i]);
        if (s.speed != null) shownSpeed = s.speed; else s.speed = null;
        onSample(s); $('ringSpeed').textContent = Math.round(shownSpeed); i++;
        if (!running) return;
      }
      drawSpark();
      if (i >= log.samples.length) { stopRide(); $('hint').textContent = 'Demo ride finished: ' + (log.result === 'alert' ? 'crash alert shown.' : 'no crash, so no alert. That is correct.'); }
    }, 40);
  }

  // ---------- live sensors ----------
  let motionHandler = null, geoWatch = null, liveT0 = 0, liveSpeed = null;
  async function startLive() {
    if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') {
      try { const r = await DeviceMotionEvent.requestPermission(); if (r !== 'granted') throw new Error('denied'); } catch (e) { alertHint('Motion sensor permission was not given.'); return false; }
    }
    if (!('ondevicemotion' in window)) { alertHint('This device has no motion sensor. Use Demo ride instead.'); return false; }
    stream = newStream(); sparkData = []; liveT0 = performance.now();
    if (navigator.geolocation) {
      geoWatch = navigator.geolocation.watchPosition(p => {
        let sp = p.coords.speed != null ? p.coords.speed * 3.6 : null;
        if (sp == null && lastFix) { const km = KavachRanker.haversineKm(lastFix, { lat: p.coords.latitude, lon: p.coords.longitude }); const dt = (Date.now() - lastFix.t) / 3600000; if (dt > 0) sp = km / dt; }
        liveSpeed = sp; lastFix = { lat: p.coords.latitude, lon: p.coords.longitude, t: Date.now() };
      }, () => alertHint('Location is off. Alerts will still work, but without a map link.'), { enableHighAccuracy: true, maximumAge: 1000 });
    }
    let n = 0;
    motionHandler = e => {
      const a = e.accelerationIncludingGravity; if (!a || a.x == null) return;
      const s = { t: (performance.now() - liveT0) / 1000, ax: a.x / 9.81, ay: a.y / 9.81, az: a.z / 9.81, speed: (n++ % 25 === 0) ? liveSpeed : null };
      onSample(s); if (n % 5 === 0) drawSpark();
    };
    window.addEventListener('devicemotion', motionHandler);
    return true;
  }
  function alertHint(t) { $('hint').textContent = t; }

  // ---------- ride control ----------
  let wakeLock = null;
  async function startRide() {
    try { beepCtx = beepCtx || new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { }
    try { if (navigator.wakeLock) navigator.wakeLock.request('screen').then(l => { wakeLock = l; }).catch(() => { }); } catch (e) { }
    running = true; $('startBtn').textContent = 'Stop ride'; $('hint').textContent = mode === 'demo' ? 'Replaying: ' + logs[+$('demoSelect').value].label : 'Watching this phone\u2019s sensors. Keep it in a pocket or mount.';
    setRing('on', 0, 1);
    if (mode === 'demo') startDemo(); else if (!(await startLive())) stopRide();
  }
  function stopRide() {
    if (wakeLock) { wakeLock.release().catch(() => { }); wakeLock = null; }
    running = false; $('startBtn').textContent = 'Start ride';
    clearInterval(replayTimer); replayTimer = null;
    if (motionHandler) window.removeEventListener('devicemotion', motionHandler); motionHandler = null;
    if (geoWatch != null) navigator.geolocation.clearWatch(geoWatch); geoWatch = null;
    setRing('ready');
  }
  $('startBtn').onclick = () => running ? stopRide() : startRide();
  $('modeDemo').onclick = () => { if (running) stopRide(); mode = 'demo'; $('modeDemo').classList.add('active'); $('modeLive').classList.remove('active'); $('demoPicker').style.display = 'flex'; $('hint').textContent = 'Demo ride replays a simulated ride with sensor data.'; };
  $('modeLive').onclick = () => { if (running) stopRide(); mode = 'live'; $('modeLive').classList.add('active'); $('modeDemo').classList.remove('active'); $('demoPicker').style.display = 'none'; $('hint').textContent = 'Uses this phone\u2019s motion sensor and GPS. Needs an https link (see README).'; };

  // ---------- crash flow ----------
  function beep() {
    try { beepCtx = beepCtx || new (window.AudioContext || window.webkitAudioContext)(); const o = beepCtx.createOscillator(), g = beepCtx.createGain(); o.frequency.value = 880; g.gain.value = 0.15; o.connect(g); g.connect(beepCtx.destination); o.start(); o.stop(beepCtx.currentTime + 0.15); } catch (e) { }
    if (navigator.vibrate) navigator.vibrate(200);
  }
  function secText(n) { return n > 0 ? `SOS goes out in ${n} second${n === 1 ? '' : 's'}` : 'Sending SOS'; }
  function onCrash(ev) {
    stopRide(); crashEvent = Object.assign({ at: new Date(), where: lastFix }, ev);
    let left = +cfg.countdown || 20;
    $('countNum').textContent = left; $('countText').textContent = secText(left);
    $('crashWhy').textContent = ev.reason;
    resetKnob(); show('crash'); beep();
    countdownTimer = setInterval(() => {
      left--; $('countNum').textContent = left; $('countText').textContent = secText(left); beep();
      if (left <= 0) { clearInterval(countdownTimer); sendSOS(false); }
    }, 1000);
  }
  function cancelCrash() { clearInterval(countdownTimer); crashEvent = null; show('home'); $('hint').textContent = 'Alert cancelled. Glad you are okay.'; }
  $('sendNowBtn').onclick = () => { clearInterval(countdownTimer); sendSOS(true); };

  // slide to cancel
  const slider = $('slider'), knob = $('knob'); let drag = null;
  function resetKnob() { knob.style.left = '6px'; slider.setAttribute('aria-valuenow', 0); }
  // Drag starts anywhere on the track, so a press just beside the knob still works.
  function knobMax() { return slider.clientWidth - knob.clientWidth - 6; }
  slider.addEventListener('pointerdown', e => {
    e.preventDefault(); drag = { x: e.clientX, start: knob.offsetLeft, id: e.pointerId };
    try { slider.setPointerCapture(e.pointerId); } catch (_) {}
  });
  slider.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return; const max = knobMax();
    const nx = Math.max(6, Math.min(max, drag.start + e.clientX - drag.x)); knob.style.left = nx + 'px';
    slider.setAttribute('aria-valuenow', Math.round((nx - 6) / (max - 6) * 100));
  });
  function endDrag(e) {
    if (!drag || (e && e.pointerId !== drag.id)) return;
    const done = e && e.type === 'pointerup' && knob.offsetLeft >= knobMax() - 8; drag = null;
    if (done) { setTimeout(cancelCrash, 0); } else resetKnob();
  }
  slider.addEventListener('pointerup', endDrag);
  slider.addEventListener('pointercancel', endDrag);
  slider.addEventListener('lostpointercapture', e => { if (drag && e.pointerId === drag.id) endDrag(e); });
  slider.addEventListener('click', e => e.stopPropagation());
  slider.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') cancelCrash(); });

  // ---------- SOS ----------
  let ranked = null; const MAX_KM = 60;
  function fmtTime(d) { return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); }
  function buildSms() {
    const w = crashEvent.where; const b = ranked && ranked.best;
    const lines = ['KavachLoop SOS: possible road crash' + (cfg.name ? ' (' + cfg.name + ')' : '') + '.'];
    if (w) lines.push(`Location: https://maps.google.com/?q=${w.lat.toFixed(5)},${w.lon.toFixed(5)}`);
    lines.push('Time: ' + fmtTime(crashEvent.at));
    if (b && !ranked.far) lines.push(`Nearest trauma care: ${b.name}, about ${b.roadKm.toFixed(1)} km`);
    lines.push('Please call me or 108.');
    return lines.join('\n');
  }
  function smsHref(body) {
    const nums = cfg.contacts.map(c => (c.phone || '').replace(/[^\d+]/g, '')).filter(Boolean);
    return 'sms:' + nums.join(',') + '?&body=' + encodeURIComponent(body);
  }
  function sendSOS(manual) {
    const w = crashEvent.where;
    ranked = w ? KavachRanker.rank(w, window.KAVACH_HOSPITALS) : null;
    if (ranked && ranked.best && ranked.best.roadKm > MAX_KM) ranked.far = true;
    $('toRouteBtn').style.display = ranked && !ranked.far ? '' : 'none';
    $('noRoute').textContent = !w ? 'No location yet, so no hospital could be picked. Call 108.' : (ranked && ranked.far ? `No trauma hospital in our list within ${MAX_KM} km. Call 108 for the nearest one.` : '');
    const body = buildSms(); $('smsText').textContent = body;
    const href = smsHref(body); $('smsBtn').href = href;
    const n = contactsReady();
    const steps = [
      ['done', 'Crash detected', `${fmtTime(crashEvent.at)}, impact ${crashEvent.peak.toFixed(1)} g at ${Math.round(crashEvent.preSpeed)} km/h`],
      ['done', manual ? 'Help requested' : `No cancel in ${cfg.countdown} s`, manual ? 'Rider pressed Send help now' : 'Rider did not respond'],
      [n ? 'done' : 'now', n ? `SMS ready for ${n} contact${n > 1 ? 's' : ''}` : 'Add contacts in settings', n ? 'With a map link to this spot. Works without internet' : 'No numbers saved yet'],
      ['now', 'Call 108', 'Tap the red button below'],
      ranked && !ranked.far ? ['done', 'Trauma hospital picked', `${ranked.best.name}, about ${ranked.best.roadKm.toFixed(1)} km`] : ['now', ranked ? 'No listed trauma hospital nearby' : 'No location yet', ranked ? 'Ask 108 for the nearest trauma centre' : 'Turn on location for a map link']
    ];
    $('timeline').innerHTML = steps.map(([st, a, b]) => `<li><span class="dot ${st}">${st === 'done' ? '✓' : ''}</span><div class="tl-title">${a}</div><div class="tl-detail">${b}</div></li>`).join('');
    show('sos');
    // On a phone, open the SMS app straight away with everything filled in.
    if (n && /Android|iPhone|iPad/i.test(navigator.userAgent)) setTimeout(() => { location.href = href; }, 600);
  }
  $('imOkBtn').onclick = () => { crashEvent = null; show('home'); $('hint').textContent = 'Alert ended.'; };

  // ---------- route ----------
  const ARROWS = { left: '←', right: '→', 'slight left': '↖', 'slight right': '↗', 'sharp left': '↙', 'sharp right': '↘', straight: '↑', uturn: '↶' };
  function renderSteps(list, src) {
    const first = list[0];
    $('nextStep').innerHTML = `<div class="arrow">${first.arrow || '↑'}</div><div><div class="ns-main">${first.text}</div><div class="ns-sub">${first.detail || ''}</div></div>`;
    $('steps').innerHTML = list.slice(1, 6).map(s => `<li><div class="s1">${s.text}</div><div class="s2">${s.detail || ''}</div></li>`).join('');
    $('routeSource').textContent = src;
  }
  async function loadRoute() {
    const w = crashEvent && crashEvent.where; if (!w || !ranked || ranked.far) return;
    const b = ranked.best;
    $('bestName').textContent = b.name;
    $('bestEta').textContent = `${b.roadKm.toFixed(1)} km, about ${Math.round(b.minutes)} min`;
    $('skipped').textContent = ranked.skipped.length ? `Skipped ${ranked.skipped.length} closer hospital${ranked.skipped.length > 1 ? 's' : ''} with no trauma unit, e.g. ${ranked.nearestAny.name} (${ranked.nearestAny.roadKm.toFixed(1)} km)` : '';
    $('mapsBtn').href = `https://www.google.com/maps/dir/?api=1&origin=${w.lat},${w.lon}&destination=${b.lat},${b.lon}&travelmode=driving`;
    const shareText = `Crash patient at https://maps.google.com/?q=${w.lat.toFixed(5)},${w.lon.toFixed(5)} going to ${b.name}.`;
    $('shareBtn').href = 'sms:?&body=' + encodeURIComponent(shareText);
    $('shareBtn').onclick = e => { if (navigator.share) { e.preventDefault(); navigator.share({ text: shareText }).catch(() => { }); } };
    const icon = d => d >= 22.5 && d < 67.5 ? '↗' : d < 112.5 ? '→' : d < 157.5 ? '↘' : d < 202.5 ? '↓' : d < 247.5 ? '↙' : d < 292.5 ? '←' : d < 337.5 ? '↖' : '↑';
    const off = KavachRanker.offlineDirections(w, b); off[0].arrow = icon(b.bearing);
    renderSteps(off, 'Offline estimate from straight-line distance. Trying live road steps...');
    if (!navigator.onLine) { $('routeSource').textContent = 'No internet: showing offline estimate. Distances are approximate.'; return; }
    try {
      const ctrl = new AbortController(); setTimeout(() => ctrl.abort(), 6000);
      const r = await fetch(`https://router.project-osrm.org/route/v1/driving/${w.lon},${w.lat};${b.lon},${b.lat}?steps=true&overview=false`, { signal: ctrl.signal });
      const j = await r.json(); const leg = j.routes[0].legs[0];
      const km = j.routes[0].distance / 1000, mins = Math.max(j.routes[0].duration / 60, km / KavachRanker.AVG_KMH * 60);
      $('bestEta').textContent = `${km.toFixed(1)} km, about ${Math.round(mins)} min`;
      const fmt = d => Math.round(d / 10) * 10 < 1000 ? Math.round(d / 10) * 10 + ' m' : (d / 1000).toFixed(1) + ' km';
      const merged = [];
      for (const st of leg.steps) {
        const last = merged[merged.length - 1], type = st.maneuver.type, mod = st.maneuver.modifier || 'straight';
        const turning = mod.includes('left') || mod.includes('right');
        if (last && type !== 'arrive' && !turning && st.name && st.name === last.name) { last.distance += st.distance; continue; }
        merged.push({ type, mod, turning, name: st.name, distance: st.distance });
      }
      const steps = merged.map(m => {
        const verb = m.type === 'arrive' ? 'Arrive at the hospital' : m.type === 'depart' ? 'Start' : m.turning ? 'Turn ' + m.mod : 'Continue';
        const arrow = m.type === 'arrive' ? '⚑' : m.type === 'depart' ? '↑' : (ARROWS[m.mod] || '↑');
        return { arrow, text: m.type === 'arrive' ? verb : `${verb}${m.name ? ' on ' + m.name : ''}`, detail: m.type === 'arrive' ? b.name : `Go ${fmt(m.distance)}` };
      });
      if (steps.length) renderSteps(steps, 'Live road steps from OpenStreetMap routing (OSRM).');
    } catch (e) { $('routeSource').textContent = 'Live steps not available: showing offline estimate.'; }
  }
  $('toRouteBtn').onclick = () => { show('route'); loadRoute(); };
  $('backBtn').onclick = () => show('sos');
  $('homeBtn').onclick = () => { crashEvent = null; show('home'); $('hint').textContent = 'Alert ended. Press Start ride to ride again.'; };

  // ---------- settings ----------
  function renderSettings() {
    $('riderName').value = cfg.name || ''; $('countdownSec').value = cfg.countdown;
    $('contactRows').innerHTML = cfg.contacts.map((c, i) => `<div class="contact"><input data-i="${i}" data-k="name" placeholder="Name" value="${(c.name || '').replace(/"/g, '&quot;')}"><input data-i="${i}" data-k="phone" type="tel" placeholder="Phone number" value="${(c.phone || '').replace(/"/g, '&quot;')}"></div>`).join('');
  }
  $('settingsBtn').onclick = () => { renderSettings(); show('settings'); };
  $('closeSettings').onclick = () => show('home');
  $('saveSettings').onclick = () => {
    cfg.name = $('riderName').value.trim();
    cfg.countdown = Math.max(10, Math.min(60, +$('countdownSec').value || 20));
    document.querySelectorAll('#contactRows input').forEach(inp => { cfg.contacts[+inp.dataset.i][inp.dataset.k] = inp.value.trim(); });
    store.set(cfg); updateStatus(); show('home');
  };

  updateStatus(); setRing('ready', 0, 1); drawSpark();
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => { });
  // test hook for automated checks
  window.__kavach = { onCrash, show, sendSOS: () => sendSOS(true), get state() { return { mode, running, crashEvent }; } };
})();
