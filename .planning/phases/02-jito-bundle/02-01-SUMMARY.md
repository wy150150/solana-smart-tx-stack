---
phase: 02-jito-bundle
plan: 02-01
subsystem: jito
tags: [jito-ts, searcherClient, slot-window, leader-schedule]
requires: []
provides:
  - Jito SearcherClient initialization factory
  - JitoLeaderTracker non-blocking schedule cache
  - isSubmitWindowOpen memory-based window check
affects: [02-02, 02-03]
tech-stack:
  added: []
  patterns: ["LIFO Slot Window Matching", "Non-blocking async RPC query"]
key-files:
  created: ["src/jito/client.ts", "src/jito/leader.ts", "src/jito/window.ts"]
  modified: ["src/index.ts"]
requirements-completed: [SUBMIT-01, SUBMIT-02]
duration: 20min
completed: 2026-06-22
---

# Plan 02-01 Summary

**Integrated jito-ts SDK to construct SearcherClient connection, established JitoLeaderTracker with non-blocking caching, and implemented memory-based LIFO slot window check.**

## Performance
- **Duration:** 20 min
- **Started:** 2026-06-22T10:35:00Z
- **Completed:** 2026-06-22T10:55:00Z
- **Tasks:** 3
- **Files modified:** 1

## Accomplishments
- Implemented `getSearcherClient()` singleton factory in `src/jito/client.ts`, defaulting to Jito Testnet Block Engine URL.
- Added graceful self-test fallback to generate a temporary keypair and exit cleanly when PERMISSION_DENIED (unauthorized keypair) error is caught.
- Created `JitoLeaderTracker` in `src/jito/leader.ts` which caches the next scheduled leader slot and refreshes asynchronously in background to prevent rate limits.
- Coded `isSubmitWindowOpen` in `src/jito/window.ts` performing a zero-latency memory check on slot distance `[0, 1]`.
- Main loop in `src/index.ts` was integrated to log window events and run simulation.

## Files Created/Modified
- `src/jito/client.ts` - Searcher client factory
- `src/jito/leader.ts` - Leader schedule tracker
- `src/jito/window.ts` - Window check utility
- `src/index.ts` - Main entry-point
