# Revere Street Drive — Overnight Recursive Improvement Log

> Scope: Full architecture/FPS optimization, GTA V / PS4–5 visual & 3D GLB model upgrade, smooth playable Basketball & Tennis courts, and living Revere world/traffic. Extra park mini-games (Home Run Derby & 400m Track Sprint) are excluded per user request.

## Roadmap Queue
- [x] **Cycle 1:** Telemetry (`?bench=1` / `window.__revereBench`) & Playwright multi-spot benchmark harness (`scripts/bench.py`, `benchmark.json`)
- [ ] **Cycle 2:** Spatial chunking (`250m–350m` grid) + shadow-frustum culling + NPC/traffic/brand distance culling & geometry sharing
- [ ] **Cycle 3:** Monolith refactoring (`cityBuilder.ts` & `main.ts` modularization) + per-frame GC elimination + bug fixes
- [ ] **Cycle 4:** Startup speedup (`willReadFrequently`, unused bumpMap removal, faster normal baking) + Graphics Quality Presets (`Low / Medium / High / Ultra`)
- [ ] **Cycle 5:** GLTF/GLB Asset Pipeline (`AssetManager.ts` with `GLTFLoader` + `DRACOLoader` + `MeshoptDecoder` + Instanced GLB helper) + curated CC0 `.glb` models in `public/models/` with procedural fallbacks
- [ ] **Cycle 6:** Next-Gen Lighting, HDRI PMREM environment, physical coastal Rayleigh/Mie sky & aerial haze, tight player-locked PCFSoft shadows, cobra-head streetlights & auto-fading beacons
- [ ] **Cycle 7:** Hero 3D GLB Vehicles (clearcoat, glass, chrome, lights, spinning wheels), Animated Characters, Instanced 3D Trees with wind sway & Street Clutter
- [ ] **Cycle 8:** Architectural Depth (interior mapping shader on windows, contact AO), PBR Roads (tire wear & wet-road puddle reflections), & Selective Bloom/Post-Processing polish
- [ ] **Cycle 9:** Playable Basketball Overhaul (real 3D rim/backboard/net physics, live rebounds, dynamic court camera, layups/dunks, 1v1 AI defender, 3-Point Contest & Around the World)
- [ ] **Cycle 10:** Playable Tennis Engine & AI across all 8 Revere Courts (auto-racket, Tennis HUD, topspin/slice/lob Magnus physics, net-tape & line-call detection, AI opponent & match scoring)
- [ ] **Cycle 11:** Living Revere World & Signal-Obeying Traffic (AI stops at live red lights/STOP signs/crosswalks, vehicle suspension roll/pitch, enterable parked cars, MBTA Blue Line trains, Logan overhead planes, shoreline surf foam & seagulls)
- [ ] **Cycle 12:** Final verification, regression & visual audit across all spots, `tsc` + `build` + `build:single`

---

## Cycle 1 — Telemetry & Automated Benchmark Harness
- **Status:** PASS
- **Changes:**
  - Added [`src/game/bench.ts`](src/game/bench.ts) exposing `window.__revereBench` when `?bench=1` is passed (zero overhead in normal gameplay).
  - Wired telemetry and deterministic landmark/time/camera/on-foot hooks into [`src/main.ts`](src/main.ts).
  - Added [`scripts/bench.py`](scripts/bench.py) headless Chromium WebGL harness capturing metrics and screenshots across 4 canonical spots + Golden Hour + mobile HUD (`390×844`).
- **Baseline Metrics (SwiftShader WebGL 1024×576):**
  - `startupMs`: **41,493 ms** (wall `56,303 ms`)
  - `avgFps`: **0.4 FPS** (Broadway `0.4`, Beach St `0.5`, Hill Park `0.3`, Revere Beach `0.4`)
  - `avgDrawCalls`: **1,861.5** (peak **2,647** at Broadway · City Hall)
  - `avgTriangles`: **3,763,338** (3.76M tris/frame!)
  - `geometries`: **1,690** | `textures`: **419** | `jsHeap`: **195 MB**
  - `bundle`: **3,622.6 kB** JS (`6,014.3 kB` total)
  - `errors`: `console=0`, `page=0`, `webgl=0`, `mobileHudOk=true`
- **Key Findings from Baseline:**
  1. City-wide static geometry (all 10,000+ buildings, roads, sidewalks, curbs, fences, trees, props) is merged into single global meshes with `castShadow=true`, forcing Three.js to submit ~3.76M triangles every frame (including shadow map pass) with zero frustum/distance culling.
  2. NPCs (~80 × ~22 sub-meshes) and Traffic (~48 × ~14 unique unshared meshes) plus distant Branded Buildings & Parks cause 1,400–2,647 draw calls/frame.
  3. 62+ Canvas2D `getImageData()` calls lack `{ willReadFrequently: true }`, triggering GPU-to-CPU readback stalls during startup (~41s cold load).
  4. Visual notes from screenshots: landmark cyan beacons cover the car when parked at a landmark (should fade within 40m); streetlight tops are large plain spheres without cobra-head arms; district pill lags after fast travel.
- **Next Recommended Task:** **Cycle 2 — Spatial Chunking & Distance LOD** (highest leverage: target >70% triangle reduction & >80% draw-call reduction).
