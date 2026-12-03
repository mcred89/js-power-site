import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Simulate } from 'react-dom/test-utils';
import { WorkoutHistoryEditor } from './WorkoutHistoryEditor';
import { confirmNavigation } from '../data/navigationGuard';

const workout = { id: 'w', completedAt: '2026-11-01T12:00:00Z', session: {
  status: 'completed', rpe: 8, exercises: [{ exerciseId: 'e', movement: 'Squat', prescription: '2 x 5',
    sets: [
      { id: 's1', number: 1, status: 'completed', actualWeight: 200, actualReps: 5 },
      { id: 's2', number: 2, status: 'skipped', actualWeight: 200, actualReps: 5 },
    ],
  }],
} };
let container;
let root;
let onSave;
let onCancel;
const button = text => [...container.querySelectorAll('button')].find(item => item.textContent === text);
const click = async text => act(async () => button(text).click());
const change = (label, value) => act(() => Simulate.change(container.querySelector(`[aria-label="${label}"]`), { target: { value } }));
beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  onSave = jest.fn().mockResolvedValue();
  onCancel = jest.fn();
  act(() => root.render(<WorkoutHistoryEditor workout={workout} onSave={onSave} onCancel={onCancel} />));
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  jest.restoreAllMocks();
  global.IS_REACT_ACT_ENVIRONMENT = false;
});

it('keeps edits in a draft and cancels without writing', async () => {
  change('Squat Set 1 weight', '225');
  await click('Clear RPE');
  await click('Cancel');
  expect(onCancel).toHaveBeenCalledTimes(1);
  expect(onSave).not.toHaveBeenCalled();
  expect(workout.session.exercises[0].sets[0].actualWeight).toBe(200);
  expect(workout.session.rpe).toBe(8);
});

it('saves the latest set values, outcomes and cleared RPE with the original snapshot', async () => {
  change('Squat Set 1 weight', '225');
  change('Squat Set 1 reps', '6');
  expect(container.querySelector('[aria-label="Squat Set 2 reps"]').disabled).toBe(true);
  change('Squat Set 2 result', 'completed');
  change('Squat Set 2 reps', '4');
  await click('Clear RPE');
  await click('Save changes');
  expect(onSave).toHaveBeenCalledWith({ rpe: null, exercises: [{ exerciseId: 'e', sets: [
    { id: 's1', status: 'completed', actualWeight: '225', actualReps: '6' },
    { id: 's2', status: 'completed', actualWeight: 200, actualReps: '4' },
  ] }] }, workout);
});

it('guards unsaved navigation and retains corrections on failure for retry', async () => {
  let rejectSave;
  onSave.mockImplementationOnce(() => new Promise((resolve, reject) => { rejectSave = reject; }));
  const confirm = jest.spyOn(window, 'confirm').mockReturnValue(false);
  expect(confirmNavigation()).toBe(false);
  expect(confirm).toHaveBeenCalled();
  change('Squat Set 1 weight', '230');
  await click('7');
  await act(async () => { button('Save changes').click(); container.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
  expect(onSave).toHaveBeenCalledTimes(1);
  expect(button('Cancel').disabled).toBe(true);
  confirm.mockClear();
  expect(confirmNavigation()).toBe(false);
  expect(confirm).not.toHaveBeenCalled();
  await act(async () => rejectSave(new Error('Storage unavailable')));
  expect(container.querySelector('[role="alert"]').textContent).toBe('Storage unavailable');
  expect(container.querySelector('[aria-label="Squat Set 1 weight"]').value).toBe('230');
  expect(button('7').getAttribute('aria-pressed')).toBe('true');
  await click('Save changes');
  expect(onSave).toHaveBeenCalledTimes(2);
});

it('keeps Tabata metrics hidden while allowing its outcome to be corrected', () => {
  const tabata = { ...workout, session: { ...workout.session, exercises: [{
    exerciseId: 't', movement: 'Tabata sprints', plannedWeight: '', prescription: '8 rounds: 20 seconds sprint / 10 seconds rest',
    sets: [{ id: 'ts', number: 1, status: 'skipped', plannedWeight: '', actualWeight: '', plannedReps: '', actualReps: '', tabataTimer: null }],
  }] } };
  act(() => root.render(<WorkoutHistoryEditor key="tabata" workout={tabata} onSave={onSave} onCancel={onCancel} />));
  expect(container.querySelectorAll('input')).toHaveLength(0);
  change('Tabata sprints Set 1 result', 'completed');
  expect(container.textContent).toContain('No set time was recorded');
});

it('shows existing free-text results and sends them unchanged with unrelated corrections', async () => {
  const legacy = { ...workout, session: { ...workout.session, exercises: [{
    ...workout.session.exercises[0], sets: [{ ...workout.session.exercises[0].sets[1], actualWeight: 'BW', actualReps: 'AMRAP' }],
  }] } };
  act(() => root.render(<WorkoutHistoryEditor key="legacy" workout={legacy} onSave={onSave} onCancel={onCancel} />));
  expect(container.querySelector('[aria-label="Squat Set 2 weight"]').value).toBe('BW');
  expect(container.querySelector('[aria-label="Squat Set 2 reps"]').value).toBe('AMRAP');
  await click('7');
  await click('Save changes');
  expect(onSave.mock.calls[0][0]).toMatchObject({ rpe: 7, exercises: [{ sets: [{ actualWeight: 'BW', actualReps: 'AMRAP' }] }] });
});
