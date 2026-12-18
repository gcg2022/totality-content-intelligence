# Cost analysis

Prices checked 2026-12-17: Opus 5.5 USD 4/20, Sonnet 5.5 USD 2/10, Haiku 5.5 USD 0.10/0.50
per million input/output tokens; Batch API 50% off. Assumes about USD 0.25 a post and
USD 1.25 an article including research and review, USD 0.05 per AI image, 30% buffer.

| Items a month | AI text and research | Images | Hosting and data | Total |
|---|---|---|---|---|
| 60 | 40 to 60 | 5 to 10 | 45 to 60 | 100 to 170 |
| 100 | 65 to 95 | 8 to 15 | 50 to 65 | 130 to 180 |
| 200 | 130 to 190 | 15 to 30 | 60 to 80 | 210 to 300 |
| 500 | 320 to 470 | 40 to 75 | 80 to 120 | 450 to 670 |

USD. Excludes premium data, Higgsfield, n8n Cloud and development time. Per-workflow
budgets: `DEFAULT_BUDGETS_USD` in `src/lib/ai/models.ts`.
