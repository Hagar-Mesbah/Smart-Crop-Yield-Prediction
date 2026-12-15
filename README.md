# Smart Crop Yield ServiceHub

**CSE362c / CSE5531, Fall 2026 · Team A**
Hagar Mohamed (234405) · Mariam Sherif (237987)

Smart Crop Yield ServiceHub (app name **CropSight AI**) is a small web service for smart agriculture.
Farmers explore a crop dataset, get an in-browser yield estimate for their growing conditions, and
submit that scenario as a prediction request. An authorised consultant reviews each saved request and
records a status and a note, which the farmer then sees.

> **Data disclaimer.** The 3,804 crop records are a small, clearly labelled **synthetic** dataset made for
> the course demonstration. Estimates are not field-validated advice. The ±8% band shown with an estimate
> is an **illustrative range**, not a statistically validated confidence interval.

## Architecture

```
Browser (public/)                        Node.js + Express (server/)                SQLite (data/servicehub.db)
─────────────────                        ───────────────────────────                ───────────────────────────
index.html, style.css                    app.js       routes + error handling       crop_records
app.js   events → state → render   HTTP  auth.js      tokens, roles (401/403)       users (scrypt-hashed passwords)
api.js   fetch wrapper (Bearer)  ──────► validation.js server-side input rules       sessions (SHA-256 token hashes)
ml.js    TensorFlow.js estimate          routes/records.js       J1                 prediction_requests
Chart.js dashboard                       routes/predictions.js   J2, J3
                                         db.js        schema + seed data
```

* **Front end:** HTML5, CSS3, vanilla JavaScript, Chart.js and TensorFlow.js. The model trains and
  predicts in the browser. Both libraries are installed by npm and served by the app, so no CDN is needed.
* **Server/API:** Node.js with Express. All input is validated on the server before anything is saved.
* **Data:** SQLite through `better-sqlite3`. The database is a file, so data survives a restart.
  On first start the server creates the tables, seeds the synthetic dataset and creates the demo accounts.

## Prerequisites

* Node.js **20, 22 or 24** (LTS) and npm
* No database server is needed (SQLite is embedded)

## Setup and run

```bash
# 1. Install dependencies
npm install
#    Newer npm versions block install scripts. If you see an install-scripts warning for better-sqlite3:
#    npm install-scripts approve better-sqlite3 && npm rebuild better-sqlite3

# 2. Create your local config and choose passwords (.env is never committed)
cp .env.example .env          # Windows PowerShell: Copy-Item .env.example .env
#    then edit .env and change the three *_PASSWORD values

# 3. Start the server
npm start
#    → Smart Crop Yield ServiceHub running at http://localhost:3000
```

Open <http://localhost:3000>. Accounts created on first start (passwords come from your `.env`):

| Username     | Role       | Can do                                                     |
|--------------|------------|------------------------------------------------------------|
| `farmer`     | farmer     | Submit prediction requests, see own requests and reviews   |
| `farmer2`    | farmer     | Same, used to show farmers cannot see each other's data    |
| `consultant` | consultant | See all requests, save a review (status + note)            |

To start again from an empty database, stop the server and delete the `data/` folder.

## Tests and evidence

```bash
npm test            # 46 automated tests: positive, negative, business-rule and security
npm run evidence    # records HTTP transcripts of J1–J3 (with a real server restart) into evidence/http/
```

**Manual testing:** follow [TESTING.md](TESTING.md) step by step (T1–T16) and save the screenshots in `evidence/manual/`.

The tests start the real Express app on a random port with a temporary SQLite file and call it over HTTP.
They check the **stored data** in SQLite, not only the status code.

| Folder               | Contents                                                                 |
|----------------------|--------------------------------------------------------------------------|
| `evidence/quality/`  | `test-output.txt`: full output of `npm test`                             |
| `evidence/http/`     | J1, J2, J3 request/response transcripts, incl. restart and SQLite row    |
| `evidence/ui/`       | Screenshots of each journey at desktop (1366 px) and mobile (390 px)     |
| `evidence/manual/`   | Screenshots from the manual tests in TESTING.md                          |
| `evidence/quality/model_crop_fix.md` | Defect found and fixed: the model ignored the crop (before/after) |
| `evidence/quality/accessibility.md`  | axe-core WCAG A/AA check and keyboard check                  |

## The three user journeys

### J1 Browse or discover
A farmer opens **Data Explorer** and filters by crop, region or year. The page calls
`GET /api/records?crop=Rice&region=North&year=2020`; the server validates the filters, queries SQLite
and returns the matching rows, which the table renders. Unknown values (e.g. `crop=Banana`) get `400`.

### J2 Create or submit
A farmer signs in, opens **Yield Predictor**, chooses a crop and six growing conditions and clicks
**Predict Yield** (TensorFlow.js runs in the browser). **Submit for Consultant Review** sends
`POST /api/predictions`. The server checks that every value is present, numeric and inside its supported
range, then saves the request with an ID and status **Pending Review** and returns `201`. Invalid input
gets `400` with a message per field, and nothing is saved.

### J3 Review or update
A consultant signs in, opens **Review Queue**, selects a request (`GET /api/predictions/:id`), chooses a
status and writes a note, and saves it (`PATCH /api/predictions/:id/review`). The farmer then sees the
updated status and note under **My Requests**. Any non-consultant gets `403`; no sign-in gets `401`.

## API

| Method | Path                            | Who                          | Success | Errors                    |
|--------|---------------------------------|------------------------------|---------|---------------------------|
| GET    | `/api/records`                  | anyone                       | 200     | 400 invalid filter        |
| GET    | `/api/records/stats`            | anyone                       | 200     |                           |
| POST   | `/api/auth/login`               | anyone                       | 200     | 400, 401, 429             |
| GET    | `/api/auth/me`                  | signed in                    | 200     | 401                       |
| POST   | `/api/auth/logout`              | signed in                    | 204     | 401                       |
| POST   | `/api/predictions`              | farmer                       | 201     | 400, 401, 403             |
| GET    | `/api/predictions[?status=]`    | farmer (own) / consultant    | 200     | 400, 401                  |
| GET    | `/api/predictions/:id`          | owner farmer / consultant    | 200     | 400, 401, 403, 404        |
| PATCH  | `/api/predictions/:id/review`   | consultant                   | 200     | 400, 401, 403, 404        |
| DELETE | `/api/predictions/:id`          | owner farmer, while pending  | 204     | 401, 403, 404, 409        |

`GET /api/records` query: `crop`, `region`, `year` (2014–2023), `limit` (1–5000, default 200), `offset`.

### Validation rules (server side)

| Field                   | Rule                                              |
|-------------------------|---------------------------------------------------|
| `crop`                  | Wheat, Maize, Rice, Soybean, Cotton or Barley     |
| `rainfall_mm`           | number, 200–1800 (so never negative)              |
| `temperature_c`         | number, 10–38                                     |
| `soil_ph`               | number, 5.0–8.5                                   |
| `fertilizer_kg_ha`      | number, 50–300                                    |
| `pesticide_kg_ha`       | number, 1–20                                      |
| `growing_days`          | number, 60–180                                    |
| `estimated_yield_kg_ha` | number, greater than 0 and at most 20000          |
| review `status`         | Approved, Needs Revision or Rejected              |
| review `note`           | required, 1–500 characters                        |

### Business rules

* A new request always starts as **Pending Review**; the owner is taken from the session, never the body.
* Only a consultant can review. A review cannot set a request back to Pending Review.
* A farmer sees only their own requests; a consultant sees all.
* A farmer may withdraw (delete) their own request only while it is still Pending Review (`409` after review).

### Security controls

* Passwords hashed with scrypt and a per-user salt; sign-in tokens are random and stored only as SHA-256 hashes; tokens expire (8 h by default) and are revoked on sign-out.
* Role checks on the server (`401` not signed in, `403` wrong role or not the owner).
* Parameterised SQL everywhere; filter values are checked against allow-lists.
* Repeated failed sign-ins are rate limited (`429`).
* JSON bodies limited to 10 KB (`413`); malformed JSON gets a controlled `400`.
* `X-Content-Type-Options`, `X-Frame-Options` and `Referrer-Policy` headers; `X-Powered-By` removed.
* The UI escapes all server text before rendering it (no stored XSS from review notes).
* No secrets in the repository: passwords live in `.env`, which `.gitignore` excludes.

## Project structure

```
server/   server.js (entry), app.js, config.js, db.js, auth.js, validation.js, dataset.js, routes/
public/   index.html, style.css, app.js, api.js, ml.js
tests/    records, predictions, review, business-rules tests + helpers.js
scripts/  http-evidence.js
evidence/ quality/, http/, ui/
```

## Out of scope

Live weather and IoT data, satellite imagery, SMS alerts, cloud model training and any claim of
field-validated accuracy (see the proposal).

Repository: <https://github.com/Hagar-Mesbah/Smart-Crop-Yield-Prediction>
