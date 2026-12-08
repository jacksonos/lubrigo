# LubriFlow

Multi-tenant SaaS PWA (local-first) for oil-change shops and car washes in Peru.

## Documentation first

- Before designing or implementing any module, read `docs/INDEX.md` and load only the files its "Rutas por tarea" table lists for your task.
- The modular docs under `docs/` are the source of truth. `docs/vision.md` is historical only.
- Values marked `[Supuesto: OQ-xxx]` are team assumptions, not validated with real businesses: implement them, keep them configurable where cheap, and revisit when `docs/roadmap/open-questions.md` marks the question as validated.
- When a decision changes, update the single file that owns it (RN, ADR or OQ) and link to it from elsewhere; never duplicate definitions.
