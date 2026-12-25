/* Picks the best hospital for a crash victim: the one that can treat trauma and is quickest to reach,
   not just the closest building with "hospital" on it. Works fully offline. */
(function (root) {
  const ROAD_FACTOR = 1.4;   // roads are about 1.4x longer than a straight line in a city (assumption)
  const AVG_KMH = 22;        // assumed average ambulance or private-vehicle speed in city traffic (assumption)

  function haversineKm(a, b) {
    const R = 6371, toR = Math.PI / 180;
    const dLat = (b.lat - a.lat) * toR, dLon = (b.lon - a.lon) * toR;
    const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * toR) * Math.cos(b.lat * toR) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(x));
  }
  function bearingDeg(a, b) {
    const toR = Math.PI / 180, y = Math.sin((b.lon - a.lon) * toR) * Math.cos(b.lat * toR);
    const x = Math.cos(a.lat * toR) * Math.sin(b.lat * toR) - Math.sin(a.lat * toR) * Math.cos(b.lat * toR) * Math.cos((b.lon - a.lon) * toR);
    return (Math.atan2(y, x) / toR + 360) % 360;
  }
  function compass(deg) { return ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round(deg / 45) % 8]; }

  function rank(here, hospitals) {
    const list = hospitals.map(h => {
      const km = haversineKm(here, h) * ROAD_FACTOR;
      return Object.assign({}, h, { roadKm: km, minutes: km / AVG_KMH * 60, bearing: bearingDeg(here, h) });
    }).sort((a, b) => a.minutes - b.minutes);
    const nearestAny = list[0] || null;
    const trauma = list.filter(h => h.trauma);
    const best = trauma[0] || nearestAny;
    const skipped = list.filter(h => !h.trauma && best && h.minutes < best.minutes);
    return { best, nearestAny, skipped, traumaOptions: trauma.slice(0, 3), all: list };
  }
  function offlineDirections(here, h) {
    return [
      { text: `Head ${compass(h.bearing)} towards ${h.name}`, detail: `About ${h.roadKm.toFixed(1)} km by road (estimate, no internet)` },
      { text: 'Ask any bystander or the 108 crew for the quickest road', detail: 'Live turn-by-turn steps load when the phone has internet' },
      { text: 'Arrive at the emergency / casualty entrance', detail: h.name }
    ];
  }
  const api = { rank, haversineKm, bearingDeg, compass, offlineDirections, ROAD_FACTOR, AVG_KMH };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.KavachRanker = api;
})(typeof window !== 'undefined' ? window : globalThis);
