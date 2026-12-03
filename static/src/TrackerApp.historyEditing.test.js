import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Simulate } from 'react-dom/test-utils';
import TrackerApp from './TrackerApp';
import { createRoutine, startWorkoutSession, completeSessionSet, finishWorkoutSession } from './data/routines';
import { applyBatch, get, getAll, getAllByIndex } from './data/storage';

jest.mock('./data/storage', () => ({
  applyBatch: jest.fn(), get: jest.fn(), getAll: jest.fn(), getAllByIndex: jest.fn(),
  hasPersistentStorage: jest.fn().mockResolvedValue(false), remove: jest.fn(),
  requestPersistentStorage: jest.fn(), save: jest.fn(),
}));
jest.mock('./data/dataWorkerFactory', () => ({ createDataWorker: jest.fn() }));

let container;
let root;
let original;
let stored;
let profile;
let exercise;
const button = text => [...container.querySelectorAll('button')].find(item => item.textContent === text);
const click = async text => act(async () => button(text).click());
const fillWeight = value => act(() => Simulate.change(container.querySelector(`[aria-label="${exercise.movement} Set 1 weight"]`), { target: { value } }));
beforeEach(async () => {
  jest.clearAllMocks();
  global.IS_REACT_ACT_ENVIRONMENT = true;
  window.history.replaceState(null, '');
  let routine = createRoutine('profile', 'Training', { maxSquat: '315', maxPress: '185', maxDead: '405', duration: '5 weeks', mainLiftChoice: 'Low' });
  const id = routine.workouts[0].id;
  routine = startWorkoutSession(routine, id, '2026-11-01T12:00:00.000Z');
  exercise = routine.workouts[0].session.exercises[0];
  routine = completeSessionSet(routine, id, exercise.exerciseId, exercise.sets[0].id, '2026-11-01T12:01:00.000Z');
  routine = finishWorkoutSession(routine, id, '2026-11-01T12:10:00.000Z');
  original = startWorkoutSession(routine, routine.workouts[1].id, '2026-11-02T12:00:00.000Z');
  stored = original;
  profile = { id: 'profile', name: 'Alex', activeRoutineId: routine.id, activeWorkoutRoutineId: routine.id };
  getAll.mockImplementation(store => Promise.resolve(store === 'profiles' ? [profile] : []));
  get.mockImplementation((store, key) => Promise.resolve(store === 'metadata' ? { key, value: profile.id } : stored));
  getAllByIndex.mockImplementation(() => Promise.resolve([stored]));
  applyBatch.mockImplementation(async batch => { stored = batch.puts.routines[0]; });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(<TrackerApp appearance="light" onAppearanceChange={() => {}} />));
  await click('History');
  await act(async () => container.querySelector('.history-workout .workout-card').click());
  await click('Edit recorded workout');
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  global.IS_REACT_ACT_ENVIRONMENT = false;
});

it('publishes only after storage commits and leaves the active session and profile untouched', async () => {
  let finishSave;
  applyBatch.mockImplementationOnce(batch => new Promise(resolve => {
    finishSave = () => { stored = batch.puts.routines[0]; resolve(); };
  }));
  fillWeight('225');
  await click('Save changes');
  expect(stored).toBe(original);
  expect(button('Saving…')).toBeDefined();
  expect(button('Return to workout queue')).toBeUndefined();
  const batch = applyBatch.mock.calls[0][0];
  expect(batch.conditions.routines).toEqual([{ key: original.id, expected: original }]);
  expect(Object.keys(batch.puts)).toEqual(['routines']);
  await act(async () => finishSave());
  expect(container.querySelector('.workout-history-editor')).toBeNull();
  expect(container.querySelector('.session-history').textContent).toContain('225 lb');
  expect(stored.workouts[0].completedAt).toBe(original.workouts[0].completedAt);
  expect(stored.workouts.slice(1)).toEqual(original.workouts.slice(1));
  expect(profile.activeWorkoutRoutineId).toBe(original.id);
});

it.each(['failure', 'conflict'])('retains the draft after a storage %s without publishing it', async kind => {
  applyBatch.mockImplementationOnce(async () => {
    if (kind === 'conflict') stored = { ...stored, notes: 'Other window' };
    throw Object.assign(new Error('Storage unavailable'), { name: kind === 'conflict' ? 'BatchConflictError' : 'Error' });
  });
  fillWeight('230');
  await click('Save changes');
  expect(container.querySelector('[role="alert"]').textContent).toContain(kind === 'conflict' ? 'changed in another window' : 'Storage unavailable');
  expect(container.querySelector(`[aria-label="${exercise.movement} Set 1 weight"]`).value).toBe('230');
  expect(stored.workouts).toBe(original.workouts);
  await click('Cancel');
  expect(container.querySelector('.session-history').textContent).not.toContain('230 lb');
  expect(stored.notes).toBe(kind === 'conflict' ? 'Other window' : undefined);
});
