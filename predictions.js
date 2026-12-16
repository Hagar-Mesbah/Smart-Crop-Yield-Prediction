// J2 Create or submit and J3 Review or update:
//   POST   /api/predictions              farmer submits a scenario (saved as Pending Review)
//   GET    /api/predictions              farmer: own requests; consultant: all (optional ?status=)
//   GET    /api/predictions/:id          owner farmer or any consultant
//   PATCH  /api/predictions/:id/review   consultant only (403 for everyone else)
//   DELETE /api/predictions/:id          owner farmer may withdraw a request that is still Pending Review
const express = require('express');
const { validatePrediction, validateReview, PENDING, REVIEW_STATUSES } = require('../validation');

const SELECT = `SELECT p.*, f.display_name AS farmer_name, c.display_name AS reviewer_name
  FROM prediction_requests p
  JOIN users f ON f.id = p.farmer_id
  LEFT JOIN users c ON c.id = p.reviewed_by`;

module.exports = function predictionsRouter(db, auth) {
  const router = express.Router();
  const getById = db.prepare(`${SELECT} WHERE p.id = ?`);

  function parseId(req, res) {
    const id = Number(req.params.id);
    if (!/^\d+$/.test(req.params.id) || !Number.isSafeInteger(id) || id < 1) {
      res.status(400).json({ error: 'Prediction ID must be a positive whole number.' });
      return null;
    }
    return id;
  }

  // Farmers may only see their own requests; consultants may see all.
  function canRead(user, row) {
    return user.role === 'consultant' || row.farmer_id === user.id;
  }

  router.post('/', auth.requireRole('farmer'), (req, res) => {
    const v = validatePrediction(req.body);
    if (v.errors) return res.status(400).json({ error: 'Validation failed.', details: v.errors });
    const info = db.prepare(`INSERT INTO prediction_requests
      (farmer_id, crop, rainfall_mm, temperature_c, soil_ph, fertilizer_kg_ha, pesticide_kg_ha, growing_days,
       estimated_yield_kg_ha, status, created_at)
      VALUES (@farmer_id, @crop, @rainfall_mm, @temperature_c, @soil_ph, @fertilizer_kg_ha, @pesticide_kg_ha,
       @growing_days, @estimated_yield_kg_ha, @status, @created_at)`)
      .run({ ...v.value, farmer_id: req.user.id, status: PENDING, created_at: new Date().toISOString() });
    const row = getById.get(info.lastInsertRowid);
    res.status(201).location(`/api/predictions/${row.id}`).json(row);
  });

  router.get('/', auth.requireAuth, (req, res) => {
    const { status } = req.query;
    if (status !== undefined && ![PENDING, ...REVIEW_STATUSES].includes(status)) {
      return res.status(400).json({ error: 'Unknown status filter.' });
    }
    const where = [], params = {};
    if (req.user.role !== 'consultant') { where.push('p.farmer_id = @me'); params.me = req.user.id; }
    if (status) { where.push('p.status = @status'); params.status = status; }
    const rows = db.prepare(`${SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY p.id DESC`).all(params);
    res.json({ count: rows.length, predictions: rows });
  });

  router.get('/:id', auth.requireAuth, (req, res) => {
    const id = parseId(req, res); if (id === null) return;
    const row = getById.get(id);
    if (!row) return res.status(404).json({ error: `Prediction request ${id} was not found.` });
    if (!canRead(req.user, row)) return res.status(403).json({ error: 'You can only view your own prediction requests.' });
    res.json(row);
  });

  router.patch('/:id/review', auth.requireRole('consultant'), (req, res) => {
    const id = parseId(req, res); if (id === null) return;
    const v = validateReview(req.body);
    if (v.errors) return res.status(400).json({ error: 'Validation failed.', details: v.errors });
    const row = getById.get(id);
    if (!row) return res.status(404).json({ error: `Prediction request ${id} was not found.` });
    db.prepare(`UPDATE prediction_requests SET status = ?, review_note = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?`)
      .run(v.value.status, v.value.note, req.user.id, new Date().toISOString(), id);
    res.json(getById.get(id));
  });

  router.delete('/:id', auth.requireAuth, (req, res) => {
    const id = parseId(req, res); if (id === null) return;
    const row = getById.get(id);
    if (!row) return res.status(404).json({ error: `Prediction request ${id} was not found.` });
    if (req.user.role !== 'farmer' || row.farmer_id !== req.user.id) {
      return res.status(403).json({ error: 'Only the farmer who submitted this request can withdraw it.' });
    }
    if (row.status !== PENDING) {
      return res.status(409).json({ error: 'A request that has already been reviewed cannot be withdrawn.' });
    }
    db.prepare('DELETE FROM prediction_requests WHERE id = ?').run(id);
    res.status(204).end();
  });

  return router;
};
