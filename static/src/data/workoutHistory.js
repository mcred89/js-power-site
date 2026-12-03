import { refreshAdaptiveProgression } from './routineRecalculation';
import { isTabataRound } from './tabata';

const recordedSession = workout => {
  if (!workout?.completedAt || workout.session?.status !== 'completed' ||
      !Array.isArray(workout.session.exercises)) {
    throw new Error('This workout no longer has a completed session to edit. Reopen its history and try again.');
  }
  return workout.session;
};

export const createWorkoutHistoryDraft = workout => {
  const session = recordedSession(workout);
  return {
    rpe: session.rpe ?? null,
    exercises: session.exercises.map(exercise => ({
      exerciseId: exercise.exerciseId,
      sets: exercise.sets.map(set => ({
        id: set.id,
        status: set.status,
        actualWeight: set.actualWeight ?? '',
        actualReps: set.actualReps ?? '',
      })),
    })),
  };
};

const matchingRecords = (saved, draft, key) => {
  const message = 'The recorded exercises or sets changed. Reopen this workout before saving.';
  if (!Array.isArray(saved) || !Array.isArray(draft) || saved.length !== draft.length) {
    throw new Error(message);
  }
  const byId = new Map(draft.map(record => [record?.[key], record]));
  if (byId.size !== draft.length || new Set(saved.map(record => record[key])).size !== saved.length ||
      saved.some(record => !record[key] || !byId.has(record[key]))) {
    throw new Error(message);
  }
  return byId;
};

const recordedNumber = (value, label, integer = false) => {
  const normalized = typeof value === 'string' ? value.trim() : value;
  if (normalized === '') return '';
  if (!['number', 'string'].includes(typeof normalized) || !Number.isFinite(Number(normalized)) ||
      Number(normalized) < 0 || (integer && !Number.isInteger(Number(normalized)))) {
    throw new Error(`${label} must be ${integer ? 'a whole number' : 'a number'} of zero or more, or blank.`);
  }
  return normalized;
};

const recordedRpe = value => {
  if (value === null || (typeof value === 'string' && value.trim() === '')) return null;
  if (!['number', 'string'].includes(typeof value) || !Number.isFinite(Number(value)) ||
      Number(value) < 1 || Number(value) > 10) {
    throw new Error('Main-lift RPE must be between 1 and 10, or blank.');
  }
  return Number(value);
};

// Corrections change recorded results, never the original prescription or workout
// clocks. An effort marked complete later has no measured split to reconstruct.
export const updateRecordedWorkout = (routine, workoutId, draft, timestamp = new Date().toISOString()) => {
  const workout = routine?.workouts?.find(item => item.id === workoutId);
  const session = recordedSession(workout);
  const rpe = recordedRpe(draft?.rpe);
  const exerciseDrafts = matchingRecords(session.exercises, draft?.exercises, 'exerciseId');
  const exercises = session.exercises.map(exercise => {
    const setDrafts = matchingRecords(exercise.sets, exerciseDrafts.get(exercise.exerciseId).sets, 'id');
    const sets = exercise.sets.map(set => {
      const edited = setDrafts.get(set.id);
      if (!['completed', 'skipped'].includes(edited.status)) {
        throw new Error('Each recorded set must be completed or skipped.');
      }
      const tabata = isTabataRound(exercise, set);
      // The live logger historically allowed text such as BW or AMRAP. Keep
      // untouched results exactly, including skipped sets whose fields are disabled.
      const actualWeight = tabata || edited.actualWeight === set.actualWeight
        ? set.actualWeight : recordedNumber(edited.actualWeight, 'Weight');
      const actualReps = tabata || edited.actualReps === set.actualReps
        ? set.actualReps : recordedNumber(edited.actualReps, 'Reps', true);
      if (set.status === edited.status && set.actualWeight === actualWeight && set.actualReps === actualReps) return set;
      return {
        ...set,
        actualWeight,
        actualReps,
        ...(set.status !== edited.status ? {
          status: edited.status,
          completedAt: edited.status === 'completed' ? workout.completedAt : null,
          skippedAt: edited.status === 'skipped' ? workout.completedAt : null,
          skipActionId: null,
          splitSeconds: null,
        } : {}),
      };
    });
    return sets.every((set, index) => set === exercise.sets[index]) ? exercise : { ...exercise, sets };
  });
  if (rpe === session.rpe && exercises.every((exercise, index) => exercise === session.exercises[index])) return routine;
  const updated = {
    ...routine,
    updatedAt: timestamp,
    workouts: routine.workouts.map(item => item === workout ? {
      ...workout,
      session: { ...session, rpe, exercises },
    } : item),
  };
  return { ...refreshAdaptiveProgression(updated).routine, updatedAt: timestamp };
};
