# Review of supplied add-on files

Reviewed before integration on 2026-11-30. The supplied ZIP contains 50 entries and matches the supplied project snapshot for `backend/src/index.js`, `frontend/src/App.jsx`, and `backend/src/telegram/service.js` byte-for-byte; its contents are a duplicate of the existing project, including a prebuilt `frontend/dist`.

| File | Identified contents | Dependencies / behavior | Decision |
| --- | --- | --- | --- |
| `3n1ohu.js` | GSAP SplitText 3.15.1 UMD browser build | Expects GSAP/browser globals; adds text splitting and DOM observers | Not included: current UI has no SplitText use case and the vendor build is unrelated to bot configuration. License header refers to GreenSock's standard license. |
| `ipf9v8.js` | GSAP ScrollTrigger 3.15.1 UMD browser build | Expects GSAP and browser DOM/scroll APIs | Not included: current dashboard does not use GSAP or scroll animations. |
| `0yrm14.js` | GSAP 3.15.1 core plus CSSPlugin UMD build | Browser animation runtime | Not included: frontend already uses Framer Motion; adding a second animation runtime would duplicate capability without a feature need. License header refers to GreenSock's standard license. |
| `7pytwf.js` | Handwritten `Lenis-lite` smooth-scroll helper (68 lines) | Browser-only global `window.Lenis`; intercepts wheel and scroll events; no package imports | Not included: dashboard has no smooth-scroll integration, and globally overriding scroll behavior would change existing UX. |

Static inspection found no `eval`, `new Function`, `child_process`, `process.env`, `fetch`, or `XMLHttpRequest` use in the supplied JavaScript files. The ZIP adds no bot handlers or dependencies beyond the already supplied app snapshot. No extra source was copied into the runtime.
