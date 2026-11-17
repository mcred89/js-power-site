import { createRoutine } from './routines';
import { duplicateRoutine } from './routineCopies';

it('copies a fresh rest schedule without turning recorded legacy deloads into pending training', () => {
  const routine = createRoutine('profile', 'Original', {
    maxSquat: 300, maxPress: 200, maxDead: 400, mesoMode: true, deloadInterval: 1,
    microCycles: Array.from({ length: 3 }, () => ({ duration: '3 weeks', volume: 'Low' })),
  });
  const historical = { ...routine.workouts[0], id: 'legacy', isDeload: true, sourceWeek: 5,
    weekLabel: 'Deload', completedAt: '2026-11-09T17:00:00.000Z' };
  routine.workouts.splice(9, 0, historical);
  routine.workouts[0].completedAt = '2026-11-02T17:00:00.000Z';
  routine.deloadRestCycles = [1];
  routine.retiredDeloadWorkouts = [{ ...historical, id: 'retired', completedAt: null }];
  const snapshot = JSON.stringify(routine);
  const copy = duplicateRoutine(routine, 'other-profile', 'Fresh copy');
  expect(copy.deloadRestCycles).toEqual([0, 1]);
  expect(copy.workouts).toHaveLength(routine.workouts.length - 1);
  expect(copy.workouts.some(workout => workout.isDeload)).toBe(false);
  expect(copy.workouts.every(workout => !workout.completedAt && !workout.session)).toBe(true);
  expect(copy.retiredDeloadWorkouts).toEqual(routine.retiredDeloadWorkouts);
  copy.deloadRestCycles.push(3);
  copy.retiredDeloadWorkouts[0].exercises[0].overrides.weight = '123';
  expect(JSON.stringify(routine)).toBe(snapshot);
});
