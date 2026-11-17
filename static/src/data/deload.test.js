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
const deloadCycles = routine => routine.deloadRestCycles;
const stage = (routine, cycleIndex, name = 'Squat', sourceWeek = 0) => routine.workouts.find(workout => (
  workout.cycleIndex === cycleIndex && workout.name === name && workout.sourceWeek === sourceWeek
));
const expectOrdered = routine => {
  const sequences = routine.workouts.map(workout => workout.sequence);
  expect(sequences).toEqual([...sequences].sort((a, b) => a - b));
  expect(new Set(sequences).size).toBe(sequences.length);
};
const legacyDeload = (routine, cycleIndex) => {
  const previous = routine.workouts.filter(workout => workout.cycleIndex === cycleIndex).slice(-1)[0];
  return {
    ...previous, id: `legacy-deload-${cycleIndex}`, sequence: previous.sequence + .5,
    sourceWeek: 5, weekIndex: 5, weekLabel: 'Deload', isDeload: true, name: 'Squat',
    completedAt: null, session: null,
    exercises: [{ id: `legacy-exercise-${cycleIndex}`, generated: { movement: 'Squat', weight: 150, prescription: '3 × 5' }, overrides: {} }],
  };
};

it.each([[1, [0, 1, 2, 3, 4]], [2, [1, 3]], [3, [2]], [0, []]])(
  'adds recovery after each %i microcycles and omits a final deload', (deloadInterval, expected) => {
    const routine = make({ deloadInterval });
    expect(deloadCycles(routine)).toEqual(expected);
    expect(deloads(routine)).toHaveLength(0);
    expect(routine.workouts).toHaveLength(make().workouts.length);
    expect(buildRoutinePlan(routine.inputs)).toHaveLength(6);
    expect(buildPlanCalendar(routine, '2026-11-16').remainingWeeks).toBe(30 + expected.length);
    expect(buildPlanCalendar(routine, '2026-11-16').weeks.filter(week => week.isRestWeek).map(week => week.cycleLabel))
      .toEqual(expected.map(index => `Cycle ${index + 1}`));
    expect(routine.workouts[routine.workouts.length - 1].isDeload).not.toBe(true);
    expectOrdered(routine);
  },
);

it('does not add recovery after a standalone cycle or a one-cycle mesocycle', () => {
  expect(deloads(make({ mesoMode: false, deloadInterval: 1 }))).toHaveLength(0);
  expect(deloads(make({ microCycles: [inputs.microCycles[0]], deloadInterval: 1 }))).toHaveLength(0);
});

it('adds an empty rest week even when back-offs, accessories, events, and finishers are enabled', () => {
  const routine = make({
    deloadInterval: 2, includeBackoffSets: true, pressWeakPoint: 'Triceps', deadliftWeakPoint: 'Back',
    squatEventEnabled: true, squatEventMovement: 'Carry', squatEventSets: '3', squatEventReps: '10',
    pressEventEnabled: true, pressEventMovement: 'Log', pressEventSets: '3', pressEventReps: '10',
    deadliftEventEnabled: true, deadliftEventMovement: 'Load', deadliftEventSets: '3', deadliftEventReps: '10',
    squatTabataEnabled: true, pressTabataEnabled: true, deadliftTabataEnabled: true,
  });
  const plan = buildRoutinePlan(routine.inputs);
  [1, 3].forEach(index => {
    expect(plan[index].deloadWeekIndex).toBe(5);
    expect(plan[index].weeks[5]).toEqual([]);
  });
  expect(plan[5].weeks).toHaveLength(5);
  expect(deloads(routine)).toHaveLength(0);
  expect(routine.workouts.every(workout => workout.sourceWeek < 5)).toBe(true);
  const first = buildPlanCalendar(routine, '2026-11-16').weeks.find(week => week.isRestWeek);
  expect(first).toMatchObject({ isRestWeek: true, empty: true });
  expect(workoutWeekText(first)).toBe('Cycle 2 · Deload');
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
  expect(getPlanUpdateSummary(original, added)).toMatchObject({ addedWorkouts: 0, removedWorkouts: 0 });
  expect(getPlanUpdateSummary(added, moved)).toMatchObject({ addedWorkouts: 0, removedWorkouts: 0 });
  expect(getPlanUpdateSummary(original, added).futureWeeks.filter(week => week.workouts.length === 0)).toHaveLength(2);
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
  expect(deloads(updated)).toHaveLength(0);
});

it.each(['completed', 'session'])('preserves a legacy deload %s snapshot when disabling recovery', kind => {
  const original = make({ deloadInterval: 1 });
  const firstDeload = legacyDeload(original, 0);
  if (kind === 'completed') firstDeload.completedAt = '2026-11-16T12:00:00Z';
  if (kind === 'session') firstDeload.session = { status: 'inProgress', note: 'Keep all sessions' };
  original.workouts = [...original.workouts, firstDeload].sort((left, right) => left.sequence - right.sequence);
  const updated = updateRoutinePlan(original, { deloadInterval: 0, maxSquat: '350' });
  expect(deloads(updated)).toEqual([firstDeload]);
  expect(updated.workouts.find(workout => workout.id === firstDeload.id)).toEqual(firstDeload);
  expect(buildPlanCalendar(updated, '2026-11-16').weeks.some(week => week.weekLabel === 'Deload')).toBe(true);
});

it('preserves training overrides and explicit deletions through rest toggles, backup, and max updates', () => {
  let original = make({ deloadInterval: 2 });
  const customized = stage(original, 1, 'Press', 2);
  original = updateExercise(original, customized.id, customized.exercises[0].id, { weight: '95', prescription: '2 × 5' });
  const deleted = stage(original, 3, 'Deadlift', 2);
  original = deleteFutureWorkout(original, deleted.id);
  const saved = parseBackup(exportBackup([{ id: 'profile', name: 'Athlete' }], [original])).routines[0];
  const corrected = correctMaxes(saved, { maxPress: '300', maxDead: '500' });
  expect(visibleExercise(stage(corrected, 1, 'Press', 2).exercises[0])).toMatchObject({ weight: '95', prescription: '2 × 5' });
  expect(stage(corrected, 3, 'Deadlift', 2)).toBeUndefined();
  const toggled = updateRoutinePlan(updateRoutinePlan(corrected, { deloadInterval: 0 }), { deloadInterval: 2 });
  expect(stage(toggled, 3, 'Deadlift', 2)).toBeUndefined();
  expect(deloads(toggled)).toHaveLength(0);
  expect(deloadCycles(toggled)).toEqual([1, 3]);
});

it('keeps adaptive progression on the original cycle indexes without adding rest prescriptions', () => {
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
  expect(stage(refreshed, 1).effectiveMaxes.maxSquat).toBeGreaterThanOrEqual(330);
  expect(deloads(refreshed)).toHaveLength(0);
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
  expect(after.weeks.filter(week => week.isRestWeek)).toHaveLength(2);
  expect(localDateKey(after.byWorkoutId.get(stage(added, 1).id).start)).toBe('2026-12-14');
  const expanded = updateRoutinePlan(added, { deloadInterval: 2, microCycles: added.inputs.microCycles.map(cycle => ({ ...cycle, duration: '5 weeks' })) });
  expect(deloadCycles(expanded)).toEqual([1]);
  expect(deloads(expanded)).toHaveLength(0);
  expect(buildPlanCalendar(expanded, '2026-11-16').remainingWeeks).toBe(16);
  expectOrdered(expanded);
});

it('keeps training weeks fixed once their following deload has started', () => {
  const original = make({ deloadInterval: 1 });
  const recorded = { ...legacyDeload(original, 0), session: { status: 'paused' } };
  original.workouts = [...original.workouts, recorded].sort((left, right) => left.sequence - right.sequence);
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
    expect(deloads(routine)).toHaveLength(0);
    expect(routine.workouts[0].id).not.toBe(original.workouts[0].id);
  });
  expect(routineToCsv(original.inputs)).toContain('Deload');
  expect(routineToMarkdown(original.inputs)).toContain('### Deload');
  expect(routinePlanToCsv(original)).toContain('"Deload"');
});

const atCycleBreak = () => {
  const routine = make({
    includeStrongmanDay: false, deloadInterval: 1,
    microCycles: [
      { duration: '3 weeks', volume: 'Low' },
      { duration: '3 weeks', volume: 'Low' },
    ],
  });
  routine.workouts.filter(workout => workout.cycleIndex === 0).forEach(workout => {
    workout.completedAt = `2026-11-${String(3 + workout.weekIndex * 7).padStart(2, '0')}T12:00:00Z`;
  });
  return routine;
};

it('keeps the coming rest week in the forecast after the previous cycle is complete', () => {
  const routine = atCycleBreak();
  const calendar = buildPlanCalendar(routine, '2026-11-18');
  const rest = calendar.weeks.find(week => week.isRestWeek);
  expect(localDateKey(rest.start)).toBe('2026-11-23');
  expect(localDateKey(rest.end)).toBe('2026-11-29');
  expect(calendar.currentRestWeek).toBeNull();
  expect(calendar.remainingWeeks).toBe(4);
  expect(localDateKey(calendar.byWorkoutId.get(stage(routine, 1).id).start)).toBe('2026-11-30');
});

it('keeps the rest week after deleted training slots and advances on the correct date', () => {
  let routine = atCycleBreak();
  const removed = routine.workouts.filter(workout => workout.cycleIndex === 0 && workout.weekIndex === 2);
  removed.forEach(workout => { workout.completedAt = null; });
  removed.forEach(workout => { routine = deleteFutureWorkout(routine, workout.id); });

  const before = buildPlanCalendar(routine, '2026-11-16');
  expect(before.currentRestWeek).toBeNull();
  expect(localDateKey(before.weeks.find(week => week.isRestWeek).start)).toBe('2026-11-23');
  expect(localDateKey(before.byWorkoutId.get(stage(routine, 1).id).start)).toBe('2026-11-30');

  const during = buildPlanCalendar(routine, '2026-11-23');
  expect(during.currentRestWeek).toMatchObject({ isRestWeek: true, empty: true, completed: false });
  expect(localDateKey(during.currentRestWeek.end)).toBe('2026-11-29');
  expect(localDateKey(during.byWorkoutId.get(stage(routine, 1).id).start)).toBe('2026-11-30');

  const after = buildPlanCalendar(routine, '2026-11-30');
  expect(after.currentRestWeek).toBeNull();
  expect(after.weeks.find(week => week.isRestWeek).completed).toBe(true);
  expect(after.remainingWeeks).toBe(3);
});

it('starts rest after the latest actual completion when training weeks finish out of order', () => {
  const routine = atCycleBreak();
  routine.workouts.filter(workout => workout.cycleIndex === 0).forEach(workout => {
    workout.completedAt = workout.weekIndex === 0 ? '2026-11-16T12:00:00Z' : '2026-11-02T12:00:00Z';
  });
  const before = buildPlanCalendar(routine, '2026-11-16');
  const rest = before.weeks.find(week => week.isRestWeek);
  expect(rest.completed).toBe(false);
  expect(localDateKey(rest.start)).toBe('2026-11-23');
  expect(localDateKey(rest.end)).toBe('2026-11-29');
  expect(localDateKey(before.byWorkoutId.get(stage(routine, 1).id).start)).toBe('2026-11-30');
  expect(buildPlanCalendar(routine, '2026-11-23').currentRestWeek).toMatchObject({ empty: true, isRestWeek: true });
  expect(buildPlanCalendar(routine, '2026-11-30').currentRestWeek).toBeNull();
});

it.each(['2026-11-23', '2026-11-26', '2026-11-29'])(
  'shows a stable current rest week with zero workouts on %s', today => {
    const routine = atCycleBreak();
    const snapshot = JSON.stringify(routine);
    const calendar = buildPlanCalendar(routine, today);
    expect(calendar.currentRestWeek).toMatchObject({ isRestWeek: true, empty: true });
    expect(localDateKey(calendar.currentRestWeek.start)).toBe('2026-11-23');
    expect(localDateKey(calendar.currentRestWeek.end)).toBe('2026-11-29');
    expect(calendar.remainingWeeks).toBe(4);
    expect(localDateKey(calendar.end)).toBe('2026-12-20');
    expect(JSON.stringify(routine)).toBe(snapshot);
  },
);

it('lets the rest week elapse without a fake completion and never restarts it after an idle gap', () => {
  const routine = atCycleBreak();
  const afterRest = buildPlanCalendar(routine, '2026-11-30');
  expect(afterRest.currentRestWeek).toBeNull();
  expect(afterRest.remainingWeeks).toBe(3);
  expect(localDateKey(afterRest.end)).toBe('2026-12-20');
  expect(localDateKey(afterRest.byWorkoutId.get(stage(routine, 1).id).start)).toBe('2026-11-30');
  const afterGap = buildPlanCalendar(routine, '2026-12-14');
  expect(afterGap.currentRestWeek).toBeNull();
  expect(afterGap.remainingWeeks).toBe(3);
  expect(localDateKey(afterGap.byWorkoutId.get(stage(routine, 1).id).start)).toBe('2026-12-14');
  expect(deloads(routine)).toHaveLength(0);
});

it('ends the current rest notice when the athlete starts the next cycle early', () => {
  const routine = atCycleBreak();
  stage(routine, 1).session = { status: 'inProgress', startedAt: '2026-11-24T12:00:00Z' };
  const calendar = buildPlanCalendar(routine, '2026-11-24');
  expect(calendar.currentRestWeek).toBeNull();
  expect(calendar.remainingWeeks).toBe(3);
  expect(localDateKey(calendar.byWorkoutId.get(stage(routine, 1).id).start)).toBe('2026-11-23');
});

it('omits a historical rest from the remaining schedule when the next cycle has started', () => {
  const routine = atCycleBreak();
  stage(routine, 1).session = { status: 'inProgress', startedAt: '2026-11-24T12:00:00Z' };
  const updated = updateRoutinePlan(routine, { deloadInterval: 0 });
  expect(updated.deloadRestCycles).toEqual([0]);
  expect(getPlanUpdateSummary(routine, updated, '2026-11-24').futureWeeks.some(week => week.isRestWeek)).toBe(false);
});

it('includes only an unelapsed rest in a remaining schedule preview', () => {
  const routine = atCycleBreak();
  const updated = updateRoutinePlan(routine, {
    microCycles: [routine.inputs.microCycles[0], { duration: '5 weeks', volume: 'Low' }],
  });
  expect(getPlanUpdateSummary(routine, updated, '2026-11-23').futureWeeks.filter(week => week.isRestWeek)).toHaveLength(1);
  expect(getPlanUpdateSummary(routine, updated, '2026-11-30').futureWeeks.some(week => week.isRestWeek)).toBe(false);
});

it.each([-1, 101, 1.5, 'abc', true, null, ''])('rejects invalid deload interval %p without changing the plan', deloadInterval => {
  const original = make();
  const snapshot = JSON.stringify(original);
  expect(() => updateRoutinePlan(original, { deloadInterval })).toThrow(/deload/i);
  expect(JSON.stringify(original)).toBe(snapshot);
});
