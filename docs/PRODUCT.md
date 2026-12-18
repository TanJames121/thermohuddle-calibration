# ThermoHuddle Calibration

## Platform
Public GitHub Pages. Responsive browser interface for researchers reviewing chick detection and distress scoring.

## Stack
Static HTML, CSS and JavaScript. Browser-local processing, history and downloadable records. No hardware control or backend.

## Product purpose
Compare model scores with manually verified counts and distress labels. Separate simulated practice from the 48-chick study: 4 cohorts of 12 (Cycle 1 Calibration, Cycles 2–4 frozen Validation, Replication, and Confirmation).

## Capabilities and constraints
Support Pi `thermohuddle.batch.v1` bundles (local folder import with SHA-256 media verification, coarse `0.30–0.50` Eyes grid + exploratory `0.01` sweep, strict `< 0.70` Eyes priority queue, contiguous `k`-of-`n` Ears voting with recall >= 85%, review-only noise/quality candidates, paired Cycle 2–4 baseline-vs-calibrated holdout comparison, and exact-byte `thermohuddle.config.v2` export) alongside legacy `hermes.calibration.v1` single-score batches. Require explicit human review. Freeze settings before Cycle 2. Records need regular backups and are not centrally enforced.

## End-of-day review
Review saved photos and audio by matching a local filename to a window ID. Corrections are versioned observations, not edits to the original model scores. A chick box is not a verified frame count. Only practice and unreviewed cycle 1 sensors accept corrections. Audio labels exclude fan masking. Keep media separately from the browser data backup.

## Accessibility
Keyboard access, text equivalents for charts, named fields and non-color status cues.
