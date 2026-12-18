# Performance baseline — 2026-12-16 (before DeepSeek Tasks 01-10)
Build: Vite 6.4.6, `npm run build` green; lint 0; tests 64/64.
Initial JS (index+vendor-react+vendor-motion): 391.69 kB raw / 121.41 kB gzip.
- index 128.13 / 30.70 kB gzip
- vendor-react 166.10 / 54.18
- vendor-motion 97.46 / 36.53
- CSS 32.38 / 7.41
Target: initial JS <=300 kB raw / <=100 kB gzip, vendor-motion not requested initially.
Unused dependency rg proof before work: @hookform/resolvers, @radix-ui/react-dialog,
@radix-ui/react-dropdown-menu, @radix-ui/react-tabs, @tanstack/react-table,
@tanstack/react-virtual, class-variance-authority, clsx, i18next, react-i18next,
tailwind-merge (0 references each). Query/virtual/dialog/RHF/zod are adopted by
Tasks 04/07/09 instead of removal; the rest are removed.
INP/long-task baseline: instrumentation existed (event+longtask, p75, warn >=200ms);
real-device INP not measured in this VM and is not claimed.
