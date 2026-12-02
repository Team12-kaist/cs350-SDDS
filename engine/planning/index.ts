import { GreedyPlanner } from './GreedyPlanner.ts';
import type { Planner } from './Planner.ts';

export type { Planner, PlanningInput, PlanOutput, AvailableDriver } from './Planner.ts';
export { compareOrderPriority, PlanningTimeout } from './Planner.ts';
export { validatePlan } from './validate.ts';

/** Available planning algorithms. Register new algorithms here. */
export const planners: Record<string, () => Planner> = {
  greedy: () => new GreedyPlanner(true),
};

/** Simple algorithm used when the main one fails or exceeds the time limit (AVL-02) */
export const createFallbackPlanner = (): Planner => new GreedyPlanner(false);
