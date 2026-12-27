# SimplexCore

The shared core for the SimplexIT platforms: one control plane and console to watch and, later, run every platform
(Restful, TatamiWay, MorphSight, OwnHealth and new ones), plus the shared Core Kit packages and the platform template.

Plan: https://claude.ai/artifact/WZzEtmwdFDE887VYg8Z84E

## Start here
- `CLAUDE.md` — the rules (SimplexCore watches; it never changes a platform).
- `ARCHITECTURE.md` — how it works. `docs/ROADMAP.md` — what is next. `docs/DECISIONS.md` — why.
- `docs/OWNER-STEPS.md` — what only the owner can do to bring it up.
- `docs/UI-UX-STANDARD.md` — the base UI/UX rules every platform conforms to (nav, icons, phones, refresh).
- `docs/SOCIAL-STANDARD.md` — what social marketing does on every platform, and how its pages are laid out.

## Run it locally
```sh
npm install
npm run db:dev                      # local Postgres on :54329
export SXC_DATABASE_URL=postgres://postgres@localhost:54329/postgres
export SXC_TOTP_KEY=$(openssl rand -hex 32) SXC_MONITOR=off
node scripts/grant-operator.js you@example.com "Your Name"
npm start                           # http://localhost:8080
npm test && npm run test:db
```
