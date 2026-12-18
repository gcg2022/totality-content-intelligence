# Agent definitions

The eleven roles in the brief run as seven workflows. Each has its own prompt in
`prompts/`, a model route and a monthly budget in `src/lib/ai/models.ts`.

| Workflow | Brief roles covered | Model | Prompt |
|---|---|---|---|
| research_scan | Market intelligence, competitor intelligence | Haiku 5.5 | to write (Step 3) |
| deals_sync | (new) distressed deals | none (code) | n/a |
| planner | Chief content strategist, calendar strategist | Opus 5.5 | to write (Step 3) |
| writer / writer_ber | Personal, real estate, capital advisory writers | Sonnet 5.5 / Opus 5.5 | `prompts/writer.md` |
| editor | Editorial, fact-checking, compliance | lint + Opus 5.5 | `prompts/editor.md` |
| creative | Creative director, image generator | code templates + image API | to write (Step 3) |
| publisher, collector, reporter | Publishing, performance and learning | Sonnet 5.5 for reports | to write |
