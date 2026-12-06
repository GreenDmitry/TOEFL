# Prompts

Versioned prompt files, one folder per task type (plan §10):

```
prompts/<task_type>/generate.md
prompts/<task_type>/validate.md
prompts/<task_type>/score.md        # writing / speaking only
```

Rules for every prompt:
- Embed the **2026 new-format** task spec from `config/exam.ts` — never the old TOEFL format.
- Static parts (spec, rubric, exemplars) go first so they hit the prompt cache.
- Exemplars and rubric wording are our own; never reproduce ETS material.

Populated from Phase 2.
