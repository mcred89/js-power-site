const { expect, test } = require('./fixtures');
const { createProfile, fillMaxes, selectVolume, selectWeakPoints } = require('./helpers');

const storedRoutine = (page, seed = false) => page.evaluate(async addHistory => {
  const database = await new Promise((resolve, reject) => {
    const request = indexedDB.open('mcilroy-method');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction('routines', addHistory ? 'readwrite' : 'readonly');
      const store = transaction.objectStore('routines');
      let routine;
      const request = store.getAll();
      request.onsuccess = () => {
        [routine] = request.result;
        if (addHistory) {
          routine.workouts[0].completedAt = '2026-11-16T17:00:00.000Z';
          routine.workouts.find(workout => workout.cycleIndex === 2 && workout.name === 'Squat')
            .exercises[0].overrides = { weight: '333' };
          store.put(routine);
        }
      };
      transaction.oncomplete = () => resolve(routine);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    database.close();
  }
}, seed);

const openUpdate = async page => {
  await page.getByRole('button', { name: 'Plans', exact: true }).click();
  await page.locator('.plan-card.selected').getByRole('button', { name: 'Update plan', exact: true }).click();
};

test('creates, updates, and removes deload intervals while preserving history and calendar estimates', async ({ page }, testInfo) => {
  test.setTimeout(60000);
  await page.clock.setFixedTime(new Date('2026-11-16T17:00:00.000Z'));
  await createProfile(page, 'Deload Athlete');
  await page.getByRole('button', { name: 'Build a routine' }).click();
  await page.getByLabel('Routine name').fill('Deload intervals');
  await fillMaxes(page);
  await selectVolume(page);
  await selectWeakPoints(page);
  await page.getByLabel('Build a mesocycle from multiple cycles').check();
  await page.getByRole('button', { name: '+ Add microcycle', exact: true }).click();
  await page.getByRole('button', { name: '+ Add microcycle', exact: true }).click();
  for (let index = 0; index < 4; index += 1) {
    await page.locator('.cycle-row').nth(index).locator('select[name="duration"]').selectOption('3 weeks');
  }
  await page.getByLabel('Include deload weeks', { exact: true }).check();
  await expect(page.getByLabel('Deload every (microcycles)', { exact: true })).toHaveValue('2');
  await page.getByRole('button', { name: /Generate plan/ }).click();
  await expect(page.getByText('Routine created on this phone.')).toBeVisible();
  await expect(page.locator('.next-workout .calendar-outlook')).toContainText('13 weeks remaining');

  const original = await storedRoutine(page, true);
  const deload = original.workouts.filter(workout => workout.isDeload);
  expect(deload).toHaveLength(3);
  expect(deload.map(workout => workout.cycleIndex)).toEqual([1, 1, 1]);
  expect(deload.map(workout => workout.weekLabel)).toEqual(['Deload', 'Deload', 'Deload']);
  expect(deload.map(workout => workout.exercises.length)).toEqual([1, 1, 1]);
  expect(deload.map(workout => workout.exercises[0].generated.prescription)).toEqual(['3 × 5', '3 × 5', '3 × 5']);
  const completed = original.workouts[0];
  const customized = original.workouts.find(workout => workout.exercises[0].overrides.weight === '333');
  await page.reload();
  await openUpdate(page);
  await page.getByLabel('Deload every (microcycles)', { exact: true }).fill('1');
  await page.getByRole('button', { name: 'Review changes', exact: true }).click();
  await expect(page.locator('.plan-update-changes')).toContainText('Every 1 microcycle');
  await expect(page.locator('.plan-update-dates')).toContainText('13 weeks remaining');
  await expect(page.locator('.plan-update-dates')).toContainText('15 weeks remaining');
  await expect(page.locator('.plan-update-impact')).toContainText('6 future workouts will be added');
  await expect(page.locator('.plan-update-schedule')).toContainText('Deload');
  expect(await storedRoutine(page)).toEqual(original);
  expect(await page.locator('body').evaluate(element => element.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('deload-review.png'), fullPage: true });
  await page.getByRole('button', { name: 'Save update', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Plans', exact: true })).toBeVisible();

  const updated = await storedRoutine(page);
  expect(updated.inputs.deloadInterval).toBe(1);
  expect(updated.workouts.filter(workout => workout.isDeload)).toHaveLength(9);
  expect(updated.workouts.some(workout => workout.isDeload && workout.cycleIndex === 3)).toBe(false);
  expect(updated.workouts.find(workout => workout.id === completed.id)).toEqual(completed);
  expect(updated.workouts.find(workout => workout.id === customized.id).exercises).toEqual(customized.exercises);
  await page.reload();
  await page.getByRole('button', { name: 'Today', exact: true }).click();
  await expect(page.locator('.next-workout .calendar-outlook')).toContainText('15 weeks remaining');
  expect(await storedRoutine(page)).toEqual(updated);

  await openUpdate(page);
  await page.getByLabel('Include deload weeks', { exact: true }).uncheck();
  await page.getByRole('button', { name: 'Review changes', exact: true }).click();
  await expect(page.locator('.plan-update-impact')).toContainText('9 unstarted workouts will be removed');
  await expect(page.locator('.plan-update-dates')).toContainText('12 weeks remaining');
  await page.getByRole('button', { name: 'Save update', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Plans', exact: true })).toBeVisible();
  const removed = await storedRoutine(page);
  expect(removed.inputs.deloadInterval).toBe(0);
  expect(removed.workouts.some(workout => workout.isDeload)).toBe(false);
  expect(removed.workouts.filter(workout => !workout.isDeload)).toEqual(original.workouts.filter(workout => !workout.isDeload));
  await page.reload();
  await page.getByRole('button', { name: 'Today', exact: true }).click();
  await expect(page.locator('.next-workout .calendar-outlook')).toContainText('12 weeks remaining');
  expect(await storedRoutine(page)).toEqual(removed);
});
