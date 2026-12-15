// Synthetic crop dataset generator (course demonstration data, NOT field data).
// Uses the same seeded generator as the original front end, so the server
// seeds exactly the same 3,804 records on every machine.
const CROPS = ['Wheat', 'Maize', 'Rice', 'Soybean', 'Cotton', 'Barley'];
const REGIONS = ['North', 'South', 'East', 'West', 'Central'];
const YEARS = { min: 2014, max: 2023 };

const BASE_YIELD = { Wheat: 3200, Maize: 5500, Rice: 4800, Soybean: 2800, Cotton: 1800, Barley: 3000 };
const OPTIMAL = {
  Wheat:   { rain: 600,  temp: 18, ph: 6.5, fert: 180 },
  Maize:   { rain: 900,  temp: 24, ph: 6.2, fert: 220 },
  Rice:    { rain: 1400, temp: 28, ph: 6.0, fert: 200 },
  Soybean: { rain: 700,  temp: 22, ph: 6.8, fert: 120 },
  Cotton:  { rain: 750,  temp: 30, ph: 6.5, fert: 160 },
  Barley:  { rain: 500,  temp: 16, ph: 7.0, fert: 150 },
};

function seededRandom(seed) {
  let s = seed;
  return () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
}
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function generateDataset(seed = 42) {
  const random = seededRandom(seed);
  const rng = (min, max) => min + random() * (max - min);
  const yieldFor = (crop, rain, temp, ph, fert, pest, days) => {
    const opt = OPTIMAL[crop];
    const rF = 1 - 0.0003 * Math.pow(rain - opt.rain, 2) / (opt.rain * opt.rain) * 1000;
    const tF = 1 - 0.005 * Math.pow(temp - opt.temp, 2);
    const pF = 1 - 0.15 * Math.abs(ph - opt.ph);
    const fF = 0.6 + 0.4 * Math.min(fert / opt.fert, 1.2);
    const pestF = 1 + 0.01 * pest;
    const dF = clamp(days / 120, 0.7, 1.1);
    const noise = 1 + (random() - 0.5) * 0.15;
    const y = BASE_YIELD[crop] * clamp(rF, 0.4, 1.2) * clamp(tF, 0.4, 1.1)
      * clamp(pF, 0.5, 1.1) * fF * pestF * dF * noise;
    return Math.round(clamp(y, 500, 9000));
  };

  const records = [];
  for (let year = YEARS.min; year <= YEARS.max; year++) {
    for (const crop of CROPS) {
      for (const region of REGIONS) {
        const n = 10 + Math.floor(random() * 6);
        for (let i = 0; i < n; i++) {
          const rain = Math.round(rng(200, 1800));
          const temp = Math.round(rng(10, 38) * 10) / 10;
          const ph = Math.round(rng(5.0, 8.5) * 10) / 10;
          const fert = Math.round(rng(50, 300));
          const pest = Math.round(rng(1, 20) * 10) / 10;
          const days = Math.round(rng(60, 180));
          records.push({
            year, crop, region, rainfall_mm: rain, temperature_c: temp, soil_ph: ph,
            fertilizer_kg_ha: fert, pesticide_kg_ha: pest, growing_days: days,
            yield_kg_ha: yieldFor(crop, rain, temp, ph, fert, pest, days),
          });
        }
      }
    }
  }
  return records;
}

module.exports = { CROPS, REGIONS, YEARS, generateDataset };
