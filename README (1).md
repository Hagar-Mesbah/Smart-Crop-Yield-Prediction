# Evidence

* `quality/test-output.txt`: `npm test` output (46 passing tests: J1, J2, J3, persistence, business rules, security).
* `http/J1_browse_records.txt`, `http/J2_submit_prediction.txt`, `http/J3_consultant_review.txt`:
  request/response transcripts from `npm run evidence`, run against the real server process. J2 stops and
  restarts the server, then reads the same request back. J3 ends with the stored SQLite row.
* `ui/`: screenshots captured in headless Chrome.
  01 dashboard · 02–03 J1 Explorer before/after filter · 04 J1 at 390 px mobile width ·
  05 model trained · 06 J2 submitted (ID + Pending Review) · 07 farmer views pending request ·
  08 consultant opens request · 09 consultant saves review · 10 farmer sees review · 11 same at mobile width.
  During the UI run, a farmer's PATCH from the browser returned `403 Only a consultant account can do this.`
  The only browser console error was that intended 403.
