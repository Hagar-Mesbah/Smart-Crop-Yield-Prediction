// ── Synthetic Historical Crop Dataset ──────────────────────────────────────
const CROPS   = ['Wheat','Maize','Rice','Soybean','Cotton','Barley'];
const REGIONS = ['North','South','East','West','Central'];

// Base yield (kg/ha) per crop
const BASE_YIELD = { Wheat:3200, Maize:5500, Rice:4800, Soybean:2800, Cotton:1800, Barley:3000 };

// Optimal conditions per crop
const OPTIMAL = {
  Wheat:  { rain:600,  temp:18, ph:6.5, fert:180 },
  Maize:  { rain:900,  temp:24, ph:6.2, fert:220 },
  Rice:   { rain:1400, temp:28, ph:6.0, fert:200 },
  Soybean:{ rain:700,  temp:22, ph:6.8, fert:120 },
  Cotton: { rain:750,  temp:30, ph:6.5, fert:160 },
  Barley: { rain:500,  temp:16, ph:7.0, fert:150 },
};

function rng(min, max) { return min + Math.random() * (max - min); }
function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

function generateYield(crop, rain, temp, ph, fert, pest, days) {
  const opt = OPTIMAL[crop];
  const base = BASE_YIELD[crop];
  const rFactor = 1 - 0.0003 * Math.pow(rain - opt.rain, 2) / (opt.rain * opt.rain) * 1000;
  const tFactor = 1 - 0.005 * Math.pow(temp - opt.temp, 2);
  const pFactor = 1 - 0.15 * Math.abs(ph - opt.ph);
  const fFactor = 0.6 + 0.4 * Math.min(fert / opt.fert, 1.2);
  const pestFactor = 1 + 0.01 * pest;
  const dayFactor = clamp(days / 120, 0.7, 1.1);
  const noise = 1 + (Math.random() - 0.5) * 0.15;
  const y = base * clamp(rFactor,0.4,1.2) * clamp(tFactor,0.4,1.1)
              * clamp(pFactor,0.5,1.1) * fFactor * pestFactor * dayFactor * noise;
  return Math.round(clamp(y, 500, 9000));
}

function generateDataset() {
  const records = [];
  let id = 1;
  for (let year = 2014; year <= 2023; year++) {
    for (const crop of CROPS) {
      for (const region of REGIONS) {
        const n = 10 + Math.floor(Math.random() * 6); // 10–15 records per group
        for (let i = 0; i < n; i++) {
          const rain  = Math.round(rng(200, 1800));
          const temp  = Math.round(rng(10, 38) * 10) / 10;
          const ph    = Math.round(rng(5.0, 8.5) * 10) / 10;
          const fert  = Math.round(rng(50, 300));
          const pest  = Math.round(rng(1, 20) * 10) / 10;
          const days  = Math.round(rng(60, 180));
          const yld   = generateYield(crop, rain, temp, ph, fert, pest, days);
          records.push({ id: id++, year, crop, region, rainfall_mm: rain,
            temperature_c: temp, soil_ph: ph, fertilizer_kg_ha: fert,
            pesticide_kg_ha: pest, growing_days: days, yield_kg_ha: yld });
        }
      }
    }
  }
  return records;
}

// Seeded so data is consistent on reload
Math.seedrandom = function(seed) {
  let s = seed;
  Math.random = function() {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
};
Math.seedrandom(42);

window.CropData = generateDataset();

// ── Pre-computed Stats ──────────────────────────────────────────────────────
window.CropStats = (function() {
  const data = window.CropData;
  const avg = arr => arr.reduce((a,b) => a+b, 0) / arr.length;

  const byYear = {};
  const byCrop = {};
  const byRegion = {};

  for (const r of data) {
    (byYear[r.year]   = byYear[r.year]   || []).push(r.yield_kg_ha);
    (byCrop[r.crop]   = byCrop[r.crop]   || []).push(r.yield_kg_ha);
    (byRegion[r.region]=byRegion[r.region]|| []).push(r.yield_kg_ha);
  }

  const yearlyAvg   = Object.entries(byYear).sort((a,b)=>a[0]-b[0])
                        .map(([y,v])=>({ year:+y, avg: Math.round(avg(v)) }));
  const cropAvg     = Object.entries(byCrop)
                        .map(([c,v])=>({ crop:c, avg: Math.round(avg(v)) }))
                        .sort((a,b)=>b.avg-a.avg);
  const regionAvg   = Object.entries(byRegion)
                        .map(([r,v])=>({ region:r, avg: Math.round(avg(v)) }))
                        .sort((a,b)=>b.avg-a.avg);
  const overallAvg  = Math.round(avg(data.map(r=>r.yield_kg_ha)));
  const bestCrop    = cropAvg[0];
  const bestRegion  = regionAvg[0];
  const totalRec    = data.length;

  return { yearlyAvg, cropAvg, regionAvg, overallAvg, bestCrop, bestRegion, totalRec };
})();
