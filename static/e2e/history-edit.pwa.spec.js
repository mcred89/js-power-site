const { test, expect } = require('./fixtures');
const { createProfile, createRoutine } = require('./helpers');

const readTraining = page => page.evaluate(async () => {
  const database = await new Promise((resolve, reject) => {
    const request = indexedDB.open('mcilroy-method');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    const read = store => new Promise((resolve, reject) => {
      const request = database.transaction(store).objectStore(store).getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const [routines, profiles] = await Promise.all([read('routines'), read('profiles')]);
    return { routine: routines[0], profiles };
  } finally {
    database.close();
  }
});

const openHistoryWorkout = async (page, testInfo) => {
  await page.getByRole('button', { name: 'History', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'History', exact: true })).toBeVisible();
  await page.locator('.history-workout .workout-card').click();
  const edit = page.getByRole('button', { name: 'Edit recorded workout', exact: true });
  const returnToQueue = page.getByRole('button', { name: 'Return to workout queue', exact: true });
  await returnToQueue.scrollIntoViewIfNeeded();
  const lastCard = await page.locator('.history-exercise').last().boundingBox();
  const editBox = await edit.boundingBox();
  const returnBox = await returnToQueue.boundingBox();
  expect(editBox.y - (lastCard.y + lastCard.height)).toBeGreaterThanOrEqual(24);
  expect(returnBox.y - (editBox.y + editBox.height)).toBeGreaterThanOrEqual(12);
  expect(editBox.x).toBe(returnBox.x);
  expect(editBox.width).toBe(returnBox.width);
  expect(returnBox.y + returnBox.height).toBeLessThanOrEqual(page.viewportSize().height);
  if (testInfo) {
    const theme = await page.locator('html').getAttribute('data-theme');
    for (const appearance of ['light', 'dark']) {
      await page.evaluate(value => { document.documentElement.dataset.theme = value; }, appearance);
      await testInfo.attach(`recorded-workout-actions-${appearance}`, { body: await page.screenshot(), contentType: 'image/png' });
    }
    await page.evaluate(value => { document.documentElement.dataset.theme = value; }, theme);
  }
  await page.getByRole('button', { name: 'Edit recorded workout', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Edit recorded workout', exact: true })).toBeVisible();
};

test('corrects recorded sets and RPE without reopening the workout or changing another active session', async ({ page }, testInfo) => {
  await createProfile(page);
  await createRoutine(page);
  await page.locator('.workout-card').filter({
    has: page.locator('strong').filter({ hasText: /^Press$/ }),
  }).first().click();
  await page.getByRole('button', { name: 'Start workout', exact: true }).click();
  await page.getByRole('button', { name: 'Complete set', exact: true }).click();
  await page.getByRole('button', { name: 'Finish workout', exact: true }).click();
  const finish = page.getByRole('dialog', { name: 'Finish this workout?' });
  await finish.getByRole('button', { name: '8', exact: true }).click();
  await finish.getByRole('button', { name: 'Finish workout', exact: true }).click();
  await expect(page.getByText('Workout complete', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Done', exact: true }).click();

  // Correcting a past result must also work while today's workout is active.
  await page.getByRole('button', { name: 'Open workout', exact: true }).click();
  await page.getByRole('button', { name: 'Start workout', exact: true }).click();
  await page.getByRole('button', { name: /Leave/ }).click();
  const original = await readTraining(page);
  const recorded = original.routine.workouts.find(workout => workout.completedAt);
  expect(original.routine.workouts.some(workout => workout.session?.status === 'inProgress')).toBe(true);
  const completedExercise = recorded.session.exercises.find(exercise => exercise.sets.some(set => set.status === 'completed'));
  const completedSet = completedExercise.sets.find(set => set.status === 'completed');
  const skippedExercise = recorded.session.exercises.find(exercise => exercise.sets.some(set => set.status === 'skipped'));
  const skippedSet = skippedExercise.sets.find(set => set.status === 'skipped');
  const completedLabel = `${completedExercise.movement} Set ${completedSet.number}`;
  const skippedLabel = `${skippedExercise.movement} Set ${skippedSet.number}`;

  await openHistoryWorkout(page, testInfo);
  await page.getByLabel(`${completedLabel} weight`, { exact: true }).fill('999');
  await page.getByRole('button', { name: 'Clear RPE', exact: true }).click();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  expect(await readTraining(page)).toEqual(original);

  await page.getByRole('button', { name: 'Edit recorded workout', exact: true }).click();
  const editor = page.locator('.workout-history-editor');
  await expect(page.getByLabel(`${completedLabel} weight`, { exact: true })).toHaveValue(String(completedSet.actualWeight));
  await expect(editor.getByRole('button', { name: '8', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByLabel(`${completedLabel} weight`, { exact: true }).fill('127.5');
  await page.getByLabel(`${completedLabel} reps`, { exact: true }).fill('7');
  await page.getByLabel(`${skippedLabel} result`, { exact: true }).selectOption('completed');
  await page.getByLabel(`${skippedLabel} weight`, { exact: true }).fill('115');
  await page.getByLabel(`${skippedLabel} reps`, { exact: true }).fill('5');
  await editor.getByRole('button', { name: '9', exact: true }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await testInfo.attach('recorded-workout-editor', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
  await page.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(editor).toHaveCount(0);
  await expect(page.locator('.session-history')).toContainText('127.5 lb × 7 reps');
  await expect(page.locator('.session-history')).toContainText('115 lb × 5 reps');
  await expect(page.getByText('Set time not recorded', { exact: true })).toBeVisible();

  const updated = await readTraining(page);
  const corrected = updated.routine.workouts.find(workout => workout.id === recorded.id);
  expect(corrected.completedAt).toBe(recorded.completedAt);
  expect(corrected.session).toMatchObject({
    status: 'completed', completedAt: recorded.session.completedAt,
    elapsedSeconds: recorded.session.elapsedSeconds, runningSince: null, rpe: 9,
  });
  expect(corrected.exercises).toEqual(recorded.exercises);
  expect(corrected.effectiveMaxes).toEqual(recorded.effectiveMaxes);
  expect(updated.routine.workouts.filter(workout => workout.id !== recorded.id))
    .toEqual(original.routine.workouts.filter(workout => workout.id !== recorded.id));
  expect(updated.profiles).toEqual(original.profiles);
  const savedSet = corrected.session.exercises.flatMap(exercise => exercise.sets).find(set => set.id === skippedSet.id);
  expect(savedSet).toMatchObject({ status: 'completed', splitSeconds: null, completedAt: recorded.completedAt });
  expect(Number(savedSet.actualWeight)).toBe(115);
  expect(Number(savedSet.actualReps)).toBe(5);

  await page.reload();
  await expect(page.getByRole('button', { name: 'History', exact: true })).toBeVisible();
  expect(await readTraining(page)).toEqual(updated);
  await openHistoryWorkout(page);
  await expect(page.getByLabel(`${completedLabel} weight`, { exact: true })).toHaveValue('127.5');
  await expect(page.getByLabel(`${completedLabel} reps`, { exact: true })).toHaveValue('7');
  await expect(page.getByLabel(`${skippedLabel} result`, { exact: true })).toHaveValue('completed');
  await expect(page.locator('.workout-history-editor').getByRole('button', { name: '9', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Clear RPE', exact: true }).click();
  await page.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(page.locator('.workout-history-editor')).toHaveCount(0);
  expect((await readTraining(page)).routine.workouts.find(workout => workout.id === recorded.id).session.rpe).toBeNull();
});
