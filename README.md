# TempoDesk

A full-stack, zero-build studio time-tracking and workforce dashboard built with **Node.js (`node:sqlite`)**, **Express 4**, and **Vanilla HTML/CSS/JS** — featuring 10 working views, a live synchronized timer, an animated Hours Morph Chart (Days / Projects / People), weekly timesheet approvals, invoicing, global search (`⌘K` / `Ctrl+K`), Light/Dark persistence, and hardened session + CSRF security.

> **100% original codebase & assets.** Uses inline SVG icons, inline SVG charts/illustrations, monogram avatars, and system fonts only — zero external CDNs, zero native `node-gyp` addons, and zero build step.

---

## Demo Login

The database auto-seeds on first `npm start` with realistic studio data (**Northlight Studio**) dynamically anchored to today's date:

- **Email:** `admin@tempodesk.demo`
- **Password:** `StudioDemo2026!`

You can also click **Fill demo** on the sign-in screen or register a new account.

---

## Quick Start

### Requirements

- **Node.js `>= 22.5.0`** (tested target: Node 22 LTS & Node 24) — required for the built-in `node:sqlite` (`DatabaseSync`) module.
- **No `node-gyp`, Python, or C++ compiler needed.** All dependencies are pure JavaScript.

### Setup

```bash
# 1. Install pure-JS dependencies
npm install

# 2. Copy environment template (optional for local dev)
cp .env.example .env

# 3. Start the server (auto-seeds SQLite on first boot)
npm start
```

Open [http://localhost:3000](http://localhost:3000).

### Available Scripts

| Command | Description |
| :--- | :--- |
| `npm start` | Start production server and auto-seed if the database is empty |
| `npm run dev` | Start server with Node's built-in `--watch` auto-reload |
| `npm run seed` | Run idempotent seed script (skips if already populated) |
| `npm run seed:reset` | Wipe all tables and re-seed fresh date-anchored demo data |

---

## Ten Included Views

1. **Dashboard** — Live hero timer, weekly KPIs, **Hours Morph Chart** (transitions smoothly between *Days*, *Projects*, and *People* across 7d/14d/30d), upcoming deadlines countdown, active team status, and live activity feed.
2. **Timer & Log** — Stopwatch controls synchronized with the topbar pill, manual time entry form, filters (search, project, billable, starred), inline star/delete, and CSV export.
3. **Timesheets** — Weekly Mon–Sun matrix with week navigation, capacity comparison, and full workflow (`draft` → `submitted` → `approved` / `rejected` with review notes).
4. **Projects** — Portfolio cards with inline SVG code emblems, budget vs. logged progress bars, status filters, bookmarks, create/edit/delete modals, and CSV export.
5. **Clients** — Client directory with monogram badges, project counts, billable hours, paid revenue totals, bookmarks, and CRUD modals.
6. **Team** — Studio roster with availability dots, department filters, weekly capacity utilization bars, and create/edit/remove modals.
7. **Schedule** — Dynamic monthly calendar anchored to today's date plus leave/remote request workflow (Approve / Decline / Delete / Request).
8. **Analytics** — Interactive inline SVG Utilization Donut, Billable Hours Area Trend, Revenue by Client bars, Team Utilization table, and CSV/JSON exports.
9. **Invoices** — Draft/Sent/Paid/Overdue tracking, invoice creator with line items & tax, printable preview modal (`window.print()`), and CSV export.
10. **Settings** — Light/Dark theme persistence, profile & workspace configuration, full JSON/CSV backup export, keyboard shortcut reference, and confirmed **Reset demo data** button.

---

## `node:sqlite` Architecture Note

TempoDesk uses Node's built-in `node:sqlite` (`DatabaseSync`) instead of `better-sqlite3` or `sqlite3`:
- Configured with `PRAGMA journal_mode = WAL;` and `PRAGMA foreign_keys = ON;`.
- Multi-step seed and reset operations run inside a `runTransaction(fn)` wrapper (`BEGIN IMMEDIATE` / `COMMIT` / `ROLLBACK`).
- Sessions persist in the `sessions` table via `server/session-store.js`, which implements `express-session`'s `Store` interface with automatic expiry pruning.

---

## Security Architecture

- **Password hashing:** `bcryptjs` with 10 salt rounds.
- **Session management:** Persistent SQLite-backed `express-session` store with `httpOnly: true`, `sameSite: 'lax'`, optional `secure: true` (`COOKIE_SECURE=true` behind HTTPS), and `req.session.regenerate()` on login and registration.
- **Synchronizer CSRF protection:** Per-session random 256-bit token issued via `GET /api/auth/csrf` and `GET /api/auth/me`, sent in `X-CSRF-Token`, and verified with `crypto.timingSafeEqual` on **every** state-changing route (`POST`, `PUT`, `PATCH`, `DELETE`), including auth routes.
- **Security headers:** Strict `Content-Security-Policy` locked to `'self'` (zero external origins, zero inline `<script>` tags), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`.
- **XSS & CSV safety:** All dynamic DOM text is escaped with `esc()`, and CSV exports apply formula-injection escaping (`=`, `+`, `-`, `@`, `\t`, `\r` prefixed with `'`).

---

## Dark Mode Persistence

Theme preference is persisted in **two places**:
1. `localStorage` (`tempodesk_theme`) — read synchronously before first paint by `public/js/theme-init.js` (an external local script to preserve strict `script-src 'self'` CSP with zero flash).
2. SQLite `users.theme` — updated via `PATCH /api/settings/theme` and restored on login across devices.

---

## Folder Structure

```text
tempodesk/
├── package.json
├── .env.example
├── .gitignore
├── LICENSE
├── README.md
├── server/
│   ├── index.js           # Express 4 app, security headers, session store, startup
│   ├── db.js              # node:sqlite DatabaseSync, WAL/FK pragmas, schema, runTransaction
│   ├── session-store.js   # Persistent SQLite store for express-session
│   ├── auth.js            # bcryptjs auth routes, session regeneration, timingSafeEqual CSRF
│   ├── validators.js      # Server-side input validation & formula-safe CSV helper
│   ├── seed.js            # Idempotent + --reset dynamic date-anchored seed script
│   └── routes/
│       └── api.js         # Full REST API for all 10 views, morph chart, search, exports, reset
└── public/
    ├── index.html         # Semantic shell, auth gate, modal, ⌘K palette, toast region
    ├── css/
    │   ├── tokens.css     # Light & Dark design tokens
    │   ├── base.css       # Reset, accessibility, sidebar, responsive mobile dock
    │   └── components.css # Cards, KPIs, morph chart, tables, calendar, modals, auth UI
    └── js/
        ├── theme-init.js  # Synchronous zero-flash theme loader
        ├── icons.js       # Original inline SVG icons & project emblem SVGs
        ├── utils.js       # esc(), formatters, toast, modal/confirm helpers
        ├── api.js         # Fetch wrapper with automatic X-CSRF-Token header
        ├── charts.js      # Inline SVG morph bar chart, donut, area trend, client bars
        ├── views-core.js  # Dashboard, Tracker, Timesheets, Projects, Clients
        ├── views-ops.js   # Team, Schedule, Analytics, Invoices, Settings
        └── app.js         # Router, state, live timer sync, ⌘K palette, auth flow
```

---

## License

MIT License — see [LICENSE](./LICENSE).
