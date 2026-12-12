import { TrialBuilder, set_trial_context, type StimBank, type TaskSettings, type TrialSnapshot } from "psyflow-web";

import { cellPosition, POSITION_KEYS, type TrialPlan } from "./utils";

type ObjectLocationSettings = TaskSettings & Record<string, unknown>;

function numberSetting(settings: ObjectLocationSettings, key: string, fallback: number): number {
  const value = Number(settings[key]);
  return Number.isFinite(value) ? value : fallback;
}

function triggerMap(settings: ObjectLocationSettings): Record<string, number> {
  const triggers = settings.triggers as Record<string, unknown> | undefined;
  const map = triggers?.map;
  return (map && typeof map === "object" ? map : triggers ?? {}) as Record<string, number>;
}

function context(trial: TrialBuilder, plan: TrialPlan, phase: string, deadline: number | null, keys: string[], factors: Record<string, unknown>, stimId: string) {
  return { trial_id: trial.trial_id, phase, deadline_s: deadline, valid_keys: keys, block_id: trial.block_id, condition_id: plan.condition_id, task_factors: { stage: phase, condition: plan.condition, ...factors }, stim_id: stimId };
}

function responseTriggers(triggers: Record<string, number>): Record<string, number> {
  return Object.fromEntries(POSITION_KEYS.map((key) => [key, Number(triggers[`response_${key}`])])) as Record<string, number>;
}

function assignmentCorrectCount(snapshot: TrialSnapshot, plan: TrialPlan): number {
  return plan.query_order.filter((idx, i) =>
    snapshot.units["assignment_" + String(i + 1).padStart(2, "0")]?.response === plan.assignments[idx].correct_key
  ).length;
}

export function runTrial(trial: TrialBuilder, plan: TrialPlan, options: { settings: ObjectLocationSettings; stimBank: StimBank }): TrialBuilder {
  const { settings, stimBank } = options;
  const triggers = triggerMap(settings);
  const fixationDuration = numberSetting(settings, "fixation_duration", 0.5);
  const studyDuration = numberSetting(settings, "study_duration", 30);
  const retentionDuration = numberSetting(settings, "retention_duration", 0.5);
  const assignmentWindow = numberSetting(settings, "assignment_window", 10);
  const feedbackDuration = numberSetting(settings, "practice_feedback_duration", 1.5);
  const itiDuration = numberSetting(settings, "iti_duration", 0.5);

  Object.entries({
    subject_id: settings.subject_id,
    run_mode: settings.preview_mode === "demo" ? "demo" : "human",
    block_idx: (settings.condition_order as string[]).indexOf(plan.condition),
    trial_index_in_block: plan.trial_index_in_block,
    condition_id: plan.condition_id,
    is_practice: plan.is_practice,
    trial_seed: plan.trial_seed,
    study_grid: plan.study_grid,
    marker_grid: plan.marker_grid,
    assignments: plan.assignments,
    query_order: plan.query_order
  }).forEach(([key, value]) => trial.setTrialState(key, value));

  const fixation = trial.unit("fixation").addStim(stimBank.get("fixation"));
  set_trial_context(fixation, context(trial, plan, "fixation", fixationDuration, [], {}, "fixation"));
  fixation.show({ duration: fixationDuration, onset_trigger: triggers.fixation_onset }).to_dict();

  const studyStimId = plan.condition === "suppression" ? "study_suppression" : "study_silent";
  const step = Number(settings.grid_step);
  const study = trial.unit("study").addStim(stimBank.get(studyStimId));
  for (const item of plan.assignments) {
    study.addStim(stimBank.rebuild("object_" + item.object_code, {pos: cellPosition(item.grid_index, step)}));
  }
  set_trial_context(study, context(trial, plan, "study", studyDuration, [], { object_count: 10 }, studyStimId));
  study.show({ duration: studyDuration, onset_trigger: triggers.study_onset }).to_dict();

  const retention = trial.unit("retention").addStim(stimBank.get("blank"));
  set_trial_context(retention, context(trial, plan, "retention", retentionDuration, [], {}, "blank"));
  retention.show({ duration: retentionDuration, onset_trigger: triggers.retention_onset }).to_dict();

  plan.query_order.forEach((assignmentIndex, queryIndex) => {
    const assignment = plan.assignments[assignmentIndex];
    const unitLabel = `assignment_${String(queryIndex + 1).padStart(2, "0")}`;
    const recall = trial.unit(unitLabel).addStim(stimBank.get_and_format("recall_display", {
      query_number: queryIndex + 1
    })).addStim(stimBank.get("recall_prompt"))
       .addStim(stimBank.rebuild("object_" + assignment.object_code, {pos: settings.query_position as [number,number]}));
    for (const item of plan.assignments) {
      recall.addStim(stimBank.rebuild("marker_" + item.correct_key, {pos: cellPosition(item.grid_index, step)}));
    }
    set_trial_context(recall, context(trial, plan, "assignment", assignmentWindow, [...POSITION_KEYS], {
      query_index: queryIndex,
      object_name: assignment.object_name,
      correct_key: assignment.correct_key
    }, "recall_display"));
    recall.captureResponse({
      keys: [...POSITION_KEYS],
      correct_keys: [assignment.correct_key],
      duration: assignmentWindow,
      onset_trigger: triggers.assignment_onset,
      response_trigger: responseTriggers(triggers),
      timeout_trigger: triggers.response_timeout
    }).set_state({
      response_trigger: (s: TrialSnapshot) => responseTriggers(triggers)[String(s.units[unitLabel].response)] ?? null,
      timeout_trigger: (s: TrialSnapshot) => s.units[unitLabel].timeout_triggered ? triggers.response_timeout : null
    }).to_dict();
  });

  if (plan.is_practice) {
    const feedback = trial.unit("practice_feedback").addStim((snapshot) => stimBank.get_and_format("practice_feedback", {
      correct_assignments: assignmentCorrectCount(snapshot, plan),
      assignment_count: 10
    }));
    set_trial_context(feedback, context(trial, plan, "practice_feedback", feedbackDuration, [], {}, "practice_feedback"));
    feedback.show({ duration: feedbackDuration, onset_trigger: triggers.practice_feedback_onset }).to_dict();
  }

  const iti = trial.unit("iti").addStim(stimBank.get("blank"));
  set_trial_context(iti, context(trial, plan, "iti", itiDuration, [], {}, "blank"));
  iti.show({ duration: itiDuration, onset_trigger: triggers.iti_onset }).to_dict();

  trial.finalize((snapshot, _runtime, helpers) => {
    const records = plan.query_order.map((assignmentIndex, queryIndex) => {
      const assignment = plan.assignments[assignmentIndex];
      const state = snapshot.units[`assignment_${String(queryIndex + 1).padStart(2, "0")}`] ?? {};
      const response = String(state.response ?? "");
      return {
        query_index: queryIndex,
        object_name: assignment.object_name,
        object_code: assignment.object_code,
        grid_index: assignment.grid_index,
        correct_key: assignment.correct_key,
        response_key: response,
        response_rt: response && typeof state.rt === "number" ? state.rt : null,
        response_correct: response === assignment.correct_key,
        timed_out: response === ""
      };
    });
    const correct = records.filter((record) => record.response_correct).length;
    const answered = records.filter((record) => !record.timed_out).length;
    const rts = records.map((record) => record.response_rt).filter((value): value is number => typeof value === "number");
    const last = records[records.length - 1];
    helpers.setTrialState("assignment_records", records);
    helpers.setTrialState("assignment_count", records.length);
    helpers.setTrialState("answered_assignments", answered);
    helpers.setTrialState("correct_assignments", correct);
    helpers.setTrialState("assignment_accuracy", correct / records.length);
    helpers.setTrialState("timeout_count", records.length - answered);
    helpers.setTrialState("mislocated_percentage", 100 * (answered - correct) / records.length);
    helpers.setTrialState("incorrect_percentage", (100 * (records.length - correct)) / records.length);
    helpers.setTrialState("mean_assignment_rt", rts.length ? rts.reduce((sum, value) => sum + value, 0) / rts.length : null);
    helpers.setTrialState("response_key", last.response_key);
    helpers.setTrialState("response_rt", last.response_rt);
    helpers.setTrialState("response_correct", correct === records.length);
  });
  return trial;
}

export { runTrial as run_trial };
export default runTrial;
