# specs/

Feature specs for Spec-Driven Development (L05). One folder per feature:

```
specs/<YYYY-MM-DD>-<feature-kebab>/
  spec.md          spec-creator      WHAT and WHY: goals, non-goals, EARS criteria AC-N, edge cases
  plan.md          implementation-planner   HOW: tasks with owned paths, each citing AC-N
  verification.md  plan-verifier report (saved by /run-plan)
```

Only specs that touch **several modules** live here. A spec for one package goes to
`<package>/specs/<YYYY-MM-DD>-<feature>/`. Specs are English. `spec.md` and `plan.md` are committed
before any code of the feature. See `.claude/agents/README.md` for the pipeline.
