# API integrations

| Integration | Status | Notes |
|---|---|---|
| Claude API | Built, no key yet | `src/lib/ai/claude.ts`. Needs a company Anthropic Console key as a server secret. No mock mode |
| LinkedIn Posts API | Simulated | Community Management API in review since 2026-12-18 |
| LinkedIn analytics | Export import built | Ber uploads the .xlsx export on the Analytics page. API collection after approval (personal: only posts our app publishes) |
| WordPress REST (2 sites) | Not connected | Needs application passwords |
| Distressed deals | JSON/CSV import built | `DEALS_IMPORT_PATH`. Backend adapter waits on where the deals live behind totalityestates.com |
| DXBinteract | Available in Ber's Claude account only | Server API access to confirm |
| Telegram | Built, off | Alerts to Ber's chat only. Needs a bot token and chat id |
| Image API | Not chosen | Data cards are drawn by code (resvg). Photos are uploaded by Ber. Generated images wait for Ber's choice of service and spend |
| RSS feeds | Built, no feeds set | Add `feed:` per source in `config/sources.yaml` after checking it from the server |
| Windsor.ai | Available in Ber's Claude account | Possible bridge for LinkedIn while API is in review |
