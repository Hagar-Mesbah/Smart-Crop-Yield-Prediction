// Server-side validation rules. The browser also limits its sliders, but the
// server never trusts the client: every value is checked again here.
const { CROPS, REGIONS, YEARS } = require('./dataset');

// Supported ranges = the ranges covered by the synthetic dataset.
const INPUT_RANGES = {
  rainfall_mm:      { label: 'Rainfall (mm)',       min: 200, max: 1800 },
  temperature_c:    { label: 'Temperature (°C)',    min: 10,  max: 38 },
  soil_ph:          { label: 'Soil pH',             min: 5.0, max: 8.5 },
  fertilizer_kg_ha: { label: 'Fertilizer (kg/ha)',  min: 50,  max: 300 },
  pesticide_kg_ha:  { label: 'Pesticide (kg/ha)',   min: 1,   max: 20 },
  growing_days:     { label: 'Growing days',        min: 60,  max: 180 },
};
const ESTIMATE_RANGE = { min: 0, max: 20000 };

const REVIEW_STATUSES = ['Approved', 'Needs Revision', 'Rejected'];
const PENDING = 'Pending Review';
const NOTE_MAX = 500;

// Strict number parsing: rejects '', null, booleans, arrays and strings like '12abc'.
function toNumber(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : NaN;
  if (typeof v === 'string' && v.trim() !== '' && /^-?\d+(\.\d+)?$/.test(v.trim())) return Number(v);
  return NaN;
}

function validatePrediction(body) {
  const errors = {};
  const value = {};
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { errors: { body: 'Request body must be a JSON object.' } };
  }

  if (body.crop === undefined || body.crop === null || body.crop === '') errors.crop = 'Crop is required.';
  else if (!CROPS.includes(body.crop)) errors.crop = `Crop must be one of: ${CROPS.join(', ')}.`;
  else value.crop = body.crop;

  for (const [key, r] of Object.entries(INPUT_RANGES)) {
    const raw = body[key];
    if (raw === undefined || raw === null || raw === '') { errors[key] = `${r.label} is required.`; continue; }
    const n = toNumber(raw);
    if (Number.isNaN(n)) { errors[key] = `${r.label} must be a number.`; continue; }
    if (n < r.min || n > r.max) { errors[key] = `${r.label} must be between ${r.min} and ${r.max}.`; continue; }
    value[key] = n;
  }

  const est = body.estimated_yield_kg_ha;
  if (est === undefined || est === null || est === '') errors.estimated_yield_kg_ha = 'Estimated yield is required.';
  else {
    const n = toNumber(est);
    if (Number.isNaN(n)) errors.estimated_yield_kg_ha = 'Estimated yield must be a number.';
    else if (n <= ESTIMATE_RANGE.min || n > ESTIMATE_RANGE.max) errors.estimated_yield_kg_ha = `Estimated yield must be greater than ${ESTIMATE_RANGE.min} and at most ${ESTIMATE_RANGE.max}.`;
    else value.estimated_yield_kg_ha = Math.round(n);
  }

  return Object.keys(errors).length ? { errors } : { value };
}

function validateReview(body) {
  const errors = {};
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { errors: { body: 'Request body must be a JSON object.' } };
  const { status, note } = body;
  if (!REVIEW_STATUSES.includes(status)) errors.status = `Status must be one of: ${REVIEW_STATUSES.join(', ')}.`;
  if (typeof note !== 'string' || note.trim().length === 0) errors.note = 'A review note is required.';
  else if (note.trim().length > NOTE_MAX) errors.note = `Review note must be at most ${NOTE_MAX} characters.`;
  return Object.keys(errors).length ? { errors } : { value: { status, note: note.trim() } };
}

function validateRecordQuery(q) {
  const errors = {};
  const filters = {};
  if (q.crop !== undefined && q.crop !== '' && q.crop !== 'All') {
    if (!CROPS.includes(q.crop)) errors.crop = `Unknown crop. Use one of: ${CROPS.join(', ')}.`;
    else filters.crop = q.crop;
  }
  if (q.region !== undefined && q.region !== '' && q.region !== 'All') {
    if (!REGIONS.includes(q.region)) errors.region = `Unknown region. Use one of: ${REGIONS.join(', ')}.`;
    else filters.region = q.region;
  }
  if (q.year !== undefined && q.year !== '' && q.year !== 'All') {
    const y = toNumber(q.year);
    if (!Number.isInteger(y) || y < YEARS.min || y > YEARS.max) errors.year = `Year must be a whole number from ${YEARS.min} to ${YEARS.max}.`;
    else filters.year = y;
  }
  let limit = 200, offset = 0;
  if (q.limit !== undefined) {
    limit = toNumber(q.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 5000) errors.limit = 'limit must be a whole number from 1 to 5000.';
  }
  if (q.offset !== undefined) {
    offset = toNumber(q.offset);
    if (!Number.isInteger(offset) || offset < 0) errors.offset = 'offset must be a whole number of 0 or more.';
  }
  return Object.keys(errors).length ? { errors } : { filters, limit, offset };
}

module.exports = {
  INPUT_RANGES, ESTIMATE_RANGE, REVIEW_STATUSES, PENDING, NOTE_MAX,
  validatePrediction, validateReview, validateRecordQuery,
};
