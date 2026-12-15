# Testing guide: Smart Crop Yield ServiceHub

This guide walks you through every test, step by step. Do them in order. Each test says **what it proves**,
**what to do**, **what you should see**, and **which screenshot to save**. Save every screenshot in
`evidence/manual/` with the name given, so the report can use your own results.

You need about 60–90 minutes the first time.

---

## 0. Get ready

1. Install Node.js 20, 22 or 24 (LTS) from nodejs.org. Check it in a terminal: `node -v`
2. In the project folder, run `npm install`
   If npm prints `install-scripts ... better-sqlite3` warnings (newer npm versions block setup scripts),
   approve and build the database library, then check it:
   `npm install-scripts approve better-sqlite3`, then `npm rebuild better-sqlite3`, then
   `node -e "require('better-sqlite3')(':memory:'); console.log('sqlite ok')"` (it must print `sqlite ok`).
3. Copy `.env.example` to `.env` (Windows PowerShell: `Copy-Item .env.example .env`).
   Open `.env` and change the three passwords. Write them down: you sign in with them.
4. Start from an empty database: delete the `data/` folder if it exists.
5. Start the server: `npm start`. The terminal says `running at http://localhost:3000`.
6. Open <http://localhost:3000> in **Google Chrome**.
7. Open DevTools with **F12** and click the **Network** tab. Tick **Preserve log**.
   This is where you see each HTTP request and response (the rules ask for these, not only screenshots).

**How to read a request in the Network tab:** click the row (for example `records?crop=Rice...`).
*Headers* shows the method, URL and status code. *Payload* shows what the browser sent.
*Response* shows what the server answered.

---

## Part A: Automated tests (5 minutes)

### T1. Run the whole test suite
**Proves:** positive, negative, business-rule and security tests all pass (regression check).
1. Open a **second** terminal in the project folder (leave the server running in the first).
2. Run `npm test`
3. **Expect:** at the end, `ℹ pass 46` and `ℹ fail 0`.
4. **Screenshot:** `T1_npm_test.png` (the end of the output).

> Run `npm test` again after any change to the code. That is your regression check.

---

## Part B: The three journeys in the browser

### T2. J1 Browse records (desktop)
**Proves:** browser → `GET /api/records` → SQLite → filtered table.
1. Click **Data Explorer**. The line under the filters says `Showing 200 of 3804 records`.
2. Choose Crop **Rice**, Region **North**, Year **2020**.
3. **Expect:** only Rice / North / 2020 rows, and fewer records in the count line.
4. In Network, click the newest `records?...` row. **Expect:** status `200`, URL contains
   `crop=Rice&region=North&year=2020`, Response is a list of Rice rows.
5. **Screenshots:** `T2_J1_filtered.png` (the page) and `T2_J1_network.png` (the request with its Response).

### T3. J1 Change the filter
1. Change Year to **2021**.
2. **Expect:** the table and the count line change; Network shows a new request with `year=2021`.
3. **Screenshot:** `T3_J1_changed_filter.png`.

### T4. J1 Mobile width
**Proves:** the layout works on narrow screens.
1. In DevTools click the phone/tablet icon (**Toggle device toolbar**, Ctrl+Shift+M). Choose a 390 px phone.
2. **Expect:** the navigation wraps, the filters stack, the table scrolls sideways, nothing is cut off.
3. **Screenshot:** `T4_J1_mobile.png`. Turn the device toolbar off again.

### T5. Train the model (do it 3 times)
**Proves:** in-browser training works; the numbers in the report come from your own runs.
1. Click **Model Trainer**, then **Train Neural Network**. Wait for `Epoch 100/100` (about a minute).
2. Write down MAE, RMSE and R² in this table:

   | Run | MAE (kg/ha) | RMSE (kg/ha) | R² |
   |-----|-------------|--------------|----|
   | 1   |             |              |    |
   | 2   |             |              |    |
   | 3   |             |              |    |

3. Click **Train Neural Network** again for runs 2 and 3.
4. **Expect:** R² about 97%, MAE about 130 kg/ha. The numbers change a little on each run, because the
   model starts from random weights. That is normal and worth saying in the discussion.
5. **Screenshot:** `T5_trainer_run3.png` (after the last run, with the loss curve and the numbers visible).

### T6. Yield Predictor grades
**Proves:** the estimate depends on the crop and the conditions, and the grade follows the thresholds
(Poor < 3,000 kg/ha, Good 3,000–5,000, Excellent > 5,000).
Set the sliders, click **Predict Yield**, and take one screenshot each:

| Screenshot | Crop | Rain | Temp | pH | Fert. | Pest. | Days | Expected grade |
|---|---|---|---|---|---|---|---|---|
| `T6_poor.png` | Cotton | 300 | 36 | 5.2 | 60 | 2 | 70 | Poor |
| `T6_good.png` | Wheat | 600 | 18 | 6.5 | 180 | 10 | 120 | Good |
| `T6_excellent.png` | Maize | 900 | 24 | 6.2 | 300 | 20 | 179 | Excellent |

Also try the **same sliders with Maize and then Cotton**: the estimates must be very different.
If a grade lands just on the other side of a threshold, move one slider a little and note it.

### T7. J2 Submit a prediction request
**Proves:** form → `POST /api/predictions` → server validation → SQLite row with ID and Pending Review.
1. Click **Sign in** and sign in as `farmer` (password from your `.env`).
2. Open **Yield Predictor**, click **Predict Yield**, then **Submit for Consultant Review**.
3. **Expect:** a message like `Saved as request #1 with status Pending Review`.
4. In Network, click the `predictions` row with method **POST**. **Expect:** status `201`;
   Payload shows your crop and six values; Response shows `"id": 1` and `"status": "Pending Review"`.
5. **Screenshots:** `T7_J2_saved.png` and `T7_J2_network.png`.

### T8. J2 The server rejects bad input
**Proves:** validation happens on the server, not only in the browser (sliders can't send bad values,
so we send one directly).
1. Still signed in as `farmer`, open DevTools **Console** and paste:
   ```js
   Api.createPrediction({ crop: 'Maize', rainfall_mm: -50, temperature_c: 28, soil_ph: 6.5,
     fertilizer_kg_ha: 300, pesticide_kg_ha: 20, growing_days: 179, estimated_yield_kg_ha: 5000 })
     .catch(e => console.log(e.status, e.message, e.details))
   ```
2. **Expect:** `400 Validation failed. {rainfall_mm: 'Rainfall (mm) must be between 200 and 1800.'}`
3. Open **My Requests**: there is still only request #1 (nothing bad was saved).
4. **Screenshot:** `T8_J2_rejected.png` (the console line).

### T9. J2 Data survives a restart
**Proves:** data is stored in SQLite, not in memory.
1. In the server terminal press **Ctrl+C** to stop it. Run `npm start` again.
2. Refresh the browser, sign in as `farmer` again, open **My Requests**.
3. **Expect:** request #1 is still there, still Pending Review.
4. **Screenshot:** `T9_J2_after_restart.png` (include the terminal if you can).

### T10. J3 A farmer is not allowed to review (403)
**Proves:** the server enforces the consultant role.
1. Still signed in as `farmer`, paste in the Console:
   ```js
   Api.reviewPrediction(1, 'Approved', 'I approve my own request')
     .catch(e => console.log(e.status, e.message))
   ```
2. **Expect:** `403 Only a consultant account can do this.` Request #1 is unchanged.
3. **Screenshot:** `T10_J3_403.png`.

### T11. J3 The consultant reviews the request
**Proves:** `GET /api/predictions/:id` and `PATCH /api/predictions/:id/review` update the stored record.
1. Click **Sign out**, then sign in as `consultant`.
2. Open **Review Queue**, click request **#1**. Check the inputs and the estimate.
3. Choose status **Needs Revision**, write a note (for example
   `Fertilizer of 300 kg/ha is at the top of the range; please confirm the rate.`), and save.
4. **Expect:** `Review saved`, and the status changes in the list.
5. In Network, click the **PATCH** `review` row. **Expect:** status `200`, Response shows the new status
   and note, `reviewed_by` and `reviewed_at`.
6. **Screenshots:** `T11_J3_consultant.png` and `T11_J3_network.png`.

### T12. J3 The farmer sees the review
1. Sign out, sign in as `farmer`, open **My Requests**, click #1.
2. **Expect:** status **Needs Revision** and the consultant's note.
3. Turn on the device toolbar (390 px) and take a second screenshot.
4. **Screenshots:** `T12_J3_farmer_sees_review.png` and `T12_J3_mobile.png`.

### T13. Business rule: a reviewed request can't be withdrawn
1. Still as `farmer`, in the Console:
   ```js
   Api.deletePrediction(1).catch(e => console.log(e.status, e.message))
   ```
2. **Expect:** `409` and `A request that has already been reviewed cannot be withdrawn.`
3. **Screenshot:** `T13_business_rule_409.png`.

---

## Part C: Compatibility and accessibility

### T14. Other browsers
1. Open <http://localhost:3000> in **Firefox** and in **Microsoft Edge**.
2. Repeat T2 (filter) and T6 (one prediction) in each.
3. **Expect:** the same results; no broken layout.
4. **Screenshots:** `T14_firefox.png`, `T14_edge.png`.

### T15. Keyboard only
1. Click the address bar, then press **Tab** repeatedly. The focus moves through the navigation buttons,
   Sign in, and the page's controls, with a visible outline.
2. Sign in using only the keyboard (Tab to the fields, type, press Enter).
3. **Expect:** everything works without the mouse.
4. **Screenshot:** `T15_keyboard_focus.png` (a button with the focus outline visible).

### T16. Lighthouse accessibility score (Chrome)
1. DevTools → **Lighthouse** tab → tick only **Accessibility** → **Analyze page load**.
2. **Expect:** a high score (90+). The automated axe-core check in
   `evidence/quality/accessibility.md` found no remaining WCAG A/AA issues.
3. **Screenshot:** `T16_lighthouse.png`.

---

## When you finish
Send the `evidence/manual/` folder and your T5 table. The screenshots replace the figures in the report,
so every number in it comes from your own testing.
