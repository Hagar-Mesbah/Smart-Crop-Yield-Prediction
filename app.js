// ── CropSight Application Controller ────────────────────────────────────────

var filterCrop   = 'All';
var filterRegion = 'All';
var filterYear   = 'All';
var sortCol      = 'year';
var sortDir      = 1;

let filteredRecords = [];
let dashboardCharts = {};
let lossChart = null;

const CROP_COLORS = {
  Wheat:   '#d97706',
  Maize:   '#ca8a04',
  Rice:    '#0284c7',
  Soybean: '#15803d',
  Cotton:  '#7c3aed',
  Barley:  '#ea580c'
};

// ── Navigation ──────────────────────────────────────────────────────────────
function navigate(pageId) {
  document.querySelectorAll('.page').forEach(p => p.classList.add('hidden'));
  const target = document.getElementById('page-' + pageId);
  if (target) target.classList.remove('hidden');

  document.querySelectorAll('.nav-link').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.page === pageId);
  });

  if (pageId === 'explorer') applyFilters();
  if (pageId === 'trainer' && !lossChart) initLossChart();
}

function updateModelStatus() {
  const ready = window.MLService && MLService.isReady();
  document.querySelectorAll('.model-status-dot').forEach(dot => {
    dot.classList.toggle('ready', ready);
  });
  document.querySelectorAll('.model-status-text').forEach(el => {
    el.textContent = ready ? 'Model: Ready' : 'Model: Not trained';
  });
  const trainStatus = document.getElementById('train-status');
  if (trainStatus && ready && trainStatus.textContent.includes('No model')) {
    trainStatus.textContent = '✅ Saved model loaded from browser cache.';
  }
}

// ── Dashboard ───────────────────────────────────────────────────────────────
function initDashboard() {
  const s = window.CropStats;
  if (!s) return;

  document.getElementById('m-avg').textContent      = s.overallAvg.toLocaleString();
  document.getElementById('m-crop').textContent     = s.bestCrop.crop;
  document.getElementById('m-crop-val').textContent = s.bestCrop.avg.toLocaleString() + ' kg/ha';
  document.getElementById('m-region').textContent   = s.bestRegion.region;
  document.getElementById('m-records').textContent  = s.totalRec.toLocaleString();

  if (!window.Chart) return;

  const gridColor = 'rgba(20, 83, 45, 0.08)';
  const tickColor = '#4b5e50';

  // 1. Trend Line Chart
  const trendCtx = document.getElementById('trendChart').getContext('2d');
  dashboardCharts.trend = new Chart(trendCtx, {
    type: 'line',
    data: {
      labels: s.yearlyAvg.map(d => d.year),
      datasets: [{
        label: 'Avg Yield (kg/ha)',
        data: s.yearlyAvg.map(d => d.avg),
        borderColor: '#15803d',
        backgroundColor: 'rgba(21, 128, 61, 0.12)',
        fill: true,
        tension: 0.35,
        pointRadius: 4,
        pointBackgroundColor: '#15803d'
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        x: { ticks: { color: tickColor }, grid: { color: gridColor } },
        y: { ticks: { color: tickColor }, grid: { color: gridColor } }
      }
    }
  });

  // 2. Region Doughnut Chart
  const regionCtx = document.getElementById('regionChart').getContext('2d');
  dashboardCharts.region = new Chart(regionCtx, {
    type: 'doughnut',
    data: {
      labels: s.regionAvg.map(d => d.region),
      datasets: [{
        data: s.regionAvg.map(d => d.avg),
        backgroundColor: ['#15803d', '#0284c7', '#d97706', '#047857', '#7c3aed'],
        borderColor: '#ffffff',
        borderWidth: 2
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: '62%',
      plugins: {
        legend: {
          position: 'right',
          labels: { color: '#334155', boxWidth: 12, padding: 12 }
        }
      }
    }
  });

  // 3. Crop Average Bar Chart
  const cropCtx = document.getElementById('cropChart').getContext('2d');
  dashboardCharts.crop = new Chart(cropCtx, {
    type: 'bar',
    data: {
      labels: s.cropAvg.map(d => d.crop),
      datasets: [{
        label: 'Avg Yield (kg/ha)',
        data: s.cropAvg.map(d => d.avg),
        backgroundColor: s.cropAvg.map(d => CROP_COLORS[d.crop] || '#15803d'),
        borderRadius: 8
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        x: { ticks: { color: tickColor }, grid: { display: false } },
        y: { ticks: { color: tickColor }, grid: { color: gridColor } }
      }
    }
  });

  // 4. Rainfall vs Yield Scatter Plot (sampled evenly across crops)
  const scatterDatasets = Object.keys(CROP_COLORS).map(crop => {
    const pts = window.CropData
      .filter(r => r.crop === crop)
      .filter((_, idx) => idx % 8 === 0)
      .map(r => ({ x: r.rainfall_mm, y: r.yield_kg_ha }));
    return {
      label: crop,
      data: pts,
      backgroundColor: CROP_COLORS[crop] + 'bb',
      pointRadius: 3.5
    };
  });

  const scatterCtx = document.getElementById('scatterChart').getContext('2d');
  dashboardCharts.scatter = new Chart(scatterCtx, {
    type: 'scatter',
    data: { datasets: scatterDatasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          labels: { color: '#334155', boxWidth: 10, padding: 10 }
        }
      },
      scales: {
        x: {
          title: { display: true, text: 'Rainfall (mm)', color: tickColor },
          ticks: { color: tickColor },
          grid: { color: gridColor }
        },
        y: {
          title: { display: true, text: 'Yield (kg/ha)', color: tickColor },
          ticks: { color: tickColor },
          grid: { color: gridColor }
        }
      }
    }
  });
}

// ── Data Explorer ───────────────────────────────────────────────────────────
function applyFilters() {
  filteredRecords = window.CropData.filter(r => {
    if (filterCrop !== 'All' && r.crop !== filterCrop) return false;
    if (filterRegion !== 'All' && r.region !== filterRegion) return false;
    if (filterYear !== 'All' && String(r.year) !== String(filterYear)) return false;
    return true;
  });
  sortTable();
}

function sortTable() {
  filteredRecords.sort((a, b) => {
    const va = a[sortCol], vb = b[sortCol];
    if (typeof va === 'number') return (va - vb) * sortDir;
    return String(va).localeCompare(String(vb)) * sortDir;
  });
  renderTable();
}

function renderTable() {
  const limit = 200;
  const rows = filteredRecords.slice(0, limit);
  const countEl = document.getElementById('data-count');
  countEl.textContent = `Showing ${rows.length} of ${filteredRecords.length} records`;

  const tbody = document.getElementById('data-tbody');
  tbody.innerHTML = rows.map(r => `
    <tr>
      <td>${r.year}</td>
      <td><span class="badge badge-${r.crop.toLowerCase()}">${r.crop}</span></td>
      <td>${r.region}</td>
      <td>${r.rainfall_mm}</td>
      <td>${r.temperature_c}°</td>
      <td>${r.soil_ph}</td>
      <td>${r.fertilizer_kg_ha}</td>
      <td>${r.pesticide_kg_ha}</td>
      <td>${r.growing_days}</td>
      <td style="font-weight:700;color:var(--accent-deep)">${r.yield_kg_ha.toLocaleString()}</td>
    </tr>
  `).join('');
}

function exportCSV() {
  const cols = [
    'year','crop','region','rainfall_mm','temperature_c',
    'soil_ph','fertilizer_kg_ha','pesticide_kg_ha','growing_days','yield_kg_ha'
  ];
  const lines = [cols.join(',')];
  filteredRecords.forEach(r => {
    lines.push(cols.map(c => r[c]).join(','));
  });
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'cropsight_data.csv';
  a.click();
  URL.revokeObjectURL(url);
}

// ── Model Trainer ───────────────────────────────────────────────────────────
function initLossChart() {
  if (!window.Chart) return;
  const ctx = document.getElementById('lossChart').getContext('2d');
  lossChart = new Chart(ctx, {
    type: 'line',
    data: {
      labels: [],
      datasets: [
        {
          label: 'Train Loss',
          data: [],
          borderColor: '#15803d',
          backgroundColor: 'rgba(21, 128, 61, 0.1)',
          tension: 0.25,
          pointRadius: 0
        },
        {
          label: 'Val Loss',
          data: [],
          borderColor: '#d97706',
          backgroundColor: 'rgba(217, 119, 6, 0.1)',
          tension: 0.25,
          pointRadius: 0
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      plugins: {
        legend: { labels: { color: '#334155' } }
      },
      scales: {
        x: { ticks: { color: '#4b5e50' }, grid: { color: 'rgba(20, 83, 45, 0.08)' } },
        y: { ticks: { color: '#4b5e50' }, grid: { color: 'rgba(20, 83, 45, 0.08)' } }
      }
    }
  });
}

async function startTraining() {
  const btn = document.getElementById('btn-train');
  const statusEl = document.getElementById('train-status');
  const wrap = document.getElementById('train-progress-wrap');
  const epochLbl = document.getElementById('train-epoch-label');
  const pbar = document.getElementById('train-pbar');
  const logEl = document.getElementById('train-log');
  const resultsEl = document.getElementById('train-results');

  if (!window.tf || !window.MLService) {
    statusEl.textContent = '❌ TensorFlow.js failed to load. Check internet connection.';
    return;
  }

  btn.disabled = true;
  btn.textContent = '⏳ Training in progress...';
  statusEl.textContent = '🔄 Training neural network in browser...';
  wrap.classList.remove('hidden');
  resultsEl.classList.add('hidden');
  logEl.innerHTML = '';
  pbar.style.width = '0%';

  if (!lossChart) initLossChart();
  lossChart.data.labels = [];
  lossChart.data.datasets[0].data = [];
  lossChart.data.datasets[1].data = [];
  lossChart.update();

  try {
    const res = await MLService.train(window.CropData, {
      epochs: 100,
      batchSize: 64,
      onEpoch: (epoch, total, logs) => {
        const pct = Math.round((epoch / total) * 100);
        epochLbl.textContent = `Epoch ${epoch}/${total}`;
        pbar.style.width = pct + '%';

        const line = document.createElement('span');
        line.textContent = `Ep ${String(epoch).padStart(3, '0')}: loss=${logs.loss.toFixed(4)} val_loss=${logs.val_loss.toFixed(4)}`;
        logEl.appendChild(line);
        logEl.scrollTop = logEl.scrollHeight;

        lossChart.data.labels.push(epoch);
        lossChart.data.datasets[0].data.push(logs.loss);
        lossChart.data.datasets[1].data.push(logs.val_loss);
        if (epoch % 2 === 0 || epoch === total) lossChart.update();
      }
    });

    document.getElementById('res-mae').textContent  = `${res.mae.toLocaleString()} kg/ha`;
    document.getElementById('res-rmse').textContent = `${res.rmse.toLocaleString()} kg/ha`;
    document.getElementById('res-r2').textContent   = `${(res.r2 * 100).toFixed(1)}%`;

    resultsEl.classList.remove('hidden');
    statusEl.textContent = '✅ Training complete! Model saved to browser cache.';
    updateModelStatus();
  } catch (err) {
    statusEl.textContent = '❌ Training error: ' + err.message;
  } finally {
    btn.disabled = false;
    btn.textContent = '🚀 Train Neural Network';
  }
}

// ── Yield Predictor ─────────────────────────────────────────────────────────
function initSliders() {
  const pairs = [
    ['s-rain', 'v-rain'],
    ['s-temp', 'v-temp'],
    ['s-ph',   'v-ph'],
    ['s-fert', 'v-fert'],
    ['s-pest', 'v-pest'],
    ['s-days', 'v-days']
  ];
  pairs.forEach(([sId, vId]) => {
    const slider = document.getElementById(sId);
    const valEl  = document.getElementById(vId);
    if (!slider || !valEl) return;
    slider.addEventListener('input', () => { valEl.textContent = slider.value; });
  });
}

function getSimilarRecords(inputs, count = 4) {
  const ranges = {
    rainfall_mm: 1600,
    temperature_c: 28,
    soil_ph: 3.5,
    fertilizer_kg_ha: 250,
    pesticide_kg_ha: 19,
    growing_days: 120
  };
  return window.CropData
    .map(r => {
      let dist = 0;
      for (const k of Object.keys(ranges)) {
        const diff = (r[k] - inputs[k]) / ranges[k];
        dist += diff * diff;
      }
      return { record: r, dist };
    })
    .sort((a, b) => a.dist - b.dist)
    .slice(0, count)
    .map(x => x.record);
}

function runPrediction() {
  const out = document.getElementById('pred-out');

  if (!window.MLService || !MLService.isReady()) {
    out.innerHTML = `
      <div class="card empty-pred-card" style="border-color:#fecdd3;background:#fff1f2">
        <div class="empty-pred-icon">🧠</div>
        <h3 style="font-family:'Outfit',sans-serif;margin-bottom:0.4rem;color:#be123c">Model Not Trained Yet</h3>
        <p style="color:#881337;font-size:0.9rem;margin-bottom:1rem">
          Please train the neural network first on the <strong>Model Trainer</strong> page.
        </p>
        <button class="btn btn-primary" onclick="navigate('trainer')">Go to Model Trainer</button>
      </div>
    `;
    return;
  }

  const inputs = {
    rainfall_mm:      parseFloat(document.getElementById('s-rain').value),
    temperature_c:    parseFloat(document.getElementById('s-temp').value),
    soil_ph:          parseFloat(document.getElementById('s-ph').value),
    fertilizer_kg_ha: parseFloat(document.getElementById('s-fert').value),
    pesticide_kg_ha:  parseFloat(document.getElementById('s-pest').value),
    growing_days:     parseFloat(document.getElementById('s-days').value)
  };

  const pred = MLService.predict(inputs);
  const y = pred.yield_kg_ha;

  let gradeLabel = 'Good 👍';
  let gradeStyle = 'background:#fef3c7;color:#b45309;border:1px solid #fde68a';
  if (y < 3000) {
    gradeLabel = 'Poor ⚠️';
    gradeStyle = 'background:#ffe4e6;color:#be123c;border:1px solid #fecdd3';
  } else if (y > 5000) {
    gradeLabel = 'Excellent 🌟';
    gradeStyle = 'background:#dcfce7;color:#15803d;border:1px solid #86efac';
  }

  const similar = getSimilarRecords(inputs, 4);

  out.innerHTML = `
    <div style="display:flex;flex-direction:column;gap:1rem">
      <div class="pred-result">
        <div class="chart-title" style="margin-bottom:0.65rem">Predicted Yield</div>
        <div class="pred-yield">${y.toLocaleString()}</div>
        <div class="pred-unit">kg / hectare</div>
        <div class="pred-range">Confidence range: ${pred.low.toLocaleString()} – ${pred.high.toLocaleString()} kg/ha</div>
        <span class="pred-grade" style="${gradeStyle}">${gradeLabel}</span>
      </div>

      <div class="card">
        <div class="chart-title" style="margin-bottom:0.25rem">Similar Historical Records</div>
        <div class="similar-list">
          ${similar.map(r => `
            <div class="similar-row">
              <div class="flex items-center gap-1">
                <span class="badge badge-${r.crop.toLowerCase()}">${r.crop}</span>
                <span class="text-sm text-muted">${r.region} · ${r.year}</span>
              </div>
              <strong style="color:var(--accent-deep);font-family:'Outfit',sans-serif">${r.yield_kg_ha.toLocaleString()} kg/ha</strong>
            </div>
          `).join('')}
        </div>
      </div>
    </div>
  `;
}

// ── Boot ────────────────────────────────────────────────────────────────────
window.addEventListener('DOMContentLoaded', async () => {
  initDashboard();
  initSliders();
  applyFilters();
  if (window.MLService) {
    await MLService.loadSaved();
    updateModelStatus();
  }
});
