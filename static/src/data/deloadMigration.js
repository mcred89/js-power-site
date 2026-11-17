const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

export const isStrengthPlan = record => {
  if (!record || (record.kind && record.kind !== 'strength') ||
      !record.inputs || typeof record.inputs !== 'object' || Array.isArray(record.inputs)) return false;
  const cycles = record.inputs.mesoMode ? record.inputs.microCycles : [record.inputs];
  return Array.isArray(cycles) && cycles.length > 0 && cycles.every(cycle => (
    cycle && ['3 weeks', '5 weeks'].includes(cycle.duration)
  ));
};

// Deloads are opt-in. Upgrading an existing plan must never insert workouts or
// change recorded history, and opaque records retain their original shape.
export const addDeloadInterval = record => {
  if (!isStrengthPlan(record) || has(record.inputs, 'deloadInterval')) return record;
  return { ...record, inputs: { ...record.inputs, deloadInterval: 0 } };
};

export const addArchivedDeloadInterval = archive => {
  const record = addDeloadInterval(archive?.record);
  return record === archive?.record ? archive : { ...archive, record };
};

export const validateDeloadRecord = record => {
  if (!isStrengthPlan(record)) return;
  const interval = record.inputs.deloadInterval;
  if (has(record.inputs, 'deloadInterval') && (
    !['string', 'number'].includes(typeof interval) || String(interval).trim() === '' ||
    !Number.isInteger(Number(interval)) || Number(interval) < 0 || Number(interval) > 100
  )) throw new Error('The backup contains an invalid deload interval. Use a whole number from 0 to 100.');
  if (has(record, 'deloadRestCycles') && (!Array.isArray(record.deloadRestCycles) ||
      record.deloadRestCycles.some((cycle, index) => !Number.isInteger(cycle) || cycle < 0 ||
        cycle >= (record.inputs.mesoMode ? record.inputs.microCycles.length - 1 : 0) ||
        (index > 0 && cycle <= record.deloadRestCycles[index - 1])))) {
    throw new Error('The backup contains an invalid deload rest schedule.');
  }
  if (has(record, 'retiredDeloadWorkouts') && !Array.isArray(record.retiredDeloadWorkouts)) {
    throw new Error('The backup contains invalid saved deload workouts.');
  }
  if (!Array.isArray(record.workouts)) return;
  record.workouts.forEach(workout => {
    if (workout?.isDeload !== true) return;
    if (!['Squat', 'Press', 'Deadlift'].includes(workout.name) || workout.sourceWeek !== 5 ||
        !Number.isInteger(workout.cycleIndex) || workout.cycleIndex < 0 ||
        !Number.isInteger(workout.weekIndex) || workout.weekIndex < 3 || workout.weekIndex > 5) {
      throw new Error('The backup contains an invalid deload workout schedule.');
    }
  });
};
