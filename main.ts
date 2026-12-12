import { StimBank, SubInfo, TaskSettings, TrialBuilder, mountTaskApp, next_trial_id, parsePsyflowConfig, reset_trial_counter, set_trial_context, type CompiledTrial } from "psyflow-web";

import { runTrial } from "./src/run_trial";
import { generateTrialPlans, summarizeTrials, type EncodingCondition, type TrialPlan } from "./src/utils";

const TASK_ID = "H000059-object-location-memory";
const TASK_NAME = "Object-Location Memory Task";
const TASK_DESCRIPTION = "Browser companion for the canonical T000059 Object-Location Memory Task.";
type SettingsView = TaskSettings & Record<string, unknown>;

async function loadConfig() {
  const response = await fetch(new URL("./config/config.yaml", import.meta.url));
  if (!response.ok) throw new Error(`Failed to load config: ${response.status} ${response.statusText}`);
  return parsePsyflowConfig(await response.text(), import.meta.url);
}

function waitTrial(stimBank: StimBank, id: string, stimId: string): CompiledTrial {
  const trial = new TrialBuilder({ trial_id: id, block_id: id, trial_index: -1, condition: id });
  const unit = trial.unit(id).addStim(stimBank.get(stimId));
  set_trial_context(unit, { trial_id: trial.trial_id, phase: id, deadline_s: null, valid_keys: ["space"], block_id: id, condition_id: id, task_factors: { stage: id }, stim_id: stimId });
  unit.waitAndContinue({ keys: ["space"] });
  return trial.excludeFromReduced().build();
}

function planTrial(settings: SettingsView, stimBank: StimBank, plan: TrialPlan, blockId: string): CompiledTrial {
  const trial = new TrialBuilder({ trial_id: next_trial_id(), block_id: blockId, trial_index: plan.trial_index_in_block, condition: plan.condition });
  runTrial(trial, plan, { settings, stimBank });
  return trial.build();
}

function blockSummary(stimBank: StimBank, condition: EncodingCondition, blockIdx: number): CompiledTrial {
  const id = `block_summary_${condition}`;
  const trial = new TrialBuilder({ trial_id: id, block_id: id, trial_index: 9000 + blockIdx, condition: "block_summary" });
  const unit = trial.unit("block_summary").addStim((_, runtime) => {
    const rows = runtime.getReducedRows().filter((row) => row.block_id === `block_${condition}`);
    const summary = summarizeTrials(rows);
    return stimBank.get_and_format("block_break", {
      condition_name: condition,
      ...summary,
    });
  });
  set_trial_context(unit, { trial_id: trial.trial_id, phase: "block_summary", deadline_s: null, valid_keys: ["space"], block_id: id, condition_id: id, task_factors: { stage: "block_summary", condition, block_idx: blockIdx }, stim_id: "block_break" });
  unit.waitAndContinue({ keys: ["space"] });
  return trial.excludeFromReduced().build();
}

function goodbye(stimBank: StimBank): CompiledTrial {
  const trial = new TrialBuilder({ trial_id: "good_bye", block_id: "good_bye", trial_index: 9999, condition: "good_bye" });
  const unit = trial.unit("good_bye").addStim((_, runtime) => {
    const summary = summarizeTrials(runtime.getReducedRows());
    return stimBank.get_and_format("good_bye", {
      ...summary,
      mean_rt_label: summary.mean_assignment_rt == null ? "n/a" : summary.mean_assignment_rt.toFixed(3) + " s"
    });
  });
  set_trial_context(unit, { trial_id: trial.trial_id, phase: "good_bye", deadline_s: null, valid_keys: ["space"], block_id: "good_bye", condition_id: "good_bye", task_factors: { stage: "good_bye" }, stim_id: "good_bye" });
  unit.waitAndContinue({ keys: ["space"] });
  return trial.excludeFromReduced().build();
}

export function buildTrials(settings: SettingsView, stimBank: StimBank): CompiledTrial[] {
  reset_trial_counter();
  const seed = Number(settings.random_seed ?? settings.overall_seed ?? 2026);
  const scoredCount = Number(settings.trial_per_block ?? 2);
  const practiceCount = Number(settings.practice_trials_per_condition ?? 1);
  const configuredOrder = Array.isArray(settings.condition_order) ? settings.condition_order.map(String) : ["suppression", "silent"];
  const conditionOrder = configuredOrder.filter((value): value is EncodingCondition => value === "suppression" || value === "silent");
  const trials: CompiledTrial[] = [waitTrial(stimBank, "instruction", "instruction_text")];
  conditionOrder.forEach((condition, blockIdx) => {
    trials.push(waitTrial(stimBank, `${condition}_intro`, `${condition}_intro`));
    const practice = generateTrialPlans({ condition, count: practiceCount, seed, blockIdx, isPractice: true });
    trials.push(...practice.map((plan) => planTrial(settings, stimBank, plan, `practice_${condition}`)));
    const scored = generateTrialPlans({ condition, count: scoredCount, seed, blockIdx });
    trials.push(...scored.map((plan) => planTrial(settings, stimBank, plan, `block_${condition}`)));
    if (blockIdx < conditionOrder.length - 1) trials.push(blockSummary(stimBank, condition, blockIdx));
  });
  trials.push(goodbye(stimBank));
  return trials;
}

export async function main(root: HTMLElement): Promise<unknown> {
  const parsed = await loadConfig();
  const settings = TaskSettings.from_dict(parsed.task_config) as SettingsView;
  settings.triggers = parsed.trigger_config;
  const subInfo = new SubInfo(parsed.subform_config);
  // Decode unique images before the first timed trial, including cues used later.
  const urls = new Set<string>();
  for (const spec of Object.values(parsed.stim_config)) {
    if (spec.type === "image") urls.add(spec.image);
  }
  await Promise.all([...urls].map(async url => {
    const image = new Image();
    image.src = url;
    await image.decode();
  }));
  const stimBank = new StimBank(parsed.stim_config);
  return mountTaskApp({ root, task_id: TASK_ID, task_name: TASK_NAME, task_description: TASK_DESCRIPTION, settings, subInfo, stimBank, buildTrials: () => buildTrials(settings, stimBank) });
}

export default main;

