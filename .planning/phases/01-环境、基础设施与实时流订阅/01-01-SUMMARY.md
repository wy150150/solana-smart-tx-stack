---
phase: 01-环境、基础设施与实时流订阅
plan: 01-01
subsystem: infra
tags: [npm, ts-proto, grpc-tools, dotenv]
requires: []
provides:
  - TypeScript yellowstone-grpc client stubs
  - locked dependencies in package.json
  - .env.example template
affects: [01-02]
tech-stack:
  added: ["@google/genai", "bs58", "ts-proto", "grpc-tools"]
  patterns: ["Automated raw proto compilation"]
key-files:
  created: ["scripts/download-protos.sh", "src/proto/geyser.ts", ".env.example"]
  modified: ["package.json", "tsconfig.json"]
requirements-completed: [INFRA-01, INFRA-02, INFRA-03]
duration: 15min
completed: 2026-06-22
---

# Plan 01-01 Summary

**Locked core package versions, established automated yellowstone-grpc proto compilation pipe, and configured environmental template**

## Performance
- **Duration:** 15 min
- **Started:** 2026-06-22T16:26:00Z
- **Completed:** 2026-06-22T16:41:00Z
- **Tasks:** 3
- **Files modified:** 2

## Accomplishments
- Explicitly locked versions of web3.js, nice-grpc, jito-ts, and added genai, bs58, ts-proto.
- Created curl download script with proxy support to get geyser.proto/solana-storage.proto.
- Configured protoc build script producing TS clients.
- Defined .env.example.

## Files Created/Modified
- `scripts/download-protos.sh` - Download script
- `src/proto/geyser.ts` - Generated stubs
- `.env.example` - Config template
- `package.json` - Dependencies
- `tsconfig.json` - Settings

## Decisions Made
- Used ghproxy.net proxy for curl to bypass GitHub raw connection timeout.
- Ignored TS 6.0 moduleResolution node10 deprecation warnings.
