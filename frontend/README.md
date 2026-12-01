# ScamShield web app

React 19 + TypeScript + Vite + Tailwind CSS v4, TanStack Query, React Router, Recharts, lucide icons.

```bash
npm install
npm run dev     # needs the FastAPI server on http://localhost:8000
npm run build   # type-check + production build into dist/
```

Set `VITE_API_PROXY` to point the dev proxy at another API URL.

```
src/
  lib/          api client, session, auth context, types, formatting, validation rules
  components/   UI primitives, app shell, verdict panel (the signature component)
  pages/        one file per route
```
