export const deloadInterval = inputs => Number(inputs?.deloadInterval || 0);

export const hasDeloadAfterCycle = (inputs, cycleIndex) => {
  const interval = deloadInterval(inputs);
  return Boolean(inputs?.mesoMode) && Number.isInteger(interval) && interval > 0 && interval <= 100 &&
    cycleIndex < (inputs.microCycles?.length || 0) - 1 && (cycleIndex + 1) % interval === 0;
};

export const deloadIntervalChanged = (before, after) => deloadInterval(before) !== deloadInterval(after);

export const configuredRestCycles = inputs => (inputs?.microCycles || [])
  .flatMap((cycle, index) => hasDeloadAfterCycle(inputs, index) ? [index] : []);

export const updatedRestCycles = (routine, inputs) => {
  const recorded = workout => Boolean(workout.completedAt || workout.skippedAt || workout.session ||
    workout.strongmanQueue?.length || (routine.strongmanLog || []).some(entry => entry.workoutId === workout.id));
  const activity = routine.workouts.filter(recorded);
  const protectedCycle = index => activity.some(workout => workout.cycleIndex > index ||
    (workout.cycleIndex === index && workout.isDeload === true));
  const existing = routine.deloadRestCycles || [];
  if (!deloadIntervalChanged(routine.inputs, inputs)) return existing;
  return [...new Set([
    ...existing.filter(protectedCycle),
    ...configuredRestCycles(inputs).filter(index => !protectedCycle(index) &&
      routine.workouts.some(workout => workout.cycleIndex > index)),
  ])].sort((a, b) => a - b);
};
