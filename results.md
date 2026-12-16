# T5 Model training, 3 runs (Mariam's machine, Dec 14 2026)

| Run | MAE (kg/ha) | RMSE (kg/ha) | R² |
|-----|-------------|--------------|----|
| 1   | 149 | 192 | 96.9% |
| 2   | 135 | 171 | 97.6% |
| 3   | 155 | 190 | 97.0% |
| Mean | 146 | 184 | 97.2% |

Range: R² 96.9 to 97.6%, MAE 135 to 155 kg/ha. Variation comes from random initial weights.

# T6 Yield Predictor grades (model from T5 run 3)
- Poor: Cotton 300/36/5.2/60/2/70 -> 849 kg/ha
- Good: Wheat 600/18/6.5/180/10/120 -> 3,469 kg/ha
- Excellent: Maize 900/24/6.2/300/20/179 -> 7,169 kg/ha
- Same inputs as Excellent, crop Cotton -> 1,995 kg/ha (Poor)

# T14 Edge (Dec 15)
- Explorer Rice/North/2020: 11 of 11 records (same as Chrome)
- Training in Edge: MAE 131, RMSE 166, R² 97.7%
- Wheat 600/18/6.5/180/10/120 -> 3,357 kg/ha, Good
