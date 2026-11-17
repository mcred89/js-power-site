import { buildRoutinePlan } from './routineGeneration';
import { adaptiveCycleMaxes, createRoutine, createRoutineFromTemplate, visibleExercise } from './routines';
import { correctMaxes, refreshAdaptiveProgression } from './routineRecalculation';
import { getPlanUpdateSummary, updateRoutinePlan } from './routineUpdates';
import { buildPlanCalendar, localDateKey, workoutWeekText } from './planCalendar';
import { createRoutineTemplate, duplicateRoutine } from './routineCopies';
import { deleteFutureWorkout, updateExercise } from './workoutActions';
import { routineToCsv, routineToMarkdown } from './routineExports';
import { routinePlanToCsv } from './routineCsv';
import { exportBackup, parseBackup } from './storageBackup';

const inputs = {
  maxSquat: '300', maxPress: '200', maxDead: '400',
  duration: '5 weeks', mainLiftChoice: 'Low', includeStrongmanDay: true,
  mesoMode: true, microCycles: Array.from({ length: 6 }, () => ({ duration: '5 weeks', volume: 'Low' })),
  maxProgressionMode: 'fixed', squatIncrement: '10', pressIncrement: '10', deadliftIncrement: '20',
  deloadInterval: 0,
};
const make = changes => createRoutine('profile', 'Deload plan', { ...inputs, ...changes });
const deloads = routine => routine.workouts.filter(workout => workout.isDeload === true);
const deloadCycles = routine => [...new Set(deloads(routine).map(workout => workout.cycleIndex))];
const stage = (routine, cycleIndex, name = 'Squat', sourceWeek = 0) => routine.workouts.find(workout => (
  workout.cycleIndex === cycleIndex && workout.name === name && workout.sourceWeek === sourceWeek
));
const expectOrdered = routine => {
  const sequences = routine.workouts.map(workout => workout.sequence);
  expect(sequences).toEqual([...sequences].sort((a, b) => a - b));
  expect(new Set(sequences).size).toBe(sequences.length);
};

it.each([[1, [0, 1, 2, 3, 4]], [2, [1, 3]], [3, [2]], [0, []]])(
  'adds recovery after each %i microcycles and omits a final deload', (deloadInterval, expected) => {
    const routine = make({ deloadInterval });
    expect(deloadCycles(routine)).toEqual(expected);
    expect(deloads(routine)).toHaveLength(expected.length * 3);
    expect(buildRoutinePlan(routine.inputs)).toHaveLength(6);
    expect(buildPlanCalendar(routine, '2026-11-16').remainingWeeks).toBe(30 + expected.length);
    expect(routine.workouts[routine.workouts.length - 1].isDeload).not.toBe(true);
    expectOrdered(routine);
  },
);

it('does not add recovery after a standalone cycle or a one-cycle mesocycle', () => {
  expect(deloads(make({ mesoMode: false, deloadInterval: 1 }))).toHaveLength(0);
  expect(deloads(make({ microCycles: [inputs.microCycles[0]], deloadInterval: 1 }))).toHaveLength(0);
});

it('uses three light main lifts without back-offs, accessories, events, or finishers', () => {
  const routine = make({
    deloadInterval: 2, includeBackoffSets: true, pressWeakPoint: 'Triceps', deadliftWeakPoint: 'Back',
    squatEventEnabled: true, squatEventMovement: 'Carry', squatEventSets: '3', squatEventReps: '10',
    pressEventEnabled: true, pressEventMovement: 'Log', pressEventSets: '3', pressEventReps: '10',
    deadliftEventEnabled: true, deadliftEventMovement: 'Load', deadliftEventSets: '3', deadliftEventReps: '10',
    squatTabataEnabled: true, pressTabataEnabled: true, deadliftTabataEnabled: true,
  });
  const first = deloads(routine).filter(workout => workout.cycleIndex === 1);
  expect(first.map(workout => workout.name)).toEqual(['Squat', 'Press', 'Deadlift']);
  expect(first.map(workout => workout.exercises.map(exercise => exercise.generated))).toEqual([
    [{ movement: 'Squat', weight: 155, prescription: '3 × 5' }],
    [{ movement: 'Press', weight: 105, prescription: '3 × 5' }],
    [{ movement: 'Deadlift', weight: 210, prescription: '3 × 5' }],
  ]);
  expect(first.every(workout => workout.sourceWeek === 5 && workout.weekIndex === 5 && workout.weekLabel === 'Deload')).toBe(true);
  expect(workoutWeekText(first[0])).toBe('Cycle 2 · Deload');
  expect(stage(routine, 2).effectiveMaxes.maxSquat).toBe(320);
});

it('adds, moves, and removes future deloads while keeping regular workout identity and order', () => {
  const original = make();
  const snapshot = JSON.stringify(original);
  const added = updateRoutinePlan(original, { deloadInterval: 2 });
  const moved = updateRoutinePlan(added, { deloadInterval: 3 });
  const removed = updateRoutinePlan(moved, { deloadInterval: 0 });
  expect(deloadCycles(added)).toEqual([1, 3]);
  expect(deloadCycles(moved)).toEqual([2]);
  expect(deloadCycles(removed)).toEqual([]);
  expect(getPlanUpdateSummary(original, added)).toMatchObject({ addedWorkouts: 6, removedWorkouts: 0 });
  expect(getPlanUpdateSummary(added, moved)).toMatchObject({ addedWorkouts: 3, removedWorkouts: 6 });
  [added, moved, removed].forEach(routine => {
    expect(routine.workouts.filter(workout => !workout.isDeload)).toEqual(original.workouts);
    expectOrdered(routine);
  });
  expect(JSON.stringify(original)).toBe(snapshot);
  expect(updateRoutinePlan(added, { deloadInterval: 2 })).toBe(added);
});

it.each(['completed', 'skipped', 'session', 'queue', 'log'])('does not insert deloads before later %s activity', kind => {
  const original = make();
  const recorded = stage(original, 2);
  if (kind === 'completed') recorded.completedAt = '2026-11-16T12:00:00Z';
  if (kind === 'skipped') recorded.skippedAt = '2026-11-16T12:00:00Z';
  if (kind === 'session') recorded.session = { status: 'paused', note: 'Recorded session' };
  if (kind === 'queue') recorded.strongmanQueue = [{ id: 'queue', note: 'Recorded queue' }];
  if (kind === 'log') original.strongmanLog = [{ id: 'effort', workoutId: recorded.id, date: '2026-11-16' }];
  const updated = updateRoutinePlan(original, { deloadInterval: 1 });
  expect(deloadCycles(updated)).toEqual([2, 3, 4]);
  expect(updated.workouts.find(workout => workout.id === recorded.id)).toBe(recorded);
  expect(updated.strongmanLog).toBe(original.strongmanLog);
});

it('can add recovery after a completed current cycle while preserving completed prescriptions', () => {
  const original = make();
  original.workouts.filter(workout => workout.cycleIndex < 2).forEach(workout => {
    workout.completedAt = '2026-11-16T12:00:00Z';
  });
  const updated = updateRoutinePlan(original, { deloadInterval: 2, maxSquat: '350' });
  expect(deloadCycles(updated)).toEqual([1, 3]);
  original.workouts.filter(workout => workout.completedAt).forEach(workout => {
    expect(updated.workouts.find(candidate => candidate.id === workout.id)).toBe(workout);
  });
  expect(stage(updated, 1, 'Squat', 5).exercises[0].generated.weight).toBe(180);
});

it.each(['completed', 'session'])('preserves the entire current deload after a %s workout when disabling recovery', kind => {
  const original = make({ deloadInterval: 1 });
  const firstDeload = stage(original, 0, 'Squat', 5);
  if (kind === 'completed') firstDeload.completedAt = '2026-11-16T12:00:00Z';
  if (kind === 'session') firstDeload.session = { status: 'inProgress', note: 'Keep all sessions' };
  const updated = updateRoutinePlan(original, { deloadInterval: 0, maxSquat: '350' });
  expect(deloadCycles(updated)).toEqual([0]);
  deloads(original).filter(workout => workout.cycleIndex === 0).forEach(workout => {
    expect(updated.workouts.find(candidate => candidate.id === workout.id)).toBe(workout);
  });
  expect(buildPlanCalendar(updated, '2026-11-16').weeks.some(week => week.weekLabel === 'Deload')).toBe(true);
});

it('preserves exercise overrides and explicit deload deletions through toggles, backup, and max updates', () => {
  let original = make({ deloadInterval: 2 });
  const customized = stage(original, 1, 'Press', 5);
  original = updateExercise(original, customized.id, customized.exercises[0].id, { weight: '95', prescription: '2 × 5' });
  const deleted = stage(original, 3, 'Deadlift', 5);
  original = deleteFutureWorkout(original, deleted.id);
  const saved = parseBackup(exportBackup([{ id: 'profile', name: 'Athlete' }], [original])).routines[0];
  const corrected = correctMaxes(saved, { maxPress: '300', maxDead: '500' });
  expect(visibleExercise(stage(corrected, 1, 'Press', 5).exercises[0])).toMatchObject({ weight: '95', prescription: '2 × 5' });
  expect(stage(corrected, 1, 'Press', 5).exercises[0].generated.weight).toBe(155);
  expect(stage(corrected, 3, 'Deadlift', 5)).toBeUndefined();
  const toggled = updateRoutinePlan(updateRoutinePlan(corrected, { deloadInterval: 0 }), { deloadInterval: 2 });
  expect(stage(toggled, 3, 'Deadlift', 5)).toBeUndefined();
  expect(deloads(toggled)).toHaveLength(5);
});

it('keeps adaptive progression on the original cycle indexes and refreshes future deload prescriptions', () => {
  const original = make({ deloadInterval: 1, maxProgressionMode: 'adaptive' });
  const trained = stage(original, 0);
  trained.completedAt = '2026-11-16T12:00:00Z';
  trained.session = {
    status: 'completed', primaryExerciseId: trained.exercises[0].id, rpe: 10,
    exercises: [{ exerciseId: trained.exercises[0].id, movement: 'Squat', sets: [
      { status: 'completed', actualWeight: 330, actualReps: 1 },
    ] }],
  };
  expect(adaptiveCycleMaxes(original)[1].maxSquat).toBeGreaterThanOrEqual(330);
  const refreshed = refreshAdaptiveProgression(original).routine;
  const recovered = stage(refreshed, 1, 'Squat', 5);
  expect(recovered.exercises[0].generated.weight).toBe(Math.ceil(recovered.effectiveMaxes.maxSquat * .5 / 5) * 5);
  expect(recovered.effectiveMaxes.maxSquat).toBe(stage(refreshed, 1).effectiveMaxes.maxSquat);
  expect(deloadCycles(refreshed)).toEqual([0, 1, 2, 3, 4]);
  expect(refreshed.workouts.find(workout => workout.id === trained.id)).toBe(trained);
  expect(refreshAdaptiveProgression(refreshed).changed).toBe(false);
});

it('updates mixed-duration calendars and changes duration together with the interval', () => {
  const original = make({ microCycles: [
    { duration: '3 weeks', volume: 'Low' },
    { duration: '5 weeks', volume: 'High' },
    { duration: '3 weeks', volume: 'Low' },
  ] });
  const added = updateRoutinePlan(original, { deloadInterval: 1 });
  const before = buildPlanCalendar(original, '2026-11-16');
  const after = buildPlanCalendar(added, '2026-11-16');
  expect(before.remainingWeeks).toBe(11);
  expect(after.remainingWeeks).toBe(13);
  expect(localDateKey(before.end)).toBe('2027-01-31');
  expect(localDateKey(after.end)).toBe('2027-02-14');
  expect(after.byWorkoutId.get(stage(added, 0, 'Squat', 5).id).weekLabel).toBe('Deload');
  expect(localDateKey(after.byWorkoutId.get(stage(added, 1).id).start)).toBe('2026-12-14');
  const expanded = updateRoutinePlan(added, { deloadInterval: 2, microCycles: added.inputs.microCycles.map(cycle => ({ ...cycle, duration: '5 weeks' })) });
  expect(deloadCycles(expanded)).toEqual([1]);
  expect(stage(expanded, 1, 'Squat', 5).weekIndex).toBe(5);
  expect(buildPlanCalendar(expanded, '2026-11-16').remainingWeeks).toBe(16);
  expectOrdered(expanded);
});

it('keeps training weeks fixed once their following deload has started', () => {
  const original = make({ deloadInterval: 1 });
  stage(original, 0, 'Squat', 5).session = { status: 'paused' };
  const updated = updateRoutinePlan(original, { microCycles: original.inputs.microCycles.map(cycle => ({ ...cycle, duration: '3 weeks' })) });
  expect(updated.cycleWeekGroups[0]).toEqual([[0], [1], [2], [3], [4]]);
  expect(stage(updated, 0, 'Squat', 5).weekIndex).toBe(5);
  expect(buildPlanCalendar(updated, '2026-11-16').weeks.filter(week => week.cycleLabel === 'Cycle 1')).toHaveLength(6);
});

it('retains the interval in copies and templates and labels deload exports', () => {
  const original = make({ deloadInterval: 2 });
  const copy = duplicateRoutine(original, 'other-profile', 'Copy');
  const template = createRoutineTemplate(original, 'Template');
  const fromTemplate = createRoutineFromTemplate(template, 'other-profile', 'From template');
  [copy, fromTemplate].forEach(routine => {
    expect(routine.inputs.deloadInterval).toBe(2);
    expect(deloadCycles(routine)).toEqual([1, 3]);
    expect(routine.workouts[0].id).not.toBe(original.workouts[0].id);
  });
  expect(routineToCsv(original.inputs)).toContain('Deload');
  expect(routineToMarkdown(original.inputs)).toContain('### Deload');
  expect(routinePlanToCsv(original)).toContain('"Deload"');
});

it.each([-1, 101, 1.5, 'abc', true, null, ''])('rejects invalid deload interval %p without changing the plan', deloadInterval => {
  const original = make();
  const snapshot = JSON.stringify(original);
  expect(() => updateRoutinePlan(original, { deloadInterval })).toThrow(/deload/i);
  expect(JSON.stringify(original)).toBe(snapshot);
});
