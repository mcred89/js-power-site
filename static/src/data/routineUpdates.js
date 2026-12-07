import { getLiftProgressionMode, MAX_PROGRESSION_MODES } from './routineGeneration';
import { hasExerciseOverrides, isRemovedByShortening, regenerateFutureWorkouts } from './routineRecalculation';
import { applyBatch } from './storage';
import { getSavedWorkoutWeekIndex, isRescheduledCycle, withUpdatedWeekGroups } from './cycleShortening';
import { addDeletedWorkoutStages } from './deletedWorkoutStages';
import { deloadIntervalChanged, updatedRestCycles } from './deload';
import { convertDeloadsToRest } from './restDeloadMigration';
import { buildPlanCalendar } from './planCalendar';

const liftKeys = ['squat', 'press', 'deadlift'];
const editableKeys = [
  'maxSquat', 'maxPress', 'maxDead',
  'maxProgressionMode', 'squatIncrement', 'pressIncrement', 'deadliftIncrement',
  'mainLiftChoice', 'includeBackoffSets', 'pressWeakPoint', 'deadliftWeakPoint',
  'deloadInterval',
  ...liftKeys.flatMap(lift => [
    `${lift}EventEnabled`, `${lift}EventMovement`, `${lift}EventSets`, `${lift}EventReps`,
    `${lift}TabataEnabled`, `${lift}BicepsEnabled`,
  ]),
];
const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
const isBlank = value => value === undefined || value === null || String(value).trim() === '';

const validateDurationChange = (before, after) => {
  if (!['3 weeks', '5 weeks'].includes(after)) {
    throw new Error('Choose a cycle duration of 3 weeks or 5 weeks.');
  }
};

const validateNumber = (value, label, minimum, maximum, integer = false) => {
  const numeric = Number(value);
  if (isBlank(value) || !['string', 'number'].includes(typeof value) || !Number.isFinite(numeric) ||
      numeric < minimum || numeric > maximum || (integer && !Number.isInteger(numeric))) {
    throw new Error(`${label} must be ${integer ? 'a whole number' : 'a number'} from ${minimum} to ${maximum}.`);
  }
};

const validateChoice = (value, choices, label) => {
  if (!choices.includes(value)) throw new Error(`Choose a valid ${label}.`);
};

const updatedInputs = (original, changes) => {
  ['mesoMode', 'includeStrongmanDay'].forEach(key => {
    if (has(changes, key) && Boolean(changes[key]) !== Boolean(original[key])) {
      throw new Error('The workout schedule cannot change after a plan has been created.');
    }
  });
  const inputs = { ...original };
  if (has(changes, 'duration')) {
    validateDurationChange(original.duration, changes.duration);
    inputs.duration = changes.duration;
  }
  editableKeys.forEach(key => {
    if (has(changes, key) && changes[key] !== undefined) inputs[key] = changes[key];
  });
  if (inputs.deloadInterval !== undefined) {
    validateNumber(inputs.deloadInterval, 'Deload interval', 0, 100, true);
    inputs.deloadInterval = Number(inputs.deloadInterval);
  }
  if (has(changes, 'liftProgressionModes') && changes.liftProgressionModes !== undefined) {
    const modes = changes.liftProgressionModes;
    if (!modes || typeof modes !== 'object' || Array.isArray(modes)) {
      throw new Error('Choose valid progression settings for each lift.');
    }
    // Replace the supported overrides (an omitted lift inherits the shared
    // setting), while retaining unknown saved fields for backup compatibility.
    inputs.liftProgressionModes = { ...original.liftProgressionModes };
    liftKeys.forEach(lift => {
      delete inputs.liftProgressionModes[lift];
      if (has(modes, lift)) inputs.liftProgressionModes[lift] = modes[lift];
    });
  }
  if (has(changes, 'microCycles') && changes.microCycles !== undefined) {
    const cycles = original.microCycles || [];
    if (!Array.isArray(changes.microCycles) || changes.microCycles.length !== cycles.length ||
        changes.microCycles.some(cycle => !cycle || typeof cycle !== 'object' || Array.isArray(cycle))) {
      throw new Error('The number of cycles cannot change after a plan has been created.');
    }
    changes.microCycles.forEach((cycle, index) => {
      if (has(cycle, 'duration')) validateDurationChange(cycles[index].duration, cycle.duration);
    });
    inputs.microCycles = cycles.map((cycle, index) => ({
      ...cycle,
      ...(has(changes.microCycles[index], 'duration') ? { duration: changes.microCycles[index].duration } : {}),
      ...(has(changes.microCycles[index], 'volume') ? { volume: changes.microCycles[index].volume } : {}),
    }));
  }

  [
    ['maxSquat', 'Squat max'], ['maxPress', 'Press max'], ['maxDead', 'Deadlift max'],
  ].forEach(([key, label]) => validateNumber(inputs[key], label, 1, 1001));
  const progressionMode = inputs.maxProgressionMode === undefined ? MAX_PROGRESSION_MODES.FIXED : inputs.maxProgressionMode;
  validateChoice(progressionMode, Object.values(MAX_PROGRESSION_MODES), 'max progression');
  if (inputs.liftProgressionModes !== undefined) {
    if (!inputs.liftProgressionModes || typeof inputs.liftProgressionModes !== 'object' || Array.isArray(inputs.liftProgressionModes)) {
      throw new Error('Choose valid progression settings for each lift.');
    }
    liftKeys.forEach(lift => {
      if (has(inputs.liftProgressionModes, lift)) {
        validateChoice(inputs.liftProgressionModes[lift], Object.values(MAX_PROGRESSION_MODES), `${lift} progression`);
      }
    });
  }
  if (inputs.mesoMode) {
    if (!Array.isArray(inputs.microCycles) || !inputs.microCycles.length) throw new Error('This plan has no cycles to update.');
    inputs.microCycles.forEach(cycle => validateChoice(cycle.volume, ['Low', 'High'], 'cycle volume'));
  } else {
    validateChoice(inputs.mainLiftChoice, ['Low', 'High'], 'training volume');
  }
  [
    ['pressWeakPoint', ['', 'Shoulders', 'Triceps']],
    ['deadliftWeakPoint', ['', 'Back', 'Glutes', 'Hamstrings']],
  ].forEach(([key, choices]) => validateChoice(inputs[key] ?? '', choices, 'accessory focus'));

  const booleanKeys = ['includeBackoffSets', ...liftKeys.flatMap(lift => [
    `${lift}EventEnabled`, `${lift}TabataEnabled`, `${lift}BicepsEnabled`,
  ])];
  booleanKeys.forEach(key => {
    if (inputs[key] !== undefined && typeof inputs[key] !== 'boolean') throw new Error('Choose whether to include each optional exercise.');
  });
  liftKeys.forEach(lift => {
    const label = lift.charAt(0).toUpperCase() + lift.slice(1);
    const increment = inputs[`${lift}Increment`];
    // The builder keeps hidden fields when their option is disabled. Validate
    // their stored values only when that option will generate future work.
    if (inputs.mesoMode && getLiftProgressionMode(inputs, lift) === MAX_PROGRESSION_MODES.FIXED && !isBlank(increment)) {
      validateNumber(increment, `${label} increase`, 0, 100);
    }
    const movementKey = `${lift}EventMovement`;
    if (has(changes, movementKey)) {
      if (typeof inputs[movementKey] !== 'string') throw new Error(`${label} event movement must be text.`);
      inputs[movementKey] = inputs[movementKey].trim();
    }
    if (inputs[`${lift}EventEnabled`]) {
      if (typeof inputs[movementKey] !== 'string' || !inputs[movementKey].trim()) {
        throw new Error(`Enter a movement for the ${label.toLowerCase()} day event.`);
      }
      inputs[movementKey] = inputs[movementKey].trim();
    }
    [
      ['Sets', 'sets', 20], ['Reps', 'reps', 100],
    ].forEach(([suffix, description, maximum]) => {
      const value = inputs[`${lift}Event${suffix}`];
      if (inputs[`${lift}EventEnabled`]) {
        validateNumber(value, `${label} event ${description}`, 1, maximum, true);
      }
    });
  });
  return inputs;
};

// Pure plan edit: preserve history and individual overrides while replacing only
// the generated prescriptions for workouts that have never been started.
export const updateRoutinePlan = (routine, changes) => {
  if (!routine || routine.kind === 'strongman' || !routine.inputs || !Array.isArray(routine.workouts)) {
    throw new Error('Choose a strength plan to update.');
  }
  if (!changes || typeof changes !== 'object' || Array.isArray(changes)) throw new Error('Enter the plan settings to update.');
  const inputs = updatedInputs(routine.inputs, changes);
  // Migration covers persisted plans; this also protects legacy records supplied
  // directly by import/preview callers before their first duration change.
  const tracked = addDeletedWorkoutStages(convertDeloadsToRest(routine));
  const scheduled = { ...withUpdatedWeekGroups(tracked, inputs), deloadRestCycles: updatedRestCycles(tracked, inputs) };
  const workouts = regenerateFutureWorkouts(tracked, inputs, scheduled.cycleWeekGroups);
  if (tracked === routine && JSON.stringify(scheduled.deloadRestCycles) === JSON.stringify(routine.deloadRestCycles) &&
      JSON.stringify(inputs) === JSON.stringify(routine.inputs) &&
      workouts.length === routine.workouts.length &&
      workouts.every((workout, index) => workout === routine.workouts[index])) return routine;
  return { ...scheduled, inputs, workouts, updatedAt: new Date().toISOString() };
};

// Keep update-only persistence and conflict handling in the lazy Plans graph.
// Publish only after the guarded write, so failed saves never change the UI's plan.
export const commitPlanUpdate = async (routine, changes, saveRoutine) => {
  if (!routine) throw new Error('This plan is no longer available. Return to Plans and try again.');
  const updated = updateRoutinePlan(routine, changes);
  try {
    await saveRoutine(updated, record => applyBatch({
      puts: { routines: [record] },
      conditions: { routines: [{ key: routine.id, expected: routine }] },
    }), true);
  } catch (error) {
    if (error.name === 'BatchConflictError') {
      throw new Error('This plan changed in another window. Reload Plans and review your changes again.');
    }
    throw error;
  }
};

export const getPlanUpdateSummary = (routine, updatedRoutine, today = new Date()) => {
  const originalIds = new Set(routine.workouts.map(workout => workout.id));
  const added = updatedRoutine.workouts.filter(workout => !originalIds.has(workout.id));
  const updatedById = new Map(updatedRoutine.workouts.map(workout => [workout.id, workout]));
  const loggedIds = new Set((routine.strongmanLog || []).map(entry => entry.workoutId));
  const futureWeeks = new Map();
  updatedRoutine.workouts.forEach(workout => {
    if (workout.completedAt || workout.skippedAt || (!deloadIntervalChanged(routine.inputs, updatedRoutine.inputs) &&
        !isRescheduledCycle(routine.inputs, updatedRoutine.inputs, workout.cycleIndex))) return;
    const weekIndex = getSavedWorkoutWeekIndex(updatedRoutine, workout) ?? workout.weekIndex;
    const key = `${workout.cycleIndex}:${weekIndex}`;
    if (!futureWeeks.has(key)) futureWeeks.set(key, { cycleLabel: workout.cycleLabel, weekLabel: workout.isDeload ? 'Deload' : `Week ${weekIndex + 1}`, workouts: [] });
    futureWeeks.get(key).workouts.push(workout.name);
  });
  const scheduleChanged = deloadIntervalChanged(routine.inputs, updatedRoutine.inputs) ||
    updatedRoutine.workouts.some(workout => isRescheduledCycle(routine.inputs, updatedRoutine.inputs, workout.cycleIndex));
  if (scheduleChanged) (buildPlanCalendar(updatedRoutine, today)?.weeks || []).forEach(week => {
    if (!week.isRestWeek || week.completed) return;
    futureWeeks.set(week.key, { cycleLabel: week.cycleLabel, weekLabel: 'Deload', isRestWeek: true, workouts: [] });
  });
  return routine.workouts.reduce((summary, workout) => {
    const updated = updatedById.get(workout.id);
    if (!updated) {
      summary.removedWorkouts += 1;
      summary.removedByName[workout.name] = (summary.removedByName[workout.name] || 0) + 1;
      summary.removedOverrides += (workout.exercises || []).filter(hasExerciseOverrides).length;
      return summary;
    }
    if (isRemovedByShortening(workout, routine.inputs, updatedRoutine.inputs, updatedRoutine.cycleWeekGroups) &&
        (workout.completedAt || workout.skippedAt || workout.session || workout.strongmanQueue?.length || loggedIds.has(workout.id))) {
      summary.preservedExtraWorkouts += 1;
    }
    if (workout.completedAt || workout.skippedAt) {
      summary.completedWorkouts += 1;
    } else if (workout.session || workout.strongmanQueue?.length) {
      summary.startedWorkouts += 1;
    } else {
      if (updated && JSON.stringify(workout) !== JSON.stringify(updated)) summary.changedWorkouts += 1;
      summary.preservedOverrides += (updated?.exercises || []).filter(hasExerciseOverrides).length;
    }
    return summary;
  }, {
    changedWorkouts: 0, completedWorkouts: 0, startedWorkouts: 0, preservedOverrides: 0,
    addedWorkouts: added.length,
    addedByName: added.reduce((counts, workout) => ({ ...counts, [workout.name]: (counts[workout.name] || 0) + 1 }), {}),
    removedWorkouts: 0, removedByName: {}, removedOverrides: 0, preservedExtraWorkouts: 0,
    futureWeeks: [...futureWeeks.entries()].sort(([left], [right]) => {
      const [leftCycle, leftWeek] = left.split(':').map(Number);
      const [rightCycle, rightWeek] = right.split(':').map(Number);
      return leftCycle - rightCycle || leftWeek - rightWeek;
    }).map(([, week]) => week),
  });
};
