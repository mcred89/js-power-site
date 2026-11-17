import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createRoutine } from '../data/routines';
import { buildPlanCalendar } from '../data/planCalendar';
import { PlanCalendar } from './PlanCalendar';

it('shows a dated full rest week with no workouts between cycles', () => {
  const routine = createRoutine('profile', 'Rest plan', {
    maxSquat: 300, maxPress: 200, maxDead: 400, mesoMode: true, deloadInterval: 1,
    microCycles: [{ duration: '3 weeks', volume: 'Low' }, { duration: '3 weeks', volume: 'Low' }],
  });
  const container = document.createElement('div');
  container.innerHTML = renderToStaticMarkup(<PlanCalendar calendar={buildPlanCalendar(routine, '2026-11-16')} />);
  const weeks = [...container.querySelectorAll('li')].map(item => item.textContent);
  expect(weeks).toHaveLength(7);
  expect(weeks[3]).toBe('Cycle 1 · DeloadFull rest week · 0 workouts · Week of 12/07/26');
  expect(weeks[4]).toBe('Cycle 2 · Week 1Week of 12/14/26');
});
