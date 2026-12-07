const { expect, test } = require('./fixtures');
const { checkOptionHighlights, fillMaxes, selectVolume, selectWeakPoints } = require('./helpers');

for (const theme of ['light', 'dark', 'system']) {
  test(`website selections stay brightly outlined before and after focus in ${theme} appearance`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('/');
    await page.getByLabel('Appearance').selectOption(theme);
    await expect(page.locator(':root')).toHaveAttribute('data-theme', theme);
    await checkOptionHighlights(page);
  });
}

test('normal website generates, edits, exports, and copies a routine', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Build your routine' })).toBeVisible();
  await expect(page.getByText('Who is training?')).toHaveCount(0);
  await fillMaxes(page);
  await selectVolume(page, 'Low');
  await selectWeakPoints(page);
  await page.getByLabel('Include three descending back-off sets').check();
  for (const lift of ['Squat', 'Press', 'Deadlift']) {
    await expect(page.getByLabel(`Add biceps curls to ${lift} day`)).not.toBeChecked();
  }
  await page.getByLabel('Add a Strongman event to Squat day').check();
  await page.getByLabel('Movement', { exact: true }).fill('Yoke carry');
  await page.getByLabel('Sets', { exact: true }).fill('3');
  await page.getByLabel('Reps', { exact: true }).fill('1');
  await page.getByLabel('Add biceps curls to Squat day').check();
  await page.getByLabel('Add biceps curls to Deadlift day').check();
  await page.getByLabel('Add Tabata sprints to Squat day').check();
  await page.getByRole('button', { name: /Generate plan/ }).click();

  await expect(page.getByRole('heading', { name: '5 weeks. 15 sessions.' })).toBeVisible();
  await expect(page.getByText('Squat back-off: 175 lb')).toBeVisible();
  const firstDayExercises = page.locator('.day').first().locator('li');
  await expect(firstDayExercises.nth(-3)).toHaveText('Strongman event: Yoke carry · 3 × 1');
  await expect(firstDayExercises.nth(-2)).toHaveText('Curls · 3 × 5–20');
  await expect(firstDayExercises.last()).toHaveText('Tabata sprints · 8 rounds: 20 seconds sprint / 10 seconds rest');
  for (const lift of ['Squat', 'Press', 'Deadlift']) {
    const days = page.locator('.day').filter({ has: page.getByRole('heading', { name: new RegExp(`· ${lift}$`) }) });
    await expect(days.getByText('Curls · 3 × 5–20', { exact: true })).toHaveCount(lift === 'Press' ? 0 : 5);
    if (lift !== 'Press') {
      for (const day of await days.all()) await expect(day.locator('li').nth(lift === 'Squat' ? -2 : -1)).toHaveText('Curls · 3 × 5–20');
    }
  }
  const csvDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export CSV' }).click();
  const download = await csvDownload;
  expect(download.suggestedFilename()).toBe('strength-routine.csv');
  const chunks = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk);
  const csv = Buffer.concat(chunks).toString();
  expect(csv).toContain('"Squat","Curls","","3 × 5–20"');
  expect(csv).toContain('"Deadlift","Curls","","3 × 5–20"');
  expect(csv).not.toContain('"Press","Curls"');
  expect(csv.split('\n').filter(row => row.startsWith('"1","1","1","Squat",')).slice(-3)).toEqual([
    '"1","1","1","Squat","Strongman event: Yoke carry","","3 × 1"',
    '"1","1","1","Squat","Curls","","3 × 5–20"',
    '"1","1","1","Squat","Tabata sprints","","8 rounds: 20 seconds sprint / 10 seconds rest"',
  ]);
  await page.getByRole('button', { name: 'Copy Markdown' }).click();
  await expect(page.getByRole('button', { name: 'Copied!' })).toBeVisible();

  await page.getByRole('button', { name: 'Edit your plan' }).click();
  await expect(page.getByLabel('Squat max')).toHaveValue('315');
  await expect(page.getByLabel('Add Tabata sprints to Squat day')).toBeChecked();
  await expect(page.getByLabel('Add biceps curls to Squat day')).toBeChecked();
  await expect(page.getByLabel('Add biceps curls to Press day')).not.toBeChecked();
  await expect(page.getByLabel('Add biceps curls to Deadlift day')).toBeChecked();
});

test('normal website supports short high-volume strongman routines', async ({ page }) => {
  await page.goto('/');
  await fillMaxes(page);
  await selectVolume(page, 'High');
  await selectWeakPoints(page, { pressWeakPoint: 'Triceps', deadliftWeakPoint: 'Glutes' });
  await page.getByLabel('3 weeks', { exact: true }).check();
  await page.getByLabel('Include a dedicated Strongman day').check();
  await page.getByLabel('Add a Strongman event to Press day').check();
  await page.getByLabel('Movement').fill('Log clean and press');
  await page.getByLabel('Sets').fill('4');
  await page.getByLabel('Reps').fill('3');
  await page.getByLabel('Add biceps curls to Press day').check();
  await page.getByLabel('Add Tabata sprints to Press day').check();
  await page.getByRole('button', { name: /Generate plan/ }).click();

  await expect(page.getByRole('heading', { name: '3 weeks. 16 sessions.' })).toBeVisible();
  await expect(page.getByText('Strongman event: Log clean and press')).toHaveCount(5);
  await expect(page.getByText('Strongman day')).toHaveCount(3);
  const pressDays = page.locator('.day').filter({ has: page.getByRole('heading', { name: /· Press$/ }) });
  await expect(pressDays).toHaveCount(5);
  for (const day of await pressDays.all()) {
    await expect(day.locator('li').nth(-3)).toHaveText('Strongman event: Log clean and press · 4 × 3');
    await expect(day.locator('li').nth(-2)).toHaveText('Curls · 3 × 5–20');
    await expect(day.locator('li').last()).toHaveText('Tabata sprints · 8 rounds: 20 seconds sprint / 10 seconds rest');
  }
  await expect(page.getByText('Tabata sprints ·', { exact: false })).toHaveCount(5);
});

test('normal website supports chained mesocycles with increasing maxes', async ({ page }) => {
  await page.goto('/');
  await fillMaxes(page);
  await selectWeakPoints(page, { deadliftWeakPoint: 'Hamstrings' });
  await page.getByLabel('Build a mesocycle from multiple cycles').check();
  await page.locator('.cycle-row').nth(0).getByRole('combobox', { name: '' }).first().selectOption('3 weeks');
  await page.locator('.cycle-row').nth(1).getByRole('combobox', { name: '' }).last().selectOption('High');
  await page.getByRole('button', { name: /Generate plan/ }).click();

  await expect(page.getByText('Maxes: Squat 315 lb · Press 185 lb · Deadlift 405 lb')).toBeVisible();
  await expect(page.getByText('Maxes: Squat 325 lb · Press 190 lb · Deadlift 415 lb')).toBeVisible();
  await expect(page.getByRole('heading', { name: '8 weeks. 30 sessions.' })).toBeVisible();
  await expect(page.getByText('Curls · 3 × 5–20', { exact: true })).toHaveCount(0);
});

test('normal website creates mixed progression with fixed deadlift increases', async ({ page }, testInfo) => {
  await page.goto('/');
  await fillMaxes(page);
  await selectWeakPoints(page);
  await page.getByLabel('Build a mesocycle from multiple cycles').check();
  await page.getByRole('radio', { name: 'Adapt from completed sets', exact: true }).check();
  await page.getByRole('combobox', { name: 'Deadlift progression', exact: true }).selectOption('fixed');
  await page.getByLabel('Deadlift increase').fill('25');
  await expect(page.getByLabel('Squat increase')).toHaveCount(0);
  await expect(page.getByLabel('Press increase')).toHaveCount(0);
  await page.locator('.lift-progression-controls').screenshot({ path: testInfo.outputPath('mixed-progression-creation.png') });
  await page.getByRole('button', { name: /Generate plan/ }).click();
  await expect(page.getByText(/Maxes: Squat 315.*Press 185.*Deadlift 430/)).toBeVisible();
  await page.getByRole('button', { name: 'Edit your plan' }).click();
  await expect(page.getByRole('combobox', { name: 'Deadlift progression', exact: true })).toHaveValue('fixed');
  await expect(page.getByLabel('Deadlift increase')).toHaveValue('25');
});
