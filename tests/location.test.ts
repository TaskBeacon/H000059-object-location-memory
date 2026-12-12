import { it, expect } from "vitest";
import {parsePsyflowConfig, StimBank, TaskSettings} from "psyflow-web";
import config from "../config/config.yaml?raw";
import { buildTrials } from "../main";
import {cellPosition, generateTrialPlans, summarizeTrials} from "../src/utils";

it("matches the desktop object draw and retains six arrays", () => {
  const [plan] = generateTrialPlans({condition:"suppression", count:1, seed:2026, blockIdx:0});
  expect(plan.assignments.map(a => a.object_code)).toEqual("UM PE TA BA BO MA PL CL LE KE".split(" "));
  expect(cellPosition(3,114)).toEqual([171,171]);
  const parsed = parsePsyflowConfig(config, import.meta.url);
  const settings = TaskSettings.from_dict(parsed.task_config);
  settings.triggers = parsed.trigger_config;
  const trials = buildTrials(settings, new StimBank(parsed.stim_config));
  const arrays = trials.filter(t => !t.exclude_from_reduced);
  expect(arrays).toHaveLength(6);
  expect(arrays.filter(t => t.trial_state.is_practice)).toHaveLength(2);
  for (const trial of arrays) {
    expect(trial.units.find(u => u.unit_label === "study")?.stim_refs).toHaveLength(11);
    expect(trial.units.filter(u => u.unit_label.startsWith("assignment_") && u.export_to_reduced)).toHaveLength(10);
  }
});

it("pools valid RTs and separates incorrect locations and omissions", () => {
  const row = {condition:"silent", assignment_count:10, answered_assignments:2, correct_assignments:1};
  const result = summarizeTrials([{...row, assignment_records:[{response_rt:.5},{response_rt:1}]},
    {...row, answered_assignments:1, assignment_records:[{response_rt:1.5},{response_rt:null}]}]);
  expect(result).toEqual({assignment_accuracy:.1, mislocated_percentage:5, mean_assignment_rt:1, timeout_count:17});
});
