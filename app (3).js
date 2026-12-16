// Express application factory. Kept separate from server.js so the tests can
// start the same app against a temporary database.
const path = require('path');
const express = require('express');
const { createAuth } = require('./auth');
const recordsRouter = require('./routes/records');
const predictionsRouter = require('./routes/predictions');
const authRouter = require('./routes/auth');
const { INPUT_RANGES, REVIEW_STATUSES } = require('./validation');
const { CROPS, REGIONS, YEARS } = require('./dataset');

function createApp(db, { sessionHours = 8 } = {}) {
  const app = express();
  const auth = createAuth(db, { sessionHours });

  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer',
    });
    next();
  });
  app.use(express.json({ limit: '10kb' }));
  app.use(auth.identify);

  app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
  app.get('/api/meta', (_req, res) => res.json({ crops: CROPS, regions: REGIONS, years: YEARS, input_ranges: INPUT_RANGES, review_statuses: REVIEW_STATUSES }));
  app.use('/api/auth', authRouter(auth));
  app.use('/api/records', recordsRouter(db));
  app.use('/api/predictions', predictionsRouter(db, auth));
  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found.' }));

  // Front end and the two browser libraries (served locally, so no CDN is needed).
  const nm = path.join(__dirname, '..', 'node_modules');
  app.get('/vendor/tf.min.js', (_req, res) => res.sendFile(path.join(nm, '@tensorflow/tfjs/dist/tf.min.js')));
  app.get('/vendor/chart.umd.min.js', (_req, res) => res.sendFile(path.join(nm, 'chart.js/dist/chart.umd.js')));
  app.use(express.static(path.join(__dirname, '..', 'public')));

  // Controlled errors: malformed JSON, oversized bodies, anything unexpected.
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Request body is not valid JSON.' });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Request body is too large.' });
    console.error(err);
    res.status(500).json({ error: 'Internal server error.' });
  });

  return app;
}

module.exports = { createApp };
