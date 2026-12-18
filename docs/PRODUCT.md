# ThermoHuddle Calibration

## Platform
Public GitHub Pages. Responsive browser interface for researchers reviewing chick detection and distress scoring.

## Stack
Static HTML, CSS and JavaScript. Browser-local processing, history and downloadable records. No hardware control or backend.

## Product purpose
Compare model scores with manually verified counts and distress labels. Separate simulated practice from the 36-chick study: 12 for calibration, 12 for validation and 12 for replication.

## Capabilities and constraints
Minimize Eyes MAE. Maximize Ears F1 on unmasked windows subject to recall >= 85%. Require explicit human review. Freeze settings before validation. Records need regular backups and are not centrally enforced.

## Accessibility
Keyboard access, text equivalents for charts, named fields and non-color status cues.
