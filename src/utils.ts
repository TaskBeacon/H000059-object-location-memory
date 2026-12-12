import { PythonRandom } from "psyflow-web";

export type EncodingCondition = "suppression" | "silent";
export type Assignment = {
  object_name: string;
  object_code: string;
  grid_index: number;
  correct_key: string;
};
export type TrialPlan = {
  condition: EncodingCondition;
  condition_id: string;
  trial_index_in_block: number;
  is_practice: boolean;
  assignments: Assignment[];
  query_order: number[];
  study_grid: string;
  marker_grid: string;
  trial_seed: number;
};

export const OBJECTS: ReadonlyArray<readonly [string, string]> = [
  ["banana", "BA"], ["bell", "BE"], ["book", "BO"], ["letter", "LE"], ["paper clip", "CL"],
  ["cupboard", "CU"], ["tree", "TR"], ["clock", "CK"], ["light bulb", "BU"], ["umbrella", "UM"],
  ["telephone", "PH"], ["airplane", "PL"], ["pencil", "PE"], ["key", "KE"], ["padlock", "LO"],
  ["trash can", "BI"], ["water tap", "TA"], ["bicycle", "BC"], ["magnet", "MA"]
];
export const POSITION_KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"] as const;
const LAYOUTS: number[][] = [
  [0, 1, 3, 4, 6, 7, 8, 10, 13, 15],
  [0, 2, 3, 5, 6, 8, 9, 11, 12, 14],
  [1, 2, 4, 5, 7, 8, 10, 11, 13, 14],
  [0, 1, 4, 6, 7, 9, 10, 12, 14, 15],
  [1, 3, 4, 5, 8, 9, 11, 12, 13, 15],
  [0, 2, 5, 6, 7, 8, 10, 11, 12, 15]
];

function shuffled<T>(rng: PythonRandom, values: T[]): T[] {
  return rng.shuffle([...values]);
}

function renderGrid(values: Map<number, string>): string {
  const rows: string[] = [];
  const border = `+${Array(4).fill("------").join("+")}+`;
  for (let row = 0; row < 4; row += 1) {
    rows.push(border);
    const cells: string[] = [];
    for (let column = 0; column < 4; column += 1) {
      const value = values.get(row * 4 + column) ?? "";
      const left = Math.floor((6 - value.length) / 2);
      const right = 6 - value.length - left;
      cells.push(`|${" ".repeat(left)}${value}${" ".repeat(right)}`);
    }
    rows.push(`${cells.join("")}|`);
  }
  rows.push(border);
  return rows.join("\n");
}

export function generateTrialPlans(options: {
  condition: EncodingCondition;
  count: number;
  seed: number;
  blockIdx: number;
  isPractice?: boolean;
}): TrialPlan[] {
  if (!(["suppression", "silent"] as string[]).includes(options.condition)) throw new Error(`Unknown condition: ${options.condition}`);
  if (options.count < 0) throw new Error("Trial count must be non-negative.");
  const plans: TrialPlan[] = [];
  for (let trialIndex = 0; trialIndex < options.count; trialIndex += 1) {
    const trialSeed = options.seed + options.blockIdx * 1009 + trialIndex * 97 + (options.isPractice ? 1 : 5003);
    const rng = new PythonRandom(trialSeed);
    // Python sample() uses a shrinking pool for ten draws out of nineteen.
    const pool = [...OBJECTS];
    const chosenObjects = Array.from({length: 10}, () => {
      const i = rng.randBelow(pool.length);
      const item = pool[i];
      pool[i] = pool[pool.length - 1];
      pool.pop();
      return item;
    });
    const layoutIndex = (options.blockIdx * 3 + trialIndex + (options.isPractice ? 2 : 0)) % LAYOUTS.length;
    const occupiedIndices = shuffled(rng, [...LAYOUTS[layoutIndex]]);
    const sortedIndices = [...occupiedIndices].sort((a, b) => a - b);
    const studyValues = new Map<number, string>();
    const markerValues = new Map<number, string>();
    const assignments: Assignment[] = chosenObjects.map(([objectName, objectCode], objectIndex) => {
      const gridIndex = occupiedIndices[objectIndex];
      const correctKey = POSITION_KEYS[sortedIndices.indexOf(gridIndex)];
      studyValues.set(gridIndex, objectCode);
      markerValues.set(gridIndex, correctKey);
      return { object_name: objectName, object_code: objectCode, grid_index: gridIndex, correct_key: correctKey };
    });
    const queryOrder = shuffled(rng, Array.from({ length: 10 }, (_, index) => index));
    plans.push({
      condition: options.condition,
      condition_id: `object_position_${options.condition}`,
      trial_index_in_block: trialIndex,
      is_practice: Boolean(options.isPractice),
      assignments,
      query_order: queryOrder,
      study_grid: renderGrid(studyValues),
      marker_grid: renderGrid(markerValues),
      trial_seed: trialSeed
    });
  }
  return plans;
}

function bool(value: unknown): boolean {
  return value === true || value === 1 || String(value).toLowerCase() === "true";
}

export function summarizeTrials(rows: Array<Record<string, unknown>>): { assignment_accuracy: number; mislocated_percentage: number; mean_assignment_rt: number | null; timeout_count: number } {
  const scored = rows.filter((row) => !bool(row.is_practice) && (["suppression", "silent"] as string[]).includes(String(row.condition)));
  const totalItems = scored.reduce((sum, row) => sum + Number(row.assignment_count ?? 0), 0);
  const totalCorrect = scored.reduce((sum, row) => sum + Number(row.correct_assignments ?? 0), 0);
  const accuracy = totalItems ? totalCorrect / totalItems : 0;
  const answered = scored.reduce((n, row) => n + Number(row.answered_assignments), 0);
  const rts = scored.flatMap(row => (row.assignment_records as Array<{response_rt: number | null}>)
    .map(record => record.response_rt).filter((x): x is number => typeof x === "number" && Number.isFinite(x)));
  return {
    assignment_accuracy: accuracy,
    mislocated_percentage: totalItems ? (100 * (answered - totalCorrect)) / totalItems : 0,
    mean_assignment_rt: rts.length ? rts.reduce((sum, value) => sum + value, 0) / rts.length : null,
    timeout_count: totalItems - answered
  };
}

export function cellPosition(index: number, step: number): [number, number] {
  if (!Number.isInteger(index) || index < 0 || index >= 16) throw Error("Grid index out of bounds");
  return [(index % 4 - 1.5) * step, (1.5 - Math.floor(index / 4)) * step];
}
