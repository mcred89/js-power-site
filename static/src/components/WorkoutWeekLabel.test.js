import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { useCalendarDay, WorkoutWeekLabel } from './WorkoutWeekLabel';
import { createRoutine } from '../data/routines';
import { buildPlanCalendar } from '../data/planCalendar';

let root;
let container;

it('labels an empty scheduled rest week with its calendar dates', () => {
  const routine = createRoutine('profile', 'Rest plan', {
    maxSquat: '300', maxPress: '200', maxDead: '400', mainLiftChoice: 'Low',
    duration: '5 weeks', mesoMode: true, deloadInterval: 1,
    microCycles: [{ duration: '5 weeks', volume: 'Low' }, { duration: '3 weeks', volume: 'Low' }],
  });
  const calendarWeek = buildPlanCalendar(routine, '2026-11-16').weeks.find(week => week.isRestWeek);
  expect(routine.workouts.some(workout => workout.isDeload)).toBe(false);
  act(() => root.render(<WorkoutWeekLabel workout={calendarWeek} calendarWeek={calendarWeek} />));
  expect(container.textContent).toBe('Cycle 1 · Deload · Week of 12/21/26');
});

it('keeps a retained legacy deload session labeled as deload in the calendar display', () => {
  const workout = { cycleLabel: 'Cycle 1', weekLabel: 'Deload', isDeload: true };
  const calendarWeek = { ...workout, start: new Date(2026, 11, 21) };
  act(() => root.render(<WorkoutWeekLabel workout={workout} calendarWeek={calendarWeek} />));
  expect(container.textContent).toBe('Cycle 1 · Deload · Week of 12/21/26');
  act(() => root.render(<WorkoutWeekLabel workout={{ ...workout, completedAt: '2026-12-21' }} calendarWeek={calendarWeek} />));
  expect(container.textContent).toBe('Cycle 1 · Deload');
});

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div');
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  jest.useRealTimers();
});

it('pairs the cycle and week with a local calendar date, keeping history free of forecasts', () => {
  const workout = { cycleLabel: 'Cycle 3', weekLabel: 'Week 2' };
  const calendarWeek = { start: new Date(2026, 9, 5) };
  act(() => root.render(<WorkoutWeekLabel workout={workout} calendarWeek={calendarWeek} />));
  expect(container.textContent).toBe('Cycle 3 · Week 2 · Week of 10/05/26');
  expect(container.querySelector('time').dateTime).toBe('2026-10-05');
  act(() => root.render(<WorkoutWeekLabel workout={{ ...workout, completedAt: '2026-10-06' }} calendarWeek={calendarWeek} />));
  expect(container.textContent).toBe('Cycle 3 · Week 2');
});

it('refreshes the calendar after local midnight and after resuming an idle app', () => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date(2026, 9, 4, 23, 59, 59));
  const Day = () => <span>{useCalendarDay()}</span>;
  act(() => root.render(<Day />));
  expect(container.textContent).toBe('2026-10-04');
  act(() => jest.advanceTimersByTime(1000));
  expect(container.textContent).toBe('2026-10-05');
  jest.setSystemTime(new Date(2026, 9, 12, 12));
  act(() => document.dispatchEvent(new Event('visibilitychange')));
  expect(container.textContent).toBe('2026-10-12');
});

it('uses the repaired calendar label for pending sessions while preserving historical labels', () => {
  const workout = { cycleLabel: 'Cycle 2', weekLabel: 'Week 2', session: { status: 'inProgress' } };
  const calendarWeek = { cycleLabel: 'Cycle 2', weekLabel: 'Week 4', start: new Date(2026, 9, 5) };
  act(() => root.render(<WorkoutWeekLabel workout={workout} calendarWeek={calendarWeek} />));
  expect(container.textContent).toBe('Cycle 2 · Week 4 · Week of 10/05/26');
  expect(workout.weekLabel).toBe('Week 2');
  act(() => root.render(<WorkoutWeekLabel workout={{ ...workout, completedAt: '2026-10-06' }} calendarWeek={calendarWeek} />));
  expect(container.textContent).toBe('Cycle 2 · Week 2');
});
