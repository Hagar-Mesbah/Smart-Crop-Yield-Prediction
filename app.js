// ── Smart Crop Yield ServiceHub: application controller ─────────────────────
// Flow for every journey: browser event → state → Api (HTTP) → server
// validation + SQLite → JSON response → state → render.

// Explicit application state
const state = {
  allRecords: [],        // full synthetic dataset (from GET /api/records)
  lastEstimate: null,    // { inputs, yield_kg_ha } from the in-browser model
  requests: [],          // prediction requests visible to the signed-in user
  selectedRequestId: null,
};

var filterCrop   = 'All';
var filterRegion = 'All';
var filterYear   = 'All';
var sortCol      = 'year';
var sortDir      = 1;

let filteredRecords = [];
let filteredTotal = 0;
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

// Escape anything that came from the server or a user before putting it in HTML.
function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
}
const statusClass = s => 'status-badge status-' + String(s).toLowerCase().replace(/\s+/g, '-');
const fmtDate = iso => iso ? new Date(iso).toLocaleString() : '—';

// ── Navigation ──────────────────────────────────────────────────────────────
function navigate(pageId) {
  document.querySelectorAll('.page').forEach(p => p.classList.add('hidden'));
  const target = document.getElementById('page-' + pageId);
  if (target) target.classList.remove('hidden');

  document.querySelectorAll('.nav-link').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.page === pageId);
    if (btn.dataset.page === pageId) btn.setAttribute('aria-current', 'page'); else btn.removeAttribute('aria-current');
  });

  if (pageId === 'explorer') applyFilters();
  if (pageId === 'trainer' && !lossChart) initLossChart();
  if (pageId === 'requests') loadRequests();
  if (pageId === 'login') {
    document.getElementById('login-form').reset();
    document.getElementById('login-msg').innerHTML = '';
    setTimeout(() => document.getElementById('login-user').focus(), 0);
  }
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

// ── Session (sign in / out) ─────────────────────────────────────────────────
function renderSession() {
  const user = Api.user();
  const pill = document.getElementById('user-pill');
  if (!user) {
    pill.innerHTML = `<button class="btn btn-ghost btn-sm" onclick="navigate('login')">Sign in</button>`;
  } else {
    pill.innerHTML = `<span class="role-tag" title="${esc(user.display_name)}">👤 ${esc(user.display_name)} · ${esc(user.role)}</span>
      <button class="btn btn-ghost btn-sm" onclick="doLogout()">Sign out</button>`;
  }
  document.getElementById('nav-requests-label').textContent =
    user && user.role === 'consultant' ? 'Review Queue' : 'My Requests';
  updateSubmitButton();
}

async function doLogin() {
  const msg = document.getElementById('login-msg');
  msg.innerHTML = '';
  const u = document.getElementById('login-user').value.trim();
  const p = document.getElementById('login-pass').value;
  if (!u || !p) { msg.innerHTML = `<div class="alert alert-error">Enter your username and password.</div>`; return; }
  try {
    const user = await Api.login(u, p);
    document.getElementById('login-pass').value = '';
    state.selectedRequestId = null;
    document.getElementById('req-detail').innerHTML = REQ_DETAIL_EMPTY;
    navigate(user.role === 'consultant' ? 'requests' : 'predictor');
  } catch (err) {
    msg.innerHTML = `<div class="alert alert-error">${esc(err.message)}</div>`;
  }
}

const REQ_DETAIL_EMPTY = `
  <div class="card empty-pred-card">
    <div class="empty-pred-icon">📋</div>
    <div style="color:var(--text-secondary);font-size:0.9rem">Select a request to see its inputs, estimate and review.</div>
  </div>`;

async function doLogout() {
  await Api.logout();
  state.requests = []; state.selectedRequestId = null;
  // Clear the open request so the next account never sees the previous account's panel.
  document.getElementById('req-detail').innerHTML = REQ_DETAIL_EMPTY;
  navigate('dashboard');
}

// Convert GET /api/records/stats into the shape the charts use.
function toDashboardStats(api) {
  const cropAvg = api.by_crop.map(d => ({ crop: d.key, avg: d.avg }));
  const regionAvg = api.by_region.map(d => ({ region: d.key, avg: d.avg }));
  return {
    overallAvg: api.overall_avg, totalRec: api.total,
    yearlyAvg: api.by_year.map(d => ({ year: d.key, avg: d.avg })),
    cropAvg, regionAvg, bestCrop: cropAvg[0], bestRegion: regionAvg[0],
  };
}

// ── Dashboard ───────────────────────────────────────────────────────────────
function initDashboard(s) {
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
    const pts = state.allRecords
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

// ── Data Explorer (J1: GET /api/records?crop=&region=&year=) ─────────────────
let explorerRequestSeq = 0;
async function applyFilters() {
  const seq = ++explorerRequestSeq;
  const countEl = document.getElementById('data-count');
  countEl.textContent = 'Loading records…';
  try {
    const res = await Api.getRecords({ crop: filterCrop, region: filterRegion, year: filterYear, limit: 5000 });
    if (seq !== explorerRequestSeq) return; // a newer filter change won
    filteredRecords = res.records;
    filteredTotal = res.total;
    sortTable();
  } catch (err) {
    countEl.textContent = '⚠️ Could not load records: ' + err.message;
  }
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
  countEl.textContent = `Showing ${rows.length} of ${filteredTotal} records`;

  const tbody = document.getElementById('data-tbody');
  tbody.innerHTML = rows.map(r => `
    <tr>
      <td>${r.year}</td>
      <td><span class="badge badge-${esc(r.crop.toLowerCase())}">${esc(r.crop)}</span></td>
      <td>${esc(r.region)}</td>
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
  a.download = 'servicehub_records.csv';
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

  if (!state.allRecords.length) {
    statusEl.textContent = '❌ Records have not loaded from the server yet.';
    return;
  }
  if (!window.tf || !window.MLService) {
    statusEl.textContent = '❌ TensorFlow.js failed to load. Check that the server is running.';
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
    const res = await MLService.train(state.allRecords, {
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

// ── Yield Predictor (J2: in-browser estimate, then POST /api/predictions) ────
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
    slider.addEventListener('input', () => {
      valEl.textContent = slider.value;
      invalidateEstimate();
    });
  });
  document.getElementById('s-crop').addEventListener('change', invalidateEstimate);
}

// Any change to the inputs makes the shown estimate stale, so it cannot be submitted.
function invalidateEstimate() {
  if (state.lastEstimate) {
    state.lastEstimate = null;
    document.getElementById('submit-msg').innerHTML =
      `<div class="alert alert-error">Inputs changed. Click Predict Yield again before submitting.</div>`;
  }
  updateSubmitButton();
}

function updateSubmitButton() {
  const btn = document.getElementById('btn-submit-pred');
  if (!btn) return;
  const user = Api.user();
  btn.disabled = !(state.lastEstimate && user && user.role === 'farmer');
  btn.title = !user ? 'Sign in as a farmer to submit' : user.role !== 'farmer' ? 'Only farmer accounts submit requests' : '';
}

function readInputs() {
  return {
    crop:             document.getElementById('s-crop').value,
    rainfall_mm:      parseFloat(document.getElementById('s-rain').value),
    temperature_c:    parseFloat(document.getElementById('s-temp').value),
    soil_ph:          parseFloat(document.getElementById('s-ph').value),
    fertilizer_kg_ha: parseFloat(document.getElementById('s-fert').value),
    pesticide_kg_ha:  parseFloat(document.getElementById('s-pest').value),
    growing_days:     parseFloat(document.getElementById('s-days').value)
  };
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
  return state.allRecords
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

function gradeFor(y) {
  if (y < 3000) return { label: 'Poor ⚠️', style: 'background:#ffe4e6;color:#be123c;border:1px solid #fecdd3' };
  if (y > 5000) return { label: 'Excellent 🌟', style: 'background:#dcfce7;color:#15803d;border:1px solid #86efac' };
  return { label: 'Good 👍', style: 'background:#fef3c7;color:#b45309;border:1px solid #fde68a' };
}

function runPrediction() {
  const out = document.getElementById('pred-out');
  document.getElementById('submit-msg').innerHTML = '';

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

  const inputs = readInputs();
  const pred = MLService.predict(inputs);
  const y = pred.yield_kg_ha;
  state.lastEstimate = { inputs, yield_kg_ha: y };
  updateSubmitButton();

  const grade = gradeFor(y);
  const similar = getSimilarRecords(inputs, 4);

  out.innerHTML = `
    <div style="display:flex;flex-direction:column;gap:1rem">
      <div class="pred-result">
        <div class="chart-title" style="margin-bottom:0.65rem">Estimated Yield · ${esc(inputs.crop)}</div>
        <div class="pred-yield">${y.toLocaleString()}</div>
        <div class="pred-unit">kg / hectare</div>
        <div class="pred-range">Illustrative range (±8%): ${pred.low.toLocaleString()} – ${pred.high.toLocaleString()} kg/ha.
          Not a statistically validated confidence interval.</div>
        <span class="pred-grade" style="${grade.style}">${grade.label}</span>
      </div>

      <div class="card">
        <div class="chart-title" style="margin-bottom:0.25rem">Similar Records in the Synthetic Dataset</div>
        <div class="similar-list">
          ${similar.map(r => `
            <div class="similar-row">
              <div class="flex items-center gap-1">
                <span class="badge badge-${esc(r.crop.toLowerCase())}">${esc(r.crop)}</span>
                <span class="text-sm text-muted">${esc(r.region)} · ${r.year}</span>
              </div>
              <strong style="color:var(--accent-deep);font-family:'Outfit',sans-serif">${r.yield_kg_ha.toLocaleString()} kg/ha</strong>
            </div>
          `).join('')}
        </div>
      </div>
    </div>
  `;
}

async function submitPrediction() {
  const msg = document.getElementById('submit-msg');
  if (!state.lastEstimate) return;
  const btn = document.getElementById('btn-submit-pred');
  btn.disabled = true;
  try {
    const saved = await Api.createPrediction({
      ...state.lastEstimate.inputs,
      estimated_yield_kg_ha: state.lastEstimate.yield_kg_ha,
    });
    state.lastEstimate = null;
    msg.innerHTML = `<div class="alert alert-ok">✅ Saved as request <strong>#${saved.id}</strong>
      with status <span class="${statusClass(saved.status)}">${esc(saved.status)}</span>.
      <a href="#" onclick="event.preventDefault();navigate('requests');openRequest(${saved.id})">View request</a></div>`;
  } catch (err) {
    const details = err.details ? '<ul>' + Object.values(err.details).map(d => `<li>${esc(d)}</li>`).join('') + '</ul>' : '';
    msg.innerHTML = `<div class="alert alert-error">❌ ${esc(err.message)}${details}</div>`;
  } finally {
    updateSubmitButton();
  }
}

// ── Requests page (J2 revisit + J3 consultant review) ───────────────────────
async function loadRequests() {
  const user = Api.user();
  const tbody = document.getElementById('req-tbody');
  const countEl = document.getElementById('req-count');
  const isConsultant = user && user.role === 'consultant';
  document.getElementById('req-title').textContent = isConsultant ? 'Consultant Review Queue' : 'My Prediction Requests';
  document.getElementById('req-eyebrow').textContent = isConsultant ? 'Consultant' : 'Farmer';
  document.getElementById('req-sub').textContent = !user
    ? 'Sign in to see saved prediction requests.'
    : isConsultant ? 'Open a request, check its inputs and estimate, then record a review status and note.'
                   : 'Requests you submitted and the consultant review for each one.';
  document.getElementById('req-col-who').textContent = isConsultant ? 'Farmer' : 'Submitted';

  if (!user) {
    tbody.innerHTML = '';
    countEl.innerHTML = `<button class="btn btn-primary btn-sm" onclick="navigate('login')">Sign in</button>`;
    return;
  }
  try {
    const res = await Api.listPredictions(document.getElementById('req-status').value || undefined);
    state.requests = res.predictions;
    countEl.textContent = `${res.count} request${res.count === 1 ? '' : 's'}`;
    tbody.innerHTML = res.predictions.map(p => `
      <tr class="clickable" tabindex="0" onclick="openRequest(${p.id})" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();openRequest(${p.id})}">
        <td>#${p.id}</td>
        <td><span class="badge badge-${esc(p.crop.toLowerCase())}">${esc(p.crop)}</span></td>
        <td>${Number(p.estimated_yield_kg_ha).toLocaleString()}</td>
        <td><span class="${statusClass(p.status)}">${esc(p.status)}</span></td>
        <td>${isConsultant ? esc(p.farmer_name) : esc(fmtDate(p.created_at))}</td>
      </tr>`).join('') || `<tr><td colspan="5" class="text-muted">No requests yet.</td></tr>`;
  } catch (err) {
    countEl.textContent = '⚠️ ' + err.message;
  }
}

async function openRequest(id) {
  const box = document.getElementById('req-detail');
  const user = Api.user();
  if (!user) { navigate('login'); return; }
  if (!String(id).trim()) return;
  try {
    const p = await Api.getPrediction(String(id).trim());
    state.selectedRequestId = p.id;
    renderRequestDetail(p);
  } catch (err) {
    box.innerHTML = `<div class="alert alert-error">${esc(err.message)}</div>`;
  }
}

function renderRequestDetail(p) {
  const user = Api.user();
  const box = document.getElementById('req-detail');
  const isConsultant = user.role === 'consultant';
  const canWithdraw = user.role === 'farmer' && p.status === 'Pending Review';
  box.innerHTML = `
    <div class="card">
      <div class="flex justify-between items-center mb-1">
        <div class="chart-title" style="margin:0">Request #${p.id}</div>
        <span class="${statusClass(p.status)}">${esc(p.status)}</span>
      </div>
      <dl class="detail-list">
        <dt>Farmer</dt><dd>${esc(p.farmer_name)}</dd>
        <dt>Crop</dt><dd>${esc(p.crop)}</dd>
        <dt>Rainfall</dt><dd>${p.rainfall_mm} mm</dd>
        <dt>Temperature</dt><dd>${p.temperature_c} °C</dd>
        <dt>Soil pH</dt><dd>${p.soil_ph}</dd>
        <dt>Fertilizer</dt><dd>${p.fertilizer_kg_ha} kg/ha</dd>
        <dt>Pesticide</dt><dd>${p.pesticide_kg_ha} kg/ha</dd>
        <dt>Growing days</dt><dd>${p.growing_days}</dd>
        <dt>Estimate</dt><dd>${Number(p.estimated_yield_kg_ha).toLocaleString()} kg/ha</dd>
        <dt>Submitted</dt><dd>${esc(fmtDate(p.created_at))}</dd>
        <dt>Review note</dt><dd>${p.review_note ? esc(p.review_note) : '<span class="text-muted">No review yet</span>'}</dd>
        <dt>Reviewed by</dt><dd>${p.reviewer_name ? esc(p.reviewer_name) + ' · ' + esc(fmtDate(p.reviewed_at)) : '—'}</dd>
      </dl>
      ${canWithdraw ? `<div class="section-sep"></div>
        <button class="btn btn-ghost" onclick="withdrawRequest(${p.id})">🗑️ Withdraw request</button>` : ''}
      ${isConsultant ? `
        <div class="section-sep"></div>
        <form onsubmit="event.preventDefault();submitReview(${p.id})" novalidate>
          <div class="form-group mb-1">
            <label class="form-label" for="rv-status">Review status</label>
            <select class="form-control" id="rv-status">
              ${['Approved', 'Needs Revision', 'Rejected'].map(s => `<option ${s === p.status ? 'selected' : ''}>${s}</option>`).join('')}
            </select>
          </div>
          <div class="form-group mb-1">
            <label class="form-label" for="rv-note">Note to the farmer (required, max 500 characters)</label>
            <textarea class="form-control" id="rv-note" maxlength="500">${esc(p.review_note || '')}</textarea>
          </div>
          <div id="rv-msg" role="status" aria-live="polite" class="mb-1"></div>
          <button class="btn btn-primary" type="submit">💾 Save review</button>
        </form>` : ''}
    </div>`;
}

async function submitReview(id) {
  const msg = document.getElementById('rv-msg');
  const status = document.getElementById('rv-status').value;
  const note = document.getElementById('rv-note').value;
  try {
    const updated = await Api.reviewPrediction(id, status, note);
    renderRequestDetail(updated);
    document.getElementById('rv-msg').innerHTML = `<div class="alert alert-ok">✅ Review saved.</div>`;
    loadRequests();
  } catch (err) {
    const details = err.details ? ' ' + Object.values(err.details).map(esc).join(' ') : '';
    msg.innerHTML = `<div class="alert alert-error">❌ ${esc(err.message)}${details}</div>`;
  }
}

async function withdrawRequest(id) {
  try {
    await Api.deletePrediction(id);
    document.getElementById('req-detail').innerHTML = `<div class="alert alert-ok">Request #${id} was withdrawn.</div>`;
    loadRequests();
  } catch (err) {
    document.getElementById('req-detail').insertAdjacentHTML('beforeend', `<div class="alert alert-error mt-1">${esc(err.message)}</div>`);
  }
}

// ── Boot ────────────────────────────────────────────────────────────────────
window.addEventListener('session-changed', renderSession);
window.addEventListener('DOMContentLoaded', async () => {
  initSliders();
  renderSession();
  if (Api.user()) { try { await Api.checkSession(); } catch { /* expired: Api clears it */ } }
  try {
    const [stats, all] = await Promise.all([Api.getStats(), Api.getRecords({ limit: 5000 })]);
    state.allRecords = all.records;
    initDashboard(toDashboardStats(stats));
  } catch (err) {
    document.getElementById('m-records').textContent = '⚠️';
    document.querySelector('#page-dashboard .page-sub').textContent = 'Could not reach the server: ' + err.message;
  }
  if (window.MLService) {
    await MLService.loadSaved();
    updateModelStatus();
  }
});
