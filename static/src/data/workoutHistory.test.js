import { createWorkoutHistoryDraft, updateRecordedWorkout } from './workoutHistory';
import { completeSessionSet, createRoutine, finishWorkoutSession, startWorkoutSession } from './routines';
import { updateExercise } from './workoutActions';
import { exportBackup, parseBackup } from './storageBackup';
import { buildProgressFacts } from './progress';

const startedAt = '2026-01-01T12:00:00.000Z';
const completedAt = '2026-01-01T12:10:00.000Z';
const editedAt = '2026-02-01T12:00:00.000Z';
const inputs = {
  maxSquat: '500', maxPress: '225', maxDead: '600', duration: '3 weeks', mainLiftChoice: 'Low',
};

const completedRoutine = (overrides = {}) => {
  let routine = createRoutine('profile', 'Recorded training', { ...inputs, ...overrides });
  const workoutId = routine.workouts[0].id;
  routine = startWorkoutSession(routine, workoutId, startedAt);
  const exercise = routine.workouts[0].session.exercises[0];
  routine = completeSessionSet(routine, workoutId, exercise.exerciseId, exercise.sets[0].id,
    '2026-01-01T12:02:00.000Z');
  return finishWorkoutSession(routine, workoutId, completedAt);
};

const deepFreeze = value => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
};

it('creates an independent draft and changes only recorded results while retaining snapshots and unknown fields', () => {
  const initial = completedRoutine();
  const workout = initial.workouts[0];
  workout.customHistory = { source: 'import' };
  workout.session.customSession = { notes: 'Keep me' };
  workout.session.exercises[0].sets[0].customSet = { source: 'watch' };
  const original = deepFreeze(initial);
  const draft = createWorkoutHistoryDraft(workout);
  const firstSet = draft.exercises[0].sets[0];
  firstSet.actualWeight = '350.5';
  firstSet.actualReps = '8';
  firstSet.plannedWeight = '999';
  firstSet.completedAt = editedAt;
  draft.exercises[0].movement = 'Changed lift';
  draft.rpe = '8.5';
  const updated = updateRecordedWorkout(original, workout.id, draft, editedAt);
  const saved = updated.workouts[0];
  const set = saved.session.exercises[0].sets[0];

  expect(updated.updatedAt).toBe(editedAt);
  expect(saved).toEqual({
    ...workout,
    session: {
      ...workout.session,
      rpe: 8.5,
      exercises: [{
        ...workout.session.exercises[0],
        sets: [{ ...workout.session.exercises[0].sets[0], actualWeight: '350.5', actualReps: '8' },
          ...workout.session.exercises[0].sets.slice(1)],
      }],
    },
  });
  expect(set.customSet).toBe(workout.session.exercises[0].sets[0].customSet);
  expect(saved.exercises).toBe(workout.exercises);
  expect(saved.effectiveMaxes).toBe(workout.effectiveMaxes);
  expect(updated.workouts.slice(1)).toEqual(original.workouts.slice(1));
  expect(updated.workouts[1]).toBe(original.workouts[1]);
  expect(buildProgressFacts([updated])[0].volume).toBe(350.5 * 8);
  expect(original.workouts[0].session.rpe).toBeNull();
});

it('preserves the routine for an unchanged draft', () => {
  const routine = completedRoutine();
  expect(updateRecordedWorkout(routine, routine.workouts[0].id,
    createWorkoutHistoryDraft(routine.workouts[0]), editedAt)).toBe(routine);
});

it('preserves existing free-text and fractional results when correcting other values', () => {
  const routine = completedRoutine();
  const workout = routine.workouts[0];
  const sets = workout.session.exercises[0].sets;
  sets[0].actualReps = 2.5;
  sets[1].actualWeight = 'BW';
  sets[1].actualReps = 'AMRAP';
  deepFreeze(routine);
  const draft = createWorkoutHistoryDraft(workout);
  draft.rpe = 7;
  draft.exercises[0].sets[0].actualWeight = '250';
  const saved = updateRecordedWorkout(routine, workout.id, draft).workouts[0].session;
  expect(saved.rpe).toBe(7);
  expect(saved.exercises[0].sets[0]).toMatchObject({ actualWeight: '250', actualReps: 2.5 });
  expect(saved.exercises[0].sets[1]).toBe(sets[1]);
  draft.exercises[0].sets[1].actualWeight = 'invalid new text';
  expect(() => updateRecordedWorkout(routine, workout.id, draft)).toThrow('Weight');
});

it('corrects completed and skipped outcomes without fabricating timing or restarting clocks', () => {
  const routine = deepFreeze(completedRoutine());
  const workout = routine.workouts[0];
  const draft = createWorkoutHistoryDraft(workout);
  draft.exercises[0].sets[0].status = 'skipped';
  draft.exercises[0].sets[1].status = 'completed';
  const saved = updateRecordedWorkout(routine, workout.id, draft, editedAt).workouts[0];
  const [skipped, completed, unchanged] = saved.session.exercises[0].sets;

  expect(skipped).toMatchObject({ status: 'skipped', completedAt: null, skippedAt: completedAt,
    skipActionId: null, splitSeconds: null });
  expect(completed).toMatchObject({ status: 'completed', completedAt, skippedAt: null,
    skipActionId: null, splitSeconds: null });
  expect(unchanged).toBe(workout.session.exercises[0].sets[2]);
  expect(saved.completedAt).toBe(completedAt);
  expect(saved.session).toMatchObject({
    status: 'completed', completedAt, startedAt, runningSince: null,
    stoppedAt: workout.session.stoppedAt, elapsedSeconds: workout.session.elapsedSeconds, setTimer: null,
  });
});

it.each([
  ['actualWeight', -1], ['actualWeight', Infinity], ['actualWeight', 'NaN'], ['actualWeight', true],
  ['actualWeight', null], ['actualWeight', undefined], ['actualWeight', {}],
  ['actualReps', -1], ['actualReps', 2.5], ['actualReps', '2.5'], ['actualReps', NaN],
  ['actualReps', []], ['status', 'pending'],
])('rejects invalid %s values (%p) without mutating history', (field, value) => {
  const routine = deepFreeze(completedRoutine());
  const draft = createWorkoutHistoryDraft(routine.workouts[0]);
  draft.exercises[0].sets[0][field] = value;
  expect(() => updateRecordedWorkout(routine, routine.workouts[0].id, draft)).toThrow();
});

it.each([0, 11, -1, Infinity, 'invalid', true, [], undefined])('rejects invalid RPE %p', rpe => {
  const routine = completedRoutine();
  const draft = { ...createWorkoutHistoryDraft(routine.workouts[0]), rpe };
  expect(() => updateRecordedWorkout(routine, routine.workouts[0].id, draft)).toThrow('RPE');
});

it.each(['', 0, '0', '12.5'])('accepts open or nonnegative weights %p', actualWeight => {
  const routine = completedRoutine();
  const draft = createWorkoutHistoryDraft(routine.workouts[0]);
  draft.exercises[0].sets[0] = { ...draft.exercises[0].sets[0], actualWeight, actualReps: '' };
  draft.rpe = '';
  const updated = updateRecordedWorkout(routine, routine.workouts[0].id, draft);
  expect(updated.workouts[0].session.exercises[0].sets[0]).toMatchObject({ actualWeight, actualReps: '' });
  expect(updated.workouts[0].session.rpe).toBeNull();
});

it.each(['missing exercise', 'extra exercise', 'unknown exercise', 'duplicate exercise',
  'missing set', 'extra set', 'unknown set', 'duplicate set'])('rejects a draft with %s', change => {
  const routine = completedRoutine({ squatTabataEnabled: true });
  const draft = createWorkoutHistoryDraft(routine.workouts[0]);
  if (change === 'missing exercise') draft.exercises.pop();
  if (change === 'extra exercise') draft.exercises.push(draft.exercises[0]);
  if (change === 'unknown exercise') draft.exercises[0].exerciseId = 'unknown';
  if (change === 'duplicate exercise') draft.exercises[1].exerciseId = draft.exercises[0].exerciseId;
  const sets = draft.exercises[0].sets;
  if (change === 'missing set') sets.pop();
  if (change === 'extra set') sets.push(sets[0]);
  if (change === 'unknown set') sets[0].id = 'unknown';
  if (change === 'duplicate set') sets[1].id = sets[0].id;
  expect(() => updateRecordedWorkout(routine, routine.workouts[0].id, draft)).toThrow('exercises or sets changed');
});

it('matches identities independently of draft ordering while preserving the stored order', () => {
  const routine = completedRoutine({ squatTabataEnabled: true });
  const draft = createWorkoutHistoryDraft(routine.workouts[0]);
  draft.exercises.reverse();
  draft.exercises.forEach(exercise => exercise.sets.reverse());
  expect(updateRecordedWorkout(routine, routine.workouts[0].id, draft)).toBe(routine);
});

it.each(['missing', 'unfinished', 'legacy', 'inProgress'])('rejects a %s completed-session target', kind => {
  const routine = completedRoutine();
  const workout = routine.workouts[0];
  const draft = createWorkoutHistoryDraft(workout);
  if (kind === 'unfinished') workout.completedAt = null;
  if (kind === 'legacy') workout.session = null;
  if (kind === 'inProgress') workout.session.status = 'inProgress';
  expect(() => updateRecordedWorkout(routine, kind === 'missing' ? 'missing' : workout.id, draft))
    .toThrow('completed session');
});

it.each([false, true])('preserves Tabata metrics and timer data when correcting an outcome (legacy: %p)', legacy => {
  const routine = completedRoutine({ squatTabataEnabled: true });
  const workout = routine.workouts[0];
  const tabata = workout.session.exercises[1].sets[0];
  if (legacy) delete tabata.tabataTimer;
  else tabata.tabataTimer = { elapsedMs: 93000, runningSince: null, soundEnabled: true };
  const draft = createWorkoutHistoryDraft(workout);
  draft.exercises[1].sets[0] = { ...draft.exercises[1].sets[0], status: 'completed',
    actualWeight: '100', actualReps: '20', tabataTimer: { elapsedMs: 0 } };
  const saved = updateRecordedWorkout(routine, workout.id, draft).workouts[0].session.exercises[1].sets[0];
  expect(saved).toMatchObject({ status: 'completed', actualWeight: '', actualReps: '', splitSeconds: null });
  expect(saved.tabataTimer).toBe(tabata.tabataTimer);
  expect(Object.prototype.hasOwnProperty.call(saved, 'tabataTimer')).toBe(!legacy);
});

it('updates adaptive future work without changing completed or active snapshots or manual overrides', () => {
  let routine = completedRoutine({
    mesoMode: true, maxProgressionMode: 'adaptive',
    microCycles: Array.from({ length: 3 }, () => ({ duration: '3 weeks', volume: 'Low' })),
  });
  const otherId = routine.workouts[1].id;
  routine = startWorkoutSession(routine, otherId, startedAt);
  routine = finishWorkoutSession(routine, otherId, completedAt);
  const otherCompleted = routine.workouts[1];
  const laterSquats = routine.workouts.filter(workout => workout.cycleIndex === 1 && workout.name === 'Squat');
  routine = startWorkoutSession(routine, laterSquats[0].id, '2026-01-02T12:00:00.000Z');
  const active = routine.workouts.find(workout => workout.id === laterSquats[0].id);
  routine = updateExercise(routine, laterSquats[1].id, laterSquats[1].exercises[0].id,
    { weight: '365', prescription: '2 × 5' });
  const original = deepFreeze(routine);
  const workout = routine.workouts[0];
  const draft = createWorkoutHistoryDraft(workout);
  draft.exercises[0].sets[0].actualWeight = '405';
  draft.exercises[0].sets[0].actualReps = '10';
  const updated = updateRecordedWorkout(original, workout.id, draft, editedAt);
  const future = updated.workouts.find(item => item.id === laterSquats[1].id);

  expect(updated.updatedAt).toBe(editedAt);
  expect(updated.workouts[1]).toBe(otherCompleted);
  expect(updated.workouts.find(item => item.id === active.id)).toBe(active);
  expect(future.effectiveMaxes.maxSquat).toBe(540);
  expect(future.exercises[0].overrides).toEqual({ weight: '365', prescription: '2 × 5' });
  expect(updated.workouts[0].effectiveMaxes).toBe(workout.effectiveMaxes);
  expect(updated.workouts[0].exercises).toBe(workout.exercises);
  expect(updated.workouts.filter(item => item.cycleIndex === 2 && item.name === 'Squat')
    .every(item => item.effectiveMaxes.maxSquat === 540)).toBe(true);
});

it('keeps corrected results and unknown split times through a backup round trip', () => {
  const routine = completedRoutine();
  const draft = createWorkoutHistoryDraft(routine.workouts[0]);
  draft.rpe = 7;
  draft.exercises[0].sets[1] = { ...draft.exercises[0].sets[1], status: 'completed', actualWeight: '275', actualReps: '8' };
  const updated = updateRecordedWorkout(routine, routine.workouts[0].id, draft);
  const restored = parseBackup(exportBackup([{ id: 'profile', name: 'Alex' }], [updated]));
  expect(restored.routines[0].workouts[0].session).toEqual(updated.workouts[0].session);
});
