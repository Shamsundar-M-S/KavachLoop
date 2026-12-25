/* KavachLoop crash detector: simple, explainable rules on phone sensor data.
   Works in the browser (window.KavachDetector) and in Node (module.exports). */
(function (root) {
  const DEFAULTS = {
    impactG: 4.0,          // peak acceleration (in g) that counts as a hard impact
    severeImpactG: 6.0,    // impact this hard needs less confirmation
    minPreSpeedKmh: 15,    // rider must have been moving at least this fast before impact
    preWindowS: 5,         // look back this many seconds for pre-impact speed
    confirmWindowS: 10,    // after impact, look this far ahead for a stop
    stopSpeedKmh: 5,       // "stopped" means speed at or below this
    stopHoldS: 3,          // and staying stopped this long
    stillStdG: 0.25,       // phone lying still: low spread in acceleration
    stillHoldS: 3,
    tiltDeg: 35            // phone ended up turned this much (fell over) compared with before
  };

  function listJoin(a) { return a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]; }
  function mag(s) { return Math.sqrt(s.ax * s.ax + s.ay * s.ay + s.az * s.az); }

  function std(arr) {
    if (!arr.length) return 0;
    const m = arr.reduce((a, b) => a + b, 0) / arr.length;
    return Math.sqrt(arr.reduce((a, b) => a + (b - m) * (b - m), 0) / arr.length);
  }

  // samples: [{t (s), ax, ay, az (g, including gravity), speed (km/h or null)}]
  function speedAt(samples, i) {
    for (let k = i; k >= 0; k--) if (samples[k].speed != null) return samples[k].speed;
    return null;
  }

  function maxSpeedBetween(samples, t0, t1) {
    let m = null;
    for (const s of samples) if (s.t >= t0 && s.t <= t1 && s.speed != null) m = m == null ? s.speed : Math.max(m, s.speed);
    return m;
  }

  function meanVec(samples, t0, t1) {
    let n = 0, x = 0, y = 0, z = 0;
    for (const q of samples) if (q.t >= t0 && q.t <= t1) { x += q.ax; y += q.ay; z += q.az; n++; }
    return n ? [x / n, y / n, z / n] : null;
  }
  // angle between the gravity direction before the impact and at the end of the confirm window
  function tiltBetween(samples, t, p) {
    const a = meanVec(samples, t - 2, t - 0.5), b = meanVec(samples, t + p.confirmWindowS - 1.5, t + p.confirmWindowS);
    if (!a || !b) return null;
    const dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const na = Math.hypot(...a), nb = Math.hypot(...b);
    if (!na || !nb) return null;
    return Math.acos(Math.max(-1, Math.min(1, dot / (na * nb)))) * 180 / Math.PI;
  }

  // Evaluate one impact candidate at index i once data up to t_i + confirmWindowS is available.
  function evaluateCandidate(samples, i, p) {
    const s = samples[i];
    const peak = mag(s);
    const pre = maxSpeedBetween(samples, s.t - p.preWindowS, s.t);
    const reasons = [];
    if (pre == null || pre < p.minPreSpeedKmh) {
      return { crash: false, t: s.t, peak, preSpeed: pre, reason: 'Not moving fast enough before the impact (likely a dropped phone)' };
    }
    // look for a held stop after the impact
    let stopStart = null, stopped = false, stillStart = null, still = false;
    const after = samples.filter(x => x.t > s.t + 0.5 && x.t <= s.t + p.confirmWindowS);
    for (let k = 0; k < after.length; k++) {
      const x = after[k];
      if (x.speed != null) {
        if (x.speed <= p.stopSpeedKmh) { if (stopStart == null) stopStart = x.t; if (x.t - stopStart >= p.stopHoldS) stopped = true; }
        else stopStart = null;
      }
      const win = after.filter(y => y.t > x.t - p.stillHoldS && y.t <= x.t).map(mag);
      if (x.t - after[0].t >= p.stillHoldS && std(win) < p.stillStdG) still = true;
    }
    const tilt = tiltBetween(samples, s.t, p);
    const tilted = tilt != null && tilt >= p.tiltDeg;
    if (stopped) reasons.push('a sudden stop');
    if (tilted) reasons.push(`the phone turning ${tilt.toFixed(0)} degrees`);
    if (still) reasons.push('the phone lying still');
    const crash = stopped && (tilted || (still && peak >= p.severeImpactG));
    return {
      crash, t: s.t, peak, preSpeed: pre, tilt,
      reason: crash ? `Hard impact of ${peak.toFixed(1)} g at ${pre.toFixed(0)} km/h, then ${listJoin(reasons)}`
                    : (stopped ? 'Stopped after a bump, phone still upright (likely a speed breaker or signal stop)' : 'Kept moving after the bump (pothole or phone knock)')
    };
  }

  // Offline analysis of a full log. Returns the first crash event or null, plus all candidates.
  function analyse(samples, opts) {
    const p = Object.assign({}, DEFAULTS, opts || {});
    const candidates = [];
    let skipUntil = -1;
    for (let i = 0; i < samples.length; i++) {
      if (samples[i].t < skipUntil) continue;
      if (mag(samples[i]) >= p.impactG) {
        // take the local peak within 0.3 s
        let j = i;
        for (let k = i; k < samples.length && samples[k].t <= samples[i].t + 0.3; k++) if (mag(samples[k]) > mag(samples[j])) j = k;
        const r = evaluateCandidate(samples, j, p);
        candidates.push(r);
        if (r.crash) return { crash: r, candidates };
        skipUntil = samples[j].t + 2;
      }
    }
    return { crash: null, candidates };
  }

  // Streaming detector for live sensors and replay. push() each sample; onCrash fires once.
  function createStream(opts, onCrash, onCandidate) {
    const p = Object.assign({}, DEFAULTS, opts || {});
    const buf = [];
    let pending = null, fired = false, skipUntil = -1;
    return {
      push(s) {
        buf.push(s);
        while (buf.length && buf[0].t < s.t - (p.preWindowS + p.confirmWindowS + 2)) buf.shift();
        if (fired) return;
        const g = mag(s);
        if (!pending && s.t >= skipUntil && g >= p.impactG) pending = { t: s.t };
        if (pending && s.t <= pending.t + 0.3 && g > (pending.peak || 0)) { pending.peak = g; pending.tp = s.t; }
        if (pending && s.t >= pending.tp + p.confirmWindowS) {
          const idx = buf.findIndex(x => x.t === pending.tp);
          const r = evaluateCandidate(buf, idx, p);
          if (onCandidate) onCandidate(r);
          if (r.crash) { fired = true; onCrash && onCrash(r); }
          skipUntil = pending.tp + 2; pending = null;
        }
      },
      reset() { buf.length = 0; pending = null; fired = false; skipUntil = -1; },
      get params() { return p; }
    };
  }

  const api = { DEFAULTS, analyse, createStream, magnitude: mag };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.KavachDetector = api;
})(typeof window !== 'undefined' ? window : globalThis);
