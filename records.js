// J1 Browse or discover: GET /api/records and GET /api/records/stats
const express = require('express');
const { validateRecordQuery } = require('../validation');

module.exports = function recordsRouter(db) {
  const router = express.Router();

  router.get('/', (req, res) => {
    const q = validateRecordQuery(req.query);
    if (q.errors) return res.status(400).json({ error: 'Invalid filter.', details: q.errors });

    const where = [], params = {};
    for (const key of ['crop', 'region', 'year']) {
      if (q.filters[key] !== undefined) { where.push(`${key} = @${key}`); params[key] = q.filters[key]; }
    }
    const clause = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const { total } = db.prepare(`SELECT COUNT(*) AS total FROM crop_records ${clause}`).get(params);
    const records = db.prepare(`SELECT * FROM crop_records ${clause}
      ORDER BY year, crop, region, id LIMIT @limit OFFSET @offset`).all({ ...params, limit: q.limit, offset: q.offset });

    res.json({ filters: q.filters, total, count: records.length, limit: q.limit, offset: q.offset, records });
  });

  router.get('/stats', (_req, res) => {
    const overall = db.prepare('SELECT COUNT(*) AS total, ROUND(AVG(yield_kg_ha)) AS avg FROM crop_records').get();
    const by = col => db.prepare(`SELECT ${col} AS key, ROUND(AVG(yield_kg_ha)) AS avg
      FROM crop_records GROUP BY ${col} ORDER BY ${col === 'year' ? 'year' : 'avg DESC'}`).all();
    res.json({ total: overall.total, overall_avg: overall.avg, by_year: by('year'), by_crop: by('crop'), by_region: by('region') });
  });

  return router;
};
