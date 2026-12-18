# API integrations

| Integration | Status | Notes |
|---|---|---|
| Claude API | Built, no key yet | `src/lib/ai/claude.ts`. Needs a company Anthropic Console key as a server secret. No mock mode |
| LinkedIn Posts API | Simulated | Community Management API in review since 2026-12-18 |
| LinkedIn analytics | Not connected | Personal: only posts our app publishes. Pages: full after approval |
| WordPress REST (2 sites) | Not connected | Needs application passwords |
| Distressed deals | JSON/CSV import built | `DEALS_IMPORT_PATH`. Backend adapter waits on where the deals live behind totalityestates.com |
| DXBinteract | Available in Ber's Claude account only | Server API access to confirm |
| Telegram | Not connected | Bot to create |
| Image API | Not chosen | Deals cards are drawn by code (resvg). Photo and illustration generation is Step 4 |
| RSS feeds | Built, no feeds set | Add `feed:` per source in `config/sources.yaml` after checking it from the server |
| Windsor.ai | Available in Ber's Claude account | Possible bridge for LinkedIn while API is in review |
