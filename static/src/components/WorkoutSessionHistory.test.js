import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { WorkoutSessionHistory } from './WorkoutSessionHistory';
import { buildProgressFacts } from '../data/progress';
import { routineHistoryCsvRows } from '../data/routineCsv';

it('shows corrected results without fabricating missing split times in history, progress or CSV', () => {
  const workout = { id: 'workout', name: 'Squat', completedAt: '2026-11-01T12:00:00.000Z', session: {
    status: 'completed', primaryExerciseId: 'e', elapsedSeconds: 120, exercises: [{
      exerciseId: 'e', movement: 'Squat', sets: [
        { id: '1', number: 1, status: 'completed', actualWeight: 100, actualReps: 5, splitSeconds: 60 },
        { id: '2', number: 2, status: 'completed', actualWeight: 100, actualReps: 5, splitSeconds: null },
        { id: '3', number: 3, status: 'completed', actualWeight: 100, actualReps: 5, splitSeconds: 120 },
      ],
    }],
  } };
  const routine = { id: 'r', workouts: [workout] };
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    act(() => root.render(<WorkoutSessionHistory workout={workout} />));
    const sets = container.querySelectorAll('.history-set');
    expect(sets[0].textContent).toContain('Split 1:00 · Interval 1:00');
    expect(sets[1].textContent).toContain('Set time not recorded');
    expect(sets[2].textContent).toContain('Split 2:00 · Interval 1:00');
    expect(buildProgressFacts([routine])[0]).toMatchObject({
      volume: 1500, completedSetSplits: [60, 120], setIntervals: [60, 60],
    });
    const rows = routineHistoryCsvRows(routine).map(row => row.split(',').map(value => value.slice(1, -1)));
    expect(rows[2].slice(17, 19)).toEqual(['', '']);
    expect(rows[3].slice(17, 19)).toEqual(['120', '60']);
    // Legacy Strongman days retain their old completed session when returned
    // to the queue. That snapshot is readable but cannot be edited as complete.
    act(() => root.render(<WorkoutSessionHistory workout={{ ...workout, completedAt: null }} onSave={jest.fn()} />));
    expect(container.querySelector('button')).toBeNull();
    expect(container.textContent).toContain('100 lb');
    act(() => root.render(<WorkoutSessionHistory workout={workout} onSave={jest.fn()} />));
    expect(container.querySelector('button').textContent).toBe('Edit recorded workout');
  } finally {
    act(() => root.unmount());
    global.IS_REACT_ACT_ENVIRONMENT = false;
  }
});
