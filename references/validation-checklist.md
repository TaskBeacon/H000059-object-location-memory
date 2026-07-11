# Validation Checklist

- [x] Source identity and slug match T000059.
- [x] Object-to-position variant and both condition meanings align.
- [x] Object pool, object count, unique locations, and key mapping align.
- [x] Fixation, study, retention, assignment, feedback, and ITI timing align.
- [x] Valid keys, timeout, accuracy, and percentage-mislocated semantics align.
- [x] Reduced output preserves one logical array per row.
- [x] `run_trial.ts` is a thin TrialBuilder orchestration layer.
- [x] Deterministic constrained generation is isolated in `src/utils.ts`.
- [x] No direct `jsPsych` import or task-local app shell exists.
- [x] Canonical practice, block, and trial counts align.
- [x] Browser hit, miss, condition, and reduced-CSV export paths verified in Chrome through the shared runner.
- [x] `notify-psyflow-web.yml` targets `TaskBeacon/psyflow-web` with `html-task-updated`.
