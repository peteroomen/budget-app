# Breaking-wave app icon

**Date:** 2026-12-08
**Branch:** feature/breaking-wave-icon
**Roadmap item:** Phase 5 — Polish

## Goal

Every Tide icon uses the breaking-wave mark from the notification badge.

## What changed

- `scripts/render-icons.py` renders every icon from one wave path: `icon.svg`, favicon (16/32/48/256),
  `apple-icon.png`, the 192/512/maskable PWA icons and the notification badge. Run it from the
  repo root after any change to the mark (needs `rsvg-convert` and Pillow).
- `TideLogo` and the offline page use the same path and transforms.
- The maskable icon keeps the waves inside the 80% safe-zone circle.

## Manual test steps

- [ ] Browser tab, sidebar and mobile header show the new mark.
- [ ] `/offline` shows the new mark.
- [ ] Reinstall the PWA: the launcher icon shows the new mark, not cropped.

## Status

- [x] Complete
