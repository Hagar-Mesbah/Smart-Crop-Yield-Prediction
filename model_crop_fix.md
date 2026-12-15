# Defect: the model ignored the crop type

Recorded 2026-12-14 with automated browser runs: the real app was opened in Chrome, trained from the
Model Trainer page (100 epochs, 80/20 split), and the metrics were read from the page. Each run starts from
fresh browser storage. The two estimate columns use the same six conditions (rainfall 800 mm, 28 °C, pH 6.5,
fertilizer 300 kg/ha, pesticide 20 kg/ha, 179 days); only the crop differs.

## Symptom
R² stayed around 20%, and the Yield Predictor showed **the same estimate for every crop**, although in the
dataset Maize has a base yield of 5,500 kg/ha and Cotton 1,800 kg/ha.

## Root cause
`public/ml.js` used only the six growing conditions as inputs (`inputShape: [6]`). The crop selected on the
page was sent to the server with the request but never given to the model.

## Fix
The crop is now added to the input as a one-hot vector (6 conditions + 6 crop flags = 12 inputs).
Saved models use new storage keys (`_v2`) so an old 6-input model is not loaded by mistake.

## Before (6 inputs)
| Run | MAE | RMSE | R² | Maize estimate (kg/ha) | Cotton estimate (kg/ha) |
|---|---|---|---|---|---|
| 1 | 758 kg/ha | 973 kg/ha | 21.4% | 4,112 | 4,112 |
| 2 | 787 kg/ha | 995 kg/ha | 17.7% | 4,408 | 4,408 |
| 3 | 762 kg/ha | 963 kg/ha | 22.9% | 4,196 | 4,196 |

## After (6 inputs + crop)
| Run | MAE | RMSE | R² | Maize estimate (kg/ha) | Cotton estimate (kg/ha) |
|---|---|---|---|---|---|
| 1 | 135 kg/ha | 177 kg/ha | 97.4% | 6,385 | 2,239 |
| 2 | 136 kg/ha | 174 kg/ha | 97.5% | 6,453 | 2,199 |
| 3 | 128 kg/ha | 167 kg/ha | 97.7% | 6,757 | 2,273 |

## Note
The dataset is synthetic and generated from a formula, so the high R² shows a good fit to the demonstration
data, not field-validated accuracy.
