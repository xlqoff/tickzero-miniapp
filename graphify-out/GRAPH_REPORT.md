# Graph Report - tickzero-miniapp  (2026-12-22)

## Corpus Check
- 5 files · ~3,509 words
- Verdict: corpus is large enough that graph structure adds value.

## Summary
- 29 nodes · 49 edges · 6 communities (3 shown, 3 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 1 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `d3c9f0cc`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- route
- worker.js
- listAll
- CLAUDE.md
- .claude/CLAUDE.md
- verifyUser

## God Nodes (most connected - your core abstractions)
1. `route()` - 11 edges
2. `ApiError` - 10 edges
3. `saveMine()` - 5 edges
4. `verifyUser()` - 4 edges
5. `ownView()` - 4 edges
6. `listAll()` - 4 edges
7. `setStatus()` - 4 edges
8. `cleanProfile()` - 3 edges
9. `removeMine()` - 3 edges
10. `openContact()` - 3 edges

## Surprising Connections (you probably didn't know these)
- `setStatus()` --calls--> `ApiError`  [EXTRACTED]
  server/worker.js → server/worker.js  _Bridges community 0 → community 2_
- `verifyUser()` --calls--> `ApiError`  [EXTRACTED]
  server/worker.js → server/worker.js  _Bridges community 0 → community 5_

## Import Cycles
- None detected.

## Communities (6 total, 3 thin omitted)

### Community 0 - "route"
Cohesion: 0.31
Nodes (9): ApiError, botToken(), cleanProfile(), fetch(), openContact(), readBody(), removeMine(), route() (+1 more)

### Community 1 - "worker.js"
Cohesion: 0.22
Nodes (8): DEVICES, enc, FPS, LANGS, ROLES, STAGES, TIMES, YES_NO

### Community 2 - "listAll"
Cohesion: 0.50
Nodes (4): listAll(), ownView(), publicView(), setStatus()

## Knowledge Gaps
- **3 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `ApiError` connect `route` to `worker.js`, `listAll`, `verifyUser`?**
  _High betweenness centrality (0.081) - this node is a cross-community bridge._
- **Why does `route()` connect `route` to `worker.js`, `listAll`, `verifyUser`?**
  _High betweenness centrality (0.048) - this node is a cross-community bridge._
- **Why does `saveMine()` connect `route` to `worker.js`, `listAll`?**
  _High betweenness centrality (0.005) - this node is a cross-community bridge._