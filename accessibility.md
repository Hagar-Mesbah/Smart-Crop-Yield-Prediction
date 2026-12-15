# Accessibility and keyboard check

Recorded 2026-12-14. Tool: axe-core 4 (WCAG 2.0/2.1 A and AA rules) run inside Google Chrome against the
running app (`npm start`), at 1366 px width. Pages checked: Dashboard, Data Explorer, Model Trainer,
Yield Predictor, My Requests.

## Before the fix
| Page | Violations |
|---|---|
| Dashboard | `color-contrast` (serious): the 4 metric card labels (`.metric-label`, colour `#7a8c7e`) were too light |
| Data Explorer, Model Trainer, Yield Predictor, My Requests | none |

## Fix
`public/style.css`: `.metric-label` now uses `--text-secondary` (`#4b5e50`) instead of `--text-muted`.

## After the fix
| Page | Violations |
|---|---|
| Dashboard, Data Explorer, Model Trainer, Yield Predictor, My Requests | none |

## Keyboard
Pressing Tab from the top of the page moves through: Dashboard, Data Explorer, Model Trainer,
Yield Predictor, My Requests, Sign in, Open Predictor. All navigation items are real `<button>` elements,
so Enter and Space activate them, and every form field has a `<label>`.

## Still to check by hand (see TESTING.md)
Firefox and Edge, a phone-width window (390 px), and keyboard-only use of the sign-in and review forms.
