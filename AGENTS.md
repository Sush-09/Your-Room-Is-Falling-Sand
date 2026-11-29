# Project: Room Is Falling Sand (AR Cellular Automata)

## Tech Stack
- Vite + TypeScript (Strict mode)
- HTML5 Canvas 2D (`ImageData` buffer rendering)
- `@mediapipe/tasks-vision` (Selfie Segmenter) with a fallback manual threshold/background-subtraction mode
- Vitest for unit testing grid physics

## Architecture & Performance Rules
- **Decouple Physics from Rendering:** Keep the cellular automata grid (`src/physics/grid.ts`) pure TypeScript with zero DOM dependencies so it can be unit tested with Vitest.
- **60 FPS Budget:** Use flat `Uint8Array` typed arrays for grid cells (never 2D arrays of objects) to avoid garbage collection pauses.
- **Coordinate Sync:** Mirror the front camera horizontally and keep the rear camera unmirrored. Match the active camera's crop and orientation when mapping the collision mask to the grid.
- **Demo Resilience:** Include a "Demo / No-Camera" mouse-draw mode so anyone without a webcam (or automated tests) can still draw walls and play immediately.

## Commands
- `npm run dev` — start local dev server
- `npm test` — run Vitest unit tests
- `npm run build` — production typecheck and bundle
