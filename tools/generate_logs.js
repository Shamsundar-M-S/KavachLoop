// Generates synthetic, seeded ride logs for testing the detector.
// These are SIMULATED signals, not recordings. See README "Results" for limits.
const fs = require('fs'); const path = require('path');
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
function gauss(r) { let u = 0, v = 0; while (!u) u = r(); v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

const START = { lat: 13.0405, lon: 80.2475 }; // Anna Salai near Teynampet, Chennai (demo start point)

function build(kind, seed, hz = 50, dur = 60) {
  const r = rng(seed); const N = dur * hz; const out = [];
  const tImpact = 25 + r() * 10;           // event time
  const cruise = 28 + r() * 17;            // km/h
  let speed = kind.startsWith('phone_drop_parked') ? 0 : cruise;
  let lat = START.lat, lon = START.lon; const heading = (10 + r() * 20) * Math.PI / 180;
  const bumps = []; for (let k = 0; k < 6; k++) bumps.push({ t: 3 + r() * (dur - 6), g: 1.4 + r() * 0.8 });
  if (kind === 'pothole') for (let k = 0; k < 3; k++) bumps.push({ t: 5 + r() * (dur - 10), g: 2.5 + r() * 1.3 });
  const lowCrash = kind === 'crash_low_speed';
  const target = lowCrash ? 10 + r() * 3 : cruise;
  for (let i = 0; i < N; i++) {
    const t = i / hz; let ax = 0, ay = 0, az = 1, vib = 0.12;
    // speed profile
    if (kind === 'phone_drop_parked') { speed = 0; vib = 0.02; }
    else if (kind === 'hard_brake') { if (t > tImpact && t < tImpact + 3) speed = Math.max(0, cruise * (1 - (t - tImpact) / 3)); else if (t >= tImpact + 3 && t < tImpact + 20) { speed = 0; vib = 0.04; } else if (t >= tImpact + 20) speed = Math.min(cruise, (t - tImpact - 20) * 6); if (t > tImpact && t < tImpact + 3) ax -= 0.6 + r() * 0.3; }
    else if (kind.startsWith('crash') || kind === 'bump_then_stop') { speed = t < tImpact ? target : 0; if (kind === 'bump_then_stop' && t >= tImpact && t < tImpact + 2) speed = target * (1 - (t - tImpact) / 2); if (t >= tImpact) vib = kind === 'bump_then_stop' ? 0.05 : 0.03; }
    else speed = cruise + 6 * Math.sin(t / 7);
    if (kind === 'crash_rider_moves' && t > tImpact + 4) vib = 0.45;   // rider picks phone up, walks
    ax += gauss(r) * vib; ay += gauss(r) * vib; az += gauss(r) * vib;
    for (const b of bumps) if (Math.abs(t - b.t) < 0.06 && speed > 3) az += (b.g - 1) * (1 - Math.abs(t - b.t) / 0.06);
    // events
    const dt = t - tImpact;
    if (kind.startsWith('crash') && dt >= 0 && dt < 1.5) {
      const peakG = lowCrash ? 2.8 + r() * 2.0 : (kind === 'crash_no_tilt' ? 3.5 + r() * 4 : 5 + r() * 4.5);
      const env = Math.exp(-dt * 4); const ph = dt * 40;
      if (dt < 0.05) { ax += peakG * 0.7; az += peakG * 0.7; } else { ax += env * 2.5 * Math.sin(ph); ay += env * 2.5 * Math.cos(ph * 0.7); }
      if (dt > 1.0 && kind !== 'crash_no_tilt') { az -= 1; ax += 1; } // phone ends on its side
    }
    if (kind.startsWith('crash') && kind !== 'crash_no_tilt' && dt >= 1.5) { az -= 1; ax += 1; }
    if (kind === 'bump_then_stop' && dt >= 0 && dt < 0.06) az += 3.6 + r() * 1.2;
    if (kind.startsWith('phone_drop') && dt >= 0 && dt < 0.06) { ax += 3 + r() * 3; az += 3 + r() * 3; }
    if (kind === 'phone_drop_riding' && dt >= 0.06 && dt < 1) { ax += gauss(r) * 0.8; }
    // gps at 1 Hz
    let sp = null;
    if (i % hz === 0) {
      sp = Math.max(0, speed + gauss(r) * 1.2);
      const d = speed / 3.6; lat += d * Math.cos(heading) / 111320; lon += d * Math.sin(heading) / (111320 * Math.cos(lat * Math.PI / 180));
    }
    const s = { t: +t.toFixed(3), ax: +ax.toFixed(3), ay: +ay.toFixed(3), az: +az.toFixed(3), speed: sp == null ? null : +sp.toFixed(1) };
    if (sp != null) { s.lat = +lat.toFixed(6); s.lon = +lon.toFixed(6); }
    out.push(s);
  }
  return { kind, seed, hz, eventTime: +tImpact.toFixed(2), samples: out };
}
const KINDS = ['normal_ride', 'pothole', 'hard_brake', 'phone_drop_parked', 'phone_drop_riding', 'bump_then_stop', 'crash', 'crash_rider_moves', 'crash_no_tilt', 'crash_low_speed'];
module.exports = { build, KINDS };
if (require.main === module) {
  const outDir = process.argv[2] || path.join(__dirname, '..', 'data', 'logs');
  fs.mkdirSync(outDir, { recursive: true });
  for (const k of KINDS) fs.writeFileSync(path.join(outDir, k + '.json'), JSON.stringify(build(k, 7)));
  console.log('wrote', KINDS.length, 'sample logs to', outDir);
}
