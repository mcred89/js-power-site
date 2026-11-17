import { createRoutine } from './routines';
import { routinePlanToCsv } from './routineCsv';

const createPlan = () => createRoutine('profile', 'Rest plan', {
  maxSquat: 300, maxPress: 200, maxDead: 400, mesoMode: true, deloadInterval: 1,
  microCycles: [{ duration: '3 weeks', volume: 'Low' }, { duration: '3 weeks', volume: 'Low' }],
});

it('exports an explicit zero-workout rest row between training cycles', () => {
  const routine = createPlan();
  const csv = routinePlanToCsv(routine);
  const rest = '"Rest plan","Cycle 1","Deload","","Full rest week","","","0 workouts","Rest",""';
  expect(csv.split('\n').filter(row => row.includes('Full rest week'))).toEqual([rest]);
  expect(csv.indexOf(rest)).toBeGreaterThan(csv.lastIndexOf('"Cycle 1","Week 3"'));
  expect(csv.indexOf(rest)).toBeLessThan(csv.indexOf('"Cycle 2","Week 1"'));
  expect(routine.workouts.some(workout => workout.isDeload)).toBe(false);
});

it('does not append rest after the final remaining workout', () => {
  const routine = createPlan();
  routine.workouts = routine.workouts.filter(workout => workout.cycleIndex === 0);
  expect(routinePlanToCsv(routine)).not.toContain('Full rest week');
});

it('exports retained historical deload exercises without claiming zero workouts for that week', () => {
  const routine = createPlan();
  routine.workouts.splice(9, 0, {
    ...routine.workouts[0], id: 'legacy', weekLabel: 'Deload', isDeload: true,
    completedAt: '2026-11-09T17:00:00.000Z',
  });
  const csv = routinePlanToCsv(routine);
  expect(csv).not.toContain('Full rest week');
  expect(csv).toContain('"Deload"');
  expect(csv).toContain('"Completed","2026-11-09T17:00:00.000Z"');
});
