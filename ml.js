// ── TensorFlow.js ML Service ────────────────────────────────────────────────
// Multi-Layer Perceptron regression for crop yield prediction
// Features: rainfall_mm, temperature_c, soil_ph, fertilizer_kg_ha,
//           pesticide_kg_ha, growing_days + crop (one-hot)  →  yield_kg_ha

const FEATURE_KEYS = [
  'rainfall_mm','temperature_c','soil_ph',
  'fertilizer_kg_ha','pesticide_kg_ha','growing_days'
];
// The crop type changes the base yield a lot (e.g. Maize vs Cotton), so it is
// given to the model as a one-hot vector. Without it, every crop got the same estimate.
const CROP_KEYS = ['Wheat','Maize','Rice','Soybean','Cotton','Barley'];
const INPUT_SIZE = FEATURE_KEYS.length + CROP_KEYS.length; // 6 + 6 = 12
// v2: models saved by the old 6-input version are not loaded.
const MODEL_STORE_KEY = 'cropYieldModel_v2';
const NORM_STORE_KEY  = 'cropYieldNorm_v2';

window.MLService = (function () {
  let model = null;
  let normParams = null; // { mean, std } for each feature + label

  // ── Normalisation ──────────────────────────────────────────────────────────
  function computeNorm(data) {
    const cols = [...FEATURE_KEYS, 'yield_kg_ha'];
    const params = {};
    for (const key of cols) {
      const vals = data.map(r => r[key]);
      const mean = vals.reduce((a,b)=>a+b,0) / vals.length;
      const std  = Math.sqrt(vals.map(v=>(v-mean)**2).reduce((a,b)=>a+b,0)/vals.length) || 1;
      params[key] = { mean, std };
    }
    return params;
  }

  function normalize(value, key) {
    return (value - normParams[key].mean) / normParams[key].std;
  }
  function denormalize(value, key) {
    return value * normParams[key].std + normParams[key].mean;
  }

  // Six normalised growing conditions followed by the one-hot crop.
  function toInputRow(r) {
    if (!CROP_KEYS.includes(r.crop)) throw new Error('Unknown crop: ' + r.crop);
    return [
      ...FEATURE_KEYS.map(k => normalize(r[k], k)),
      ...CROP_KEYS.map(c => (r.crop === c ? 1 : 0))
    ];
  }

  // ── Build Model ────────────────────────────────────────────────────────────
  function buildModel() {
    const m = tf.sequential();
    m.add(tf.layers.dense({ inputShape:[INPUT_SIZE], units:128, activation:'relu',
      kernelInitializer:'heNormal' }));
    m.add(tf.layers.dropout({ rate: 0.1 }));
    m.add(tf.layers.dense({ units:64, activation:'relu' }));
    m.add(tf.layers.dropout({ rate: 0.1 }));
    m.add(tf.layers.dense({ units:32, activation:'relu' }));
    m.add(tf.layers.dense({ units:1 }));
    m.compile({ optimizer: tf.train.adam(0.001), loss:'meanSquaredError',
      metrics:['mae'] });
    return m;
  }

  // ── Train ──────────────────────────────────────────────────────────────────
  async function train(data, opts = {}) {
    const { onEpoch, epochs = 100, batchSize = 64 } = opts;

    normParams = computeNorm(data);
    localStorage.setItem(NORM_STORE_KEY, JSON.stringify(normParams));

    const xs = data.map(toInputRow);
    const ys = data.map(r => [normalize(r.yield_kg_ha, 'yield_kg_ha')]);

    const xTensor = tf.tensor2d(xs);
    const yTensor = tf.tensor2d(ys);

    // Shuffle split: 80% train, 20% val
    const n = data.length;
    const split = Math.floor(n * 0.8);
    const xTrain = xTensor.slice([0,0],[split,-1]);
    const yTrain = yTensor.slice([0,0],[split,-1]);
    const xVal   = xTensor.slice([split,0],[-1,-1]);
    const yVal   = yTensor.slice([split,0],[-1,-1]);

    model = buildModel();

    const history = { loss:[], val_loss:[], mae:[], val_mae:[] };

    await model.fit(xTrain, yTrain, {
      epochs, batchSize,
      validationData: [xVal, yVal],
      callbacks: {
        onEpochEnd: async (epoch, logs) => {
          history.loss.push(logs.loss);
          history.val_loss.push(logs.val_loss);
          history.mae.push(logs.mae);
          history.val_mae.push(logs.val_mae);
          if (onEpoch) onEpoch(epoch + 1, epochs, logs, history);
          await tf.nextFrame();
        }
      }
    });

    // Compute R² on val set
    const predTensor = model.predict(xVal);
    const predArr = await predTensor.data();
    const actArr  = await yVal.data();
    const actMean = actArr.reduce((a,b)=>a+b,0)/actArr.length;
    const ssTot = actArr.reduce((a,b)=>a+(b-actMean)**2,0);
    const ssRes = actArr.reduce((a,_,i)=>a+(actArr[i]-predArr[i])**2,0);
    const r2 = 1 - ssRes/ssTot;

    // Final MAE in real units
    const finalMaeNorm = history.val_mae[history.val_mae.length-1];
    const finalMae = finalMaeNorm * normParams['yield_kg_ha'].std;
    const finalRmse = Math.sqrt(history.val_loss[history.val_loss.length-1])
                        * normParams['yield_kg_ha'].std;

    tf.dispose([xTensor,yTensor,xTrain,yTrain,xVal,yVal,predTensor]);

    // Save to localStorage
    await model.save('localstorage://' + MODEL_STORE_KEY);

    return { history, r2, mae: Math.round(finalMae), rmse: Math.round(finalRmse) };
  }

  // ── Predict ────────────────────────────────────────────────────────────────
  function predict(inputs) {
    if (!model || !normParams) throw new Error('Model not trained or loaded');
    const xs = [toInputRow(inputs)];
    const xT = tf.tensor2d(xs);
    const yNorm = model.predict(xT).dataSync()[0];
    tf.dispose(xT);
    const yieldVal = Math.round(denormalize(yNorm, 'yield_kg_ha'));
    // Illustrative ±8% band (NOT a statistically validated confidence interval)
    return {
      yield_kg_ha: Math.max(200, yieldVal),
      low:  Math.max(200, Math.round(yieldVal * 0.92)),
      high: Math.round(yieldVal * 1.08),
    };
  }

  // ── Load saved model ───────────────────────────────────────────────────────
  async function loadSaved() {
    try {
      const stored = localStorage.getItem(NORM_STORE_KEY);
      if (!stored) return false;
      normParams = JSON.parse(stored);
      model = await tf.loadLayersModel('localstorage://' + MODEL_STORE_KEY);
      return true;
    } catch { return false; }
  }

  function isReady() { return model !== null && normParams !== null; }

  return { train, predict, loadSaved, isReady, FEATURE_KEYS, CROP_KEYS };
})();
