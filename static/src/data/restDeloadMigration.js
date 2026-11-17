import { deloadInterval, hasDeloadAfterCycle } from './deload';
import { isStrengthPlan } from './deloadMigration';

const knownDeload = workout => workout?.isDeload === true && workout.sourceWeek === 5 &&
  Number.isInteger(workout.cycleIndex) && workout.cycleIndex >= 0 &&
  Number.isInteger(workout.weekIndex) && workout.weekIndex >= 3 && workout.weekIndex <= 5 &&
  ['Squat', 'Press', 'Deadlift'].includes(workout.name);

// Convert the shipped light-workout deload into calendar space. Retain removed
// prescriptions in backup metadata, including every custom field and override.
export const convertDeloadsToRest = record => {
  if (!isStrengthPlan(record) || !Array.isArray(record.workouts) ||
      Object.prototype.hasOwnProperty.call(record, 'deloadRestCycles')) return record;
  const legacy = record.workouts.filter(knownDeload);
  if (!legacy.length && !deloadInterval(record.inputs)) return record;
  if (Object.prototype.hasOwnProperty.call(record, 'retiredDeloadWorkouts') && !Array.isArray(record.retiredDeloadWorkouts)) return record;
  const loggedIds = new Set((Array.isArray(record.strongmanLog) ? record.strongmanLog : []).map(entry => entry.workoutId));
  const recorded = workout => Boolean(workout?.completedAt || workout?.skippedAt || workout?.session ||
    workout?.strongmanQueue?.length || loggedIds.has(workout?.id));
  const legacyCycles = new Set(legacy.map(workout => workout.cycleIndex));
  const cycleCount = record.inputs.mesoMode ? record.inputs.microCycles.length : 1;
  const activity = record.workouts.filter(recorded);
  const deloadRestCycles = [];
  for (let cycleIndex = 0; cycleIndex < cycleCount - 1; cycleIndex += 1) {
    const hasFollowingWork = record.workouts.some(workout => !knownDeload(workout) && workout.cycleIndex > cycleIndex);
    if (hasFollowingWork && (legacyCycles.has(cycleIndex) || (hasDeloadAfterCycle(record.inputs, cycleIndex) &&
        !activity.some(workout => workout.cycleIndex > cycleIndex)))) deloadRestCycles.push(cycleIndex);
  }
  const retired = record.workouts.filter(workout => knownDeload(workout) && !recorded(workout));
  const retiredIds = new Set(retired);
  return {
    ...record,
    deloadRestCycles,
    ...(retired.length ? {
      workouts: record.workouts.filter(workout => !retiredIds.has(workout)),
      retiredDeloadWorkouts: [...(Array.isArray(record.retiredDeloadWorkouts) ? record.retiredDeloadWorkouts : []), ...retired],
    } : {}),
  };
};

export const convertArchivedDeloadsToRest = archive => {
  const record = convertDeloadsToRest(archive?.record);
  return record === archive?.record ? archive : { ...archive, record };
};
