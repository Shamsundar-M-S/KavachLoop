# KavachLoop

Crash detection, offline SOS and trauma-aware hospital routing for two-wheeler riders, running on any phone browser.

Road Safety Hackathon 2027, IIT Madras (CoERS). Team Winners.

**Demo video:** add the Google Drive link here
**Pitch deck:** add the Google Drive link here

---

## 1. Theme and problem

**Theme:** Emergency care that saves crash victims.

**Problem:** When a rider crashes on an Indian road, help often starts late. Nobody may see the crash, the rider may not be able to call, and when help does come the victim is often taken to the closest clinic, which may have no trauma unit, so time is lost moving them again. In 2024 India recorded 36.3 deaths for every 100 road accidents, and two-wheeler riders were 46.2% of road deaths (figures quoted on the hackathon page).

**Who and where:** two-wheeler riders aged 18 to 45 in Indian cities and highways, at any hour, and especially at night or on empty roads where nobody sees the crash.

## 2. Solution overview

KavachLoop is a phone web app (a PWA) that a rider opens before a ride.

1. It watches the phone's motion sensor and GPS and spots a crash with simple, explainable rules: a hard impact while moving, then a sudden stop, and the phone falling over (or lying still after a very hard impact).
2. It shows a full-screen alert with a 20-second countdown. The rider can slide to cancel if they are fine.
3. If nobody cancels, it prepares an SOS text message to up to three contacts with a map link to the crash spot. SMS works without mobile data.
4. It picks the nearest hospital that can treat trauma, not just the closest building called a hospital, and gives directions and a one-tap call to 108.

**Who uses it:** riders and their families. **Who deploys it:** 108 ambulance services, state trauma programmes such as Tamil Nadu's TAEI, two-wheeler makers, insurers and ride-hailing or delivery fleets, who can ship it to riders at almost no cost.

## 3. How it works

```
phone motion sensor (25 to 60 readings a second) + GPS (about 1 a second)
        |
  detector.js  ->  impact >= 4 g while moving >= 15 km/h ?
        |              then within 10 s: stopped <= 5 km/h for 3 s
        |              and (phone turned >= 35 degrees, or impact >= 6 g and phone lying still)
        v
  20 s full-screen countdown, slide to cancel
        |
  SOS screen: SMS with map link (opens the phone's SMS app, works offline), call 108
        |
  ranker.js -> trauma-capable hospitals ranked by estimated travel time
        |
  directions: live road steps from OSRM (OpenStreetMap routing) when online,
              offline estimate (direction + distance) when not
```

| File | What it does |
|---|---|
| `app/index.html`, `app/style.css`, `app/app.js` | The screens: ride ring, crash countdown, SOS timeline, route and settings. Light and dark mode. |
| `app/detector.js` | Crash rules. Runs in the browser and in Node for testing. |
| `app/ranker.js` | Ranks hospitals by estimated travel time and keeps only those with trauma care. |
| `app/hospitals.js` | Hospital list for Chennai (from `data/hospitals_chennai.csv`). |
| `app/demo-logs.js` | Four simulated rides for Demo mode. |
| `app/sw.js`, `app/manifest.webmanifest` | Lets the app install and open without internet. |
| `tools/generate_logs.js` | Makes seeded simulated ride logs. |
| `tools/evaluate.js` | Runs the detector on 500 simulated rides and writes `docs/results.md`. |
| `tools/qa_test.js` | Clicks through every screen and path of the app in a headless page (67 checks). |
| `docs/results.md` | Detector results table written by `tools/evaluate.js`. |
| `docs/VIDEO_SCRIPT.md`, `docs/TEAM_RUN_GUIDE.md` | 2-minute demo video script and a short run guide for teammates. |
| `docs/KavachLoop_Teammate_Guide.pdf` | Step-by-step guide for Windows: download, run, test and record the video. |
| `docs/KavachLoop_Idea_Submission.pdf`, `docs/KavachLoop_Pitch_Deck.pdf` | Copies of the idea document and the pitch deck. |

No server, no account and no model training. Everything runs on the phone.

## 4. Setup and run

New to this? Open `docs/KavachLoop_Teammate_Guide.pdf` for every step on Windows, from download to recording the video.

**Quick demo on a laptop (no install):**

1. Download or clone this repository.
2. Open `app/index.html` in Chrome or Edge.
3. Keep "Demo ride", pick "Crash at city speed", tick "2x speed" and press **Start ride**.
4. The crash screen appears about 19 seconds later (about 37 seconds without 2x speed). Slide to cancel, or press **Send help now**, then **Go to trauma care**.
5. Try "Speed breaker, then signal stop" and "Phone dropped while parked": both should finish with no alert after 60 seconds (30 with 2x speed).

Tip: in Chrome press F12, then the phone icon (device toolbar), to see it at phone size.

**On a phone with real sensors:** motion sensors and GPS need an https link.

- Easiest: put the repo on GitHub, turn on GitHub Pages for the repository (Settings > Pages > deploy from branch, root), then open `https://<user>.github.io/<repo>/app/` on the phone.
- To test offline caching on a laptop, run `python3 -m http.server 8000` in the repo folder and open `http://localhost:8000/app/` in the same laptop's browser. A laptop has no motion sensor, so use Demo ride there.

On the phone, open Settings (gear icon), add 1 to 3 contact numbers, switch to **Live sensors** and press Start ride.

**Run the tests (needs Node.js 18 or newer):**

```
npm install          # once: installs jsdom, used only by the QA test
npm test             # runs both checks below
npm run results      # 500 simulated rides, prints the results table (no install needed)
npm run qa           # 67 checks: every screen, button, demo ride, settings, themes, offline and online routing
```

To rebuild the sample data: `node tools/generate_logs.js` (rewrites `data/logs/`) and `node tools/make_demo_logs.js` (rewrites `app/demo-logs.js`).

## 5. Data and components

| Item | Source | Licence or cost |
|---|---|---|
| Hospital names and locations, Chennai (43) | OpenStreetMap contributors, via the Overpass API | ODbL, free |
| "Trauma care 24x7" flag | Team seed list: government medical college hospitals and major multi-speciality hospitals with 24x7 emergency. **Must be replaced by the official TAEI / 108 trauma centre list before a pilot.** | - |
| Ride sensor logs | Simulated by `tools/generate_logs.js` (seeded, repeatable). Not real recordings. | - |
| Road directions | OSRM public demo server (router.project-osrm.org) on OpenStreetMap data, only when online | Free for demos; a pilot would self-host OSRM |
| Road accident figures | Quoted from the hackathon page (MoRTH data for 2024) | - |
| Hardware | Any Android phone or iPhone with a browser | Rs 0 extra |

No third-party libraries are used in the app. Fonts fall back to the phone's system font.

## 6. Results

The detector was run on 500 simulated rides, 50 for each of 10 kinds of ride (`node tools/evaluate.js 50`):

| Scenario (simulated) | Real crash? | Runs | Alerts | Alert rate |
|---|---|---|---|---|
| Normal ride | no | 50 | 0 | 0% |
| Potholes | no | 50 | 0 | 0% |
| Hard braking to a stop | no | 50 | 0 | 0% |
| Phone dropped while parked | no | 50 | 0 | 0% |
| Phone knocked while riding | no | 50 | 0 | 0% |
| Speed breaker, then signal stop | no | 50 | 0 | 0% |
| Crash at 28 to 45 km/h | yes | 50 | 50 | 100% |
| Crash, rider picks phone up after | yes | 50 | 50 | 100% |
| Crash, phone does not turn over (in pocket) | yes | 50 | 43 | 86% |
| Fall at 10 to 13 km/h | yes | 50 | 2 | 4% |

Time from impact to the alert screen: 10 seconds, then the 20-second cancel countdown.

**Where it fails, honestly:**

- These numbers come from simulated signals, so they test the logic, not real-world accuracy. Real rides with real crashes are messier. The next step is to record real rides and staged falls with a dummy and tune the thresholds.
- Slow falls below about 15 km/h are mostly missed on purpose, to avoid alerts from dropped phones.
- If the phone stays upright and the impact is under 6 g (for example in a tight pocket), some crashes are missed.
- A web page cannot send an SMS by itself. KavachLoop opens the SMS app with the message and numbers filled in, so one tap is still needed. A native Android build can send it with no tap.
- The phone must be on and the app open during the ride. Browsers may pause sensors when the screen is locked.
- GPS can be weak under flyovers, at night in rural areas or in rain, so the map link may be off by tens of metres.
- The trauma flag is a seed list and must be checked with the state before real use.

## 7. Demo and pitch links

All files are in one Google Drive folder that anyone with the link can view: https://drive.google.com/drive/folders/1jeSvejLSHebb2QYBBkZHrlBP7O1o1JYX

- Demo video (2 minutes or less): being recorded, link to be added here
- Pitch deck: https://drive.google.com/file/d/1zMSL-J-Fym5ItB8FAM_mOfBawnhJvAJ7/view
- Idea document: https://drive.google.com/file/d/1S0KSBzwHbn08L8fIBCxpSQJrI26NWgQJ/view
- Teammate guide (download, run, test, record): https://drive.google.com/file/d/1UjX6UVgUGScVfe2Q3zyGjDs2V5--kNyD/view
- Source code: https://github.com/Shamsundar-M-S/KavachLoop

## 8. Team

Team Winners:

| Member | Role | Contributions |
|---|---|---|
| Santhoshi P | Team lead, research and impact | Problem research and road accident evidence, impact measures and pilot plan, idea document, submission |
| Santhala Guneshwari | Idea and hospital routing | Original KavachLoop idea, Chennai hospital list and trauma flag, trauma-aware ranking (`ranker.js`), feasibility and cost |
| Nishaanthan E | Crash detection and testing | Crash rules (`detector.js`), simulated ride logs, the 500-ride evaluation and the QA test script |
| Shamsundar MS | App and presentation | App screens, light and dark mode, SOS and SMS flow, README and repository, pitch deck and demo video script |

## Credits

Hospital locations: (c) OpenStreetMap contributors, ODbL. Routing: OSRM project. Accident figures: Ministry of Road Transport and Highways, as quoted by the organisers. Built for the IIT Madras CoERS Road Safety Hackathon 2027.

## Licence

MIT, see `LICENSE`.
