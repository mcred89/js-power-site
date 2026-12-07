import { buildRoutinePlan } from './routineGeneration';
import { routineToCsv, routineToMarkdown } from './routineExports';
import { createRoutine, createRoutineFromTemplate, startWorkoutSession, visibleExercise } from './routines';
import { createRoutineTemplate, duplicateRoutine } from './routineCopies';
import { correctMaxes, refreshAdaptiveProgression } from './routineRecalculation';
import { getPlanUpdateSummary, updateRoutinePlan } from './routineUpdates';
import { updateExercise } from './workoutActions';
import { addBicepsOptions } from './bicepsMigration';
import { exportBackup, parseBackup } from './storageBackup';

const inputs = {
  maxSquat: '315', maxPress: '185', maxDead: '405',
  duration: '5 weeks', mainLiftChoice: 'Low',
  pressWeakPoint: 'Triceps', deadliftWeakPoint: 'Back',
};
const allBiceps = { squatBicepsEnabled: true, pressBicepsEnabled: true, deadliftBicepsEnabled: true };
const noBiceps = { squatBicepsEnabled: false, pressBicepsEnabled: false, deadliftBicepsEnabled: false };
const curls = workout => workout.exercises.filter(exercise => (exercise.generated || exercise).movement === 'Curls');

it('omits biceps by default and stores explicit opt-out settings in new routines', () => {
  const routine = createRoutine('profile', 'New plan', inputs);
  expect(routine.inputs).toMatchObject(noBiceps);
  expect(routine.workouts.every(workout => curls(workout).length === 0)).toBe(true);
  expect(routineToCsv(inputs)).not.toContain('Curls');
  expect(routineToMarkdown(inputs)).not.toContain('Curls');
});

it.each(['squat', 'press', 'deadlift'])('adds curls only to the selected %s days', lift => {
  const routine = createRoutine('profile', 'Biceps plan', { ...inputs, [`${lift}BicepsEnabled`]: true });
  routine.workouts.forEach(workout => {
    expect(curls(workout)).toHaveLength(workout.name.toLowerCase() === lift ? 1 : 0);
    if (workout.name.toLowerCase() === lift) expect(curls(workout)[0].generated).toEqual({
      movement: 'Curls', weight: '', prescription: '3 × 5–20',
    });
  });
});

it.each([
  ['3 weeks', 'Low'], ['3 weeks', 'High'], ['5 weeks', 'Low'], ['5 weeks', 'High'],
])('keeps selected biceps after events and before Tabata across %s %s cycles', (duration, volume) => {
  const options = {
    ...inputs, ...allBiceps, mesoMode: true, includeBackoffSets: true, includeStrongmanDay: true,
    microCycles: [{ duration, volume }, { duration, volume }],
    ...Object.fromEntries(['squat', 'press', 'deadlift'].flatMap(lift => [
      [`${lift}TabataEnabled`, true], [`${lift}EventEnabled`, true],
      [`${lift}EventMovement`, 'Carry'], [`${lift}EventSets`, '3'], [`${lift}EventReps`, '1'],
    ])),
  };
  buildRoutinePlan(options).forEach(cycle => cycle.weeks.flat().forEach(day => {
    if (day.name === 'Strongman') {
      expect(curls(day)).toHaveLength(0);
      return;
    }
    expect(day.exercises.slice(-3).map(exercise => exercise.movement))
      .toEqual(['Strongman event: Carry', 'Curls', 'Tabata sprints']);
    expect(curls(day)).toHaveLength(1);
  }));
});

it('exports curls on the selected days in both CSV and Markdown', () => {
  const options = { ...inputs, squatBicepsEnabled: true, deadliftBicepsEnabled: true };
  const csv = routineToCsv(options).split('\n').filter(line => line.includes('"Curls"'));
  expect(csv).toHaveLength(10);
  expect(csv.every(line => line.includes('"Squat"') || line.includes('"Deadlift"'))).toBe(true);
  expect(routineToMarkdown(options).match(/- Curls · 3 × 5–20/g)).toHaveLength(10);
});

it.each([false, true])('puts added Squat-day curls after Strongman work with Tabata enabled=%s', squatTabataEnabled => {
  const routine = createRoutine('profile', 'Squat events', {
    ...inputs, squatBicepsEnabled: true, squatTabataEnabled,
    squatEventEnabled: true, squatEventMovement: 'Yoke', squatEventSets: '3', squatEventReps: '1',
  });
  const expected = ['Squat', 'Strongman event: Yoke', 'Curls', ...(squatTabataEnabled ? ['Tabata sprints'] : [])];
  expect(routine.workouts[0].exercises.map(exercise => exercise.generated.movement)).toEqual(expected);
  const started = startWorkoutSession(routine, routine.workouts[0].id);
  expect(started.workouts[0].session.exercises.map(exercise => exercise.movement)).toEqual(expected);
});

const oldOrderedRoutine = (curlsLast = false) => {
  const routine = createRoutine('profile', 'Previous order', {
    ...inputs, pressBicepsEnabled: true, pressTabataEnabled: true,
    pressEventEnabled: true, pressEventMovement: 'Log press', pressEventSets: '3', pressEventReps: '5',
  });
  routine.workouts.filter(workout => workout.name === 'Press').forEach(workout => {
    const biceps = curls(workout)[0];
    workout.exercises = [...workout.exercises.filter(exercise => exercise !== biceps)];
    workout.exercises.splice(curlsLast ? workout.exercises.length : 2, 0, biceps);
    // Older Press curls did not have a generated-role marker.
    delete biceps.generatedRole;
  });
  return routine;
};

it.each([false, true])('reorders untouched future curls while preserving every recorded or started snapshot (previously last=%s)', curlsLast => {
  let routine = oldOrderedRoutine(curlsLast);
  routine.workouts[1].completedAt = '2026-12-07T12:00:00.000Z';
  routine = startWorkoutSession(routine, routine.workouts[4].id);
  routine.workouts[7].session = { status: 'paused', exercises: [] };
  routine.workouts[10].skippedAt = '2026-12-07T12:30:00.000Z';
  const oldFuture = routine.workouts[13];
  const before = JSON.stringify(routine);
  const updated = updateRoutinePlan(routine, { pressEventMovement: 'Axle press' });
  [1, 4, 7, 10].forEach(index => expect(updated.workouts[index]).toBe(routine.workouts[index]));
  expect(updated.workouts[13].exercises.map(exercise => exercise.generated.movement))
    .toEqual(['Press', 'Tricep extensions', 'Strongman event: Axle press', 'Curls', 'Tabata sprints']);
  expect(updated.workouts[13].exercises.map(exercise => exercise.id).sort())
    .toEqual(oldFuture.exercises.map(exercise => exercise.id).sort());
  expect(getPlanUpdateSummary(routine, updated).changedWorkouts).toBe(1);
  expect(JSON.stringify(routine)).toBe(before);
});

it.each([false, true])('puts curls before Tabata in copies and templates without changing the source (previously last=%s)', curlsLast => {
  const routine = oldOrderedRoutine(curlsLast);
  const before = JSON.stringify(routine);
  const copied = duplicateRoutine(routine, 'profile', 'Copy');
  const fromTemplate = createRoutineFromTemplate(createRoutineTemplate(routine, 'Template'), 'profile', 'Next');
  [copied, fromTemplate].forEach(plan => plan.workouts.filter(workout => workout.name === 'Press').forEach(workout => {
    expect(workout.exercises.slice(-3).map(exercise => exercise.generated.movement))
      .toEqual(['Strongman event: Log press', 'Curls', 'Tabata sprints']);
  }));
  expect(JSON.stringify(routine)).toBe(before);
});

it('changes biceps days only for untouched future workouts and preserves all snapshots', () => {
  let routine = createRoutine('profile', 'Existing plan', { ...inputs, pressBicepsEnabled: true });
  routine.workouts[0].completedAt = '2026-12-01T12:00:00.000Z';
  routine = startWorkoutSession(routine, routine.workouts[1].id);
  routine.workouts[2].session = { status: 'paused', exercises: [] };
  routine.workouts[3].skippedAt = '2026-12-02T12:00:00.000Z';
  routine.workouts[4].strongmanQueue = [{ id: 'queued', movement: 'Log' }];
  routine.strongmanLog = [{ workoutId: routine.workouts[5].id, movement: 'Carry' }];
  const before = JSON.stringify(routine);
  const updated = updateRoutinePlan(routine, {
    squatBicepsEnabled: true, pressBicepsEnabled: false, deadliftBicepsEnabled: true,
  });
  routine.workouts.slice(0, 6).forEach((workout, index) => expect(updated.workouts[index]).toBe(workout));
  updated.workouts.slice(6).forEach(workout => expect(curls(workout)).toHaveLength(workout.name === 'Press' ? 0 : 1));
  expect(updated.workouts.map(workout => workout.id)).toEqual(routine.workouts.map(workout => workout.id));
  expect(getPlanUpdateSummary(routine, updated).changedWorkouts).toBe(9);
  expect(JSON.stringify(routine)).toBe(before);
});

it.each(['Squat', 'Press', 'Deadlift'])('retains customized %s curls when disabled and reuses them when reenabled', name => {
  let routine = createRoutine('profile', 'Custom biceps', {
    ...inputs, ...allBiceps,
    mesoMode: true, maxProgressionMode: 'adaptive',
    microCycles: [{ duration: '5 weeks', volume: 'Low' }, { duration: '5 weeks', volume: 'High' }],
    squatTabataEnabled: true, pressTabataEnabled: true, deadliftTabataEnabled: true,
  });
  const originalWorkout = routine.workouts.find(workout => workout.name === name);
  const originalCurls = curls(originalWorkout)[0];
  routine = updateExercise(routine, originalWorkout.id, originalCurls.id, {
    movement: 'Hammer curls', weight: '25', prescription: '2 × 12',
  });
  const saved = routine.workouts.find(workout => workout.id === originalWorkout.id);
  let updated = updateRoutinePlan(routine, noBiceps);
  updated = correctMaxes(updated, { maxSquat: '350', maxPress: '200', maxDead: '450' });
  updated = refreshAdaptiveProgression(updated).routine;
  const workout = updated.workouts.find(workout => workout.id === saved.id);
  expect(curls(workout)).toEqual(curls(saved));
  expect(workout.exercises.slice(-2).map(exercise => exercise.generated.movement)).toEqual(['Curls', 'Tabata sprints']);
  expect(updated.workouts.filter(item => item.id !== saved.id).every(item => curls(item).length === 0)).toBe(true);
  updated = updateRoutinePlan(updated, allBiceps);
  const reenabled = updated.workouts.find(item => item.id === saved.id);
  expect(curls(reenabled)).toHaveLength(1);
  expect(curls(reenabled)[0].id).toBe(originalCurls.id);
  expect(visibleExercise(curls(reenabled)[0])).toEqual({ movement: 'Hammer curls', weight: '25', prescription: '2 × 12' });
});

it('preserves biceps selections through copies, templates, and max correction', () => {
  const routine = createRoutine('profile', 'Biceps', { ...inputs, squatBicepsEnabled: true, deadliftBicepsEnabled: true });
  const template = createRoutineTemplate(routine, 'Biceps template');
  [
    duplicateRoutine(routine, 'other', 'Copy'),
    createRoutineFromTemplate(template, 'other', 'Next plan'),
    correctMaxes(routine, { maxSquat: '350' }),
  ].forEach(plan => {
    expect(plan.inputs).toMatchObject({ squatBicepsEnabled: true, pressBicepsEnabled: false, deadliftBicepsEnabled: true });
    expect(plan.workouts.map(workout => curls(workout).length)).toEqual(routine.workouts.map(workout => curls(workout).length));
    const disabled = updateRoutinePlan(plan, noBiceps);
    expect(disabled.workouts.every(workout => curls(workout).length === 0)).toBe(true);
  });
  const restored = parseBackup(exportBackup([{ id: 'profile' }], [routine])).routines[0];
  expect(updateRoutinePlan(restored, noBiceps).workouts.every(workout => curls(workout).length === 0)).toBe(true);
});

it.each(['Squat', 'Deadlift'])('preserves legacy custom %s curls through migration, unrelated recalculation and toggles', name => {
  const routine = createRoutine('profile', 'Legacy custom curls', {
    ...inputs, pressBicepsEnabled: true, mesoMode: true, maxProgressionMode: 'adaptive',
    microCycles: [{ duration: '5 weeks', volume: 'Low' }, { duration: '5 weeks', volume: 'Low' }],
  });
  Object.keys(noBiceps).forEach(key => delete routine.inputs[key]);
  const workout = routine.workouts.find(item => item.name === name);
  const custom = { id: 'custom-curls', generated: { movement: 'Curls', weight: '25', prescription: '4 × 12' }, overrides: {} };
  workout.exercises.push(custom);
  const original = JSON.stringify(routine);
  let updated = addBicepsOptions(routine);
  expect(updated.workouts).toBe(routine.workouts);
  updated = correctMaxes(updated, { maxSquat: '350' });
  updated = refreshAdaptiveProgression(updated).routine;
  updated = updateRoutinePlan(updated, { mainLiftChoice: 'High' });
  expect(curls(updated.workouts.find(item => item.id === workout.id))).toEqual([custom]);
  updated = updateRoutinePlan(updated, { [`${name.toLowerCase()}BicepsEnabled`]: true });
  expect(curls(updated.workouts.find(item => item.id === workout.id))).toHaveLength(2);
  updated = updateRoutinePlan(updated, noBiceps);
  expect(curls(updated.workouts.find(item => item.id === workout.id))).toEqual([custom]);
  expect(JSON.stringify(routine)).toBe(original);
});

it.each([
  { squatBicepsEnabled: 'false' }, { pressBicepsEnabled: 1 }, { deadliftBicepsEnabled: null },
])('rejects invalid biceps settings without changing the routine: %j', changes => {
  const routine = createRoutine('profile', 'Biceps', inputs);
  const before = JSON.stringify(routine);
  expect(() => updateRoutinePlan(routine, changes)).toThrow(/optional exercise/);
  expect(JSON.stringify(routine)).toBe(before);
});
