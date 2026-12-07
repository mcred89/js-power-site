import { restoreLegacyEventSlots } from './retiredStrongman';
import { cloneStrongmanCompetition } from './strongman';
import { configuredRestCycles } from './deload';
import { orderWorkoutFinishers } from './biceps';

// Copy and template creation are loaded only from plan actions.
const makeId = () => {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
};

const now = () => new Date().toISOString();

export const duplicateRoutine = (routine, profileId, name) => {
  const timestamp = now();
  return restoreLegacyEventSlots({
    ...routine,
    id: makeId(),
    profileId,
    name,
    inputs: {
      ...routine.inputs,
      microCycles: routine.inputs?.microCycles?.map(cycle => ({ ...cycle })),
      ...(routine.inputs?.liftProgressionModes ? { liftProgressionModes: { ...routine.inputs.liftProgressionModes } } : {}),
      ...(routine.inputs?.strongmanCompetition ? { strongmanCompetition: cloneStrongmanCompetition(routine.inputs.strongmanCompetition) } : {}),
    },
    strongmanLog: [],
    deloadRestCycles: configuredRestCycles(routine.inputs),
    ...(routine.retiredDeloadWorkouts ? { retiredDeloadWorkouts: JSON.parse(JSON.stringify(routine.retiredDeloadWorkouts)) } : {}),
    ...(routine.cycleWeekGroups ? { cycleWeekGroups: JSON.parse(JSON.stringify(routine.cycleWeekGroups)) } : {}),
    workouts: routine.workouts.filter(workout => !(workout.isDeload === true && workout.sourceWeek === 5 &&
      ['Squat', 'Press', 'Deadlift'].includes(workout.name))).map(workout => ({
      ...workout,
      id: makeId(),
      completedAt: null,
      session: null,
      ...(workout.strongmanQueue !== undefined ? { strongmanQueue: [] } : {}),
      effectiveMaxes: workout.effectiveMaxes ? { ...workout.effectiveMaxes } : workout.effectiveMaxes,
      exercises: orderWorkoutFinishers(workout.exercises, workout.name).map(exercise => ({
        ...exercise,
        id: makeId(),
        generated: { ...exercise.generated },
        overrides: { ...exercise.overrides },
      })),
    })),
    archived: false,
    createdAt: timestamp,
    updatedAt: timestamp,
  });
};

export const createRoutineTemplate = (routine, name) => {
  const timestamp = now();
  return {
    id: makeId(),
    name,
    inputs: {
      ...routine.inputs,
      microCycles: routine.inputs?.microCycles?.map(cycle => ({ ...cycle })),
      ...(routine.inputs?.liftProgressionModes ? { liftProgressionModes: { ...routine.inputs.liftProgressionModes } } : {}),
      ...(routine.inputs?.strongmanCompetition ? { strongmanCompetition: cloneStrongmanCompetition(routine.inputs.strongmanCompetition) } : {}),
    },
    createdAt: timestamp,
    updatedAt: timestamp,
  };
};
