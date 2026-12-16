# Manual test evidence

Screenshots from the manual tests in `TESTING.md` (T1 to T16), taken on a team member's Windows laptop
on 14 and 15 December 2026 (Google Chrome, plus Microsoft Edge for T14). File names start with the test
number. `results.md` holds the numbers recorded during T5, T6 and T14.

| Test | Result |
|------|--------|
| T1 `npm test` | 46 passing, 0 failures |
| T2, T3 J1 filters | `GET /api/records` 200 OK; Rice, North, 2020 = 11 records; 2021 = 12 records |
| T4 J1 phone width | layout adapts, nothing cut off |
| T5 training (3 runs) | R² 96.9%, 97.6%, 97.0% (mean 97.2%) |
| T6 grades | Poor 849, Good 3,469, Excellent 7,169 kg/ha; same inputs as Cotton 1,995 |
| T7 J2 submit | `POST /api/predictions` 201 Created, Pending Review |
| T8 invalid input | 400 Validation failed (rainfall), nothing saved |
| T9 restart | requests still there after a server restart |
| T10 farmer review | 403 Only a consultant account can do this |
| T11 consultant review | `PATCH .../review` 200 OK, status and note stored |
| T12 farmer sees review | pass after fixing a stale review panel (see `T12_stale_panel_bug_*`) |
| T13 withdraw after review | 409 Conflict |
| T14 Microsoft Edge | same results, training R² 97.7% |
| T15 keyboard only | visible focus, pages open with Tab and Enter |
| T16 Lighthouse accessibility | 100 |
