import { IDBFactory } from 'fake-indexeddb';
import { convertDeloadsToRest } from './restDeloadMigration';
import { DATABASE_VERSION, runDatabaseMigrations } from './storageMigrations';
import { BACKUP_VERSION, exportBackup, migrateBackup, parseBackup } from './storageBackup';
import { createImportPlan } from './importBackup';
import { addBicepsOptions } from './bicepsMigration';

if (!global.structuredClone) global.structuredClone = value => JSON.parse(JSON.stringify(value));

const workout = (id, cycleIndex, isDeload = false) => ({
  id, cycleIndex, name: 'Squat', sourceWeek: isDeload ? 5 : 0, weekIndex: isDeload ? 3 : 0,
  sequence: cycleIndex * 10 + (isDeload ? 9 : 1), completedAt: null, session: null,
  ...(isDeload ? { isDeload: true, weekLabel: 'Deload' } : { weekLabel: 'Week 1' }),
  exercises: [{ id: `${id}-exercise`, generated: { movement: 'Squat', weight: isDeload ? 150 : 195, prescription: '3 × 5' }, overrides: {} }],
});
const legacy = () => ({
  id: 'routine', profileId: 'profile', kind: 'strength',
  inputs: { mesoMode: true, deloadInterval: 1, microCycles: Array.from({ length: 3 }, () => ({ duration: '3 weeks', volume: 'Low' })) },
  workouts: [workout('cycle0', 0), workout('rest0', 0, true), workout('cycle1', 1), workout('rest1', 1, true), workout('cycle2', 2)],
  strongmanLog: [],
});

const open = (factory, name, version) => new Promise((resolve, reject) => {
  const request = factory.open(name, version);
  request.onupgradeneeded = event => runDatabaseMigrations(request.result, request.transaction, event.oldVersion, event.newVersion);
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});
const read = (database, store, id) => new Promise((resolve, reject) => {
  const request = database.transaction(store).objectStore(store).get(id);
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});
const write = (database, records) => new Promise((resolve, reject) => {
  const transaction = database.transaction(Object.keys(records), 'readwrite');
  Object.entries(records).forEach(([store, values]) => values.forEach(value => transaction.objectStore(store).put(value)));
  transaction.oncomplete = resolve;
  transaction.onerror = () => reject(transaction.error);
});

it('creates a current database with rest-only deload metadata surviving reopen', async () => {
  const factory = new IDBFactory();
  let database = await open(factory, 'new-rest', DATABASE_VERSION);
  expect(database.version).toBe(DATABASE_VERSION);
  expect(await read(database, 'metadata', 'dataSchemaVersion')).toEqual({ key: 'dataSchemaVersion', value: DATABASE_VERSION });
  const routine = convertDeloadsToRest(legacy());
  await write(database, { routines: [routine] });
  database.close();
  database = await open(factory, 'new-rest', DATABASE_VERSION);
  expect(await read(database, 'routines', routine.id)).toEqual(routine);
  database.close();
});

it.each([24, 25])('upgrades version %i to zero future deload workouts without losing edits or history', async version => {
  const factory = new IDBFactory();
  let database = await open(factory, `old-rest-${version}`, version);
  const routine = legacy();
  routine.workouts[0].completedAt = '2026-11-16T12:00:00Z';
  routine.workouts[1].exercises[0].overrides = { weight: 100, prescription: '1 × 5' };
  routine.workouts[1].custom = { keep: true };
  const archive = { id: 'archive', record: routine, unknown: true };
  const template = { id: 'template', inputs: routine.inputs };
  const unknown = { id: 'unknown', kind: 'future-kind', inputs: routine.inputs, workouts: routine.workouts };
  await write(database, { routines: [routine, unknown], templates: [template], archives: [archive] });
  database.close();
  database = await open(factory, `old-rest-${version}`, DATABASE_VERSION);
  const restored = await read(database, 'routines', routine.id);
  expect(restored.deloadRestCycles).toEqual([0, 1]);
  expect(restored.workouts).toEqual(routine.workouts.filter(item => !item.isDeload));
  expect(restored.retiredDeloadWorkouts).toEqual(routine.workouts.filter(item => item.isDeload));
  expect(restored.retiredDeloadWorkouts[0]).toMatchObject({ custom: { keep: true }, exercises: [{ overrides: { weight: 100 } }] });
  expect(await read(database, 'templates', template.id)).toEqual(addBicepsOptions(template));
  expect(await read(database, 'archives', archive.id)).toEqual({ ...archive, record: restored });
  expect(await read(database, 'routines', unknown.id)).toEqual(unknown);
  database.close();
});

it.each(['completed', 'skipped', 'session', 'queue', 'log'])('keeps a %s legacy deload snapshot exactly while retiring its unstarted peers', kind => {
  const routine = legacy();
  const recorded = routine.workouts[1];
  if (kind === 'completed') recorded.completedAt = '2026-11-16T12:00:00Z';
  if (kind === 'skipped') recorded.skippedAt = '2026-11-16T12:00:00Z';
  if (kind === 'session') recorded.session = { status: 'paused', unknown: true };
  if (kind === 'queue') recorded.strongmanQueue = [{ id: 'queued', unknown: true }];
  if (kind === 'log') routine.strongmanLog = [{ id: 'log', workoutId: recorded.id, unknown: true }];
  const migrated = convertDeloadsToRest(routine);
  expect(migrated.workouts.find(item => item.id === recorded.id)).toBe(recorded);
  expect(migrated.retiredDeloadWorkouts).toEqual([routine.workouts[3]]);
  expect(migrated.strongmanLog).toBe(routine.strongmanLog);
});

it('does not invent retroactive or trailing rests and preserves unfamiliar workouts', () => {
  const routine = legacy();
  routine.workouts = routine.workouts.filter(item => !item.isDeload);
  routine.workouts[1].completedAt = '2026-11-16T12:00:00Z';
  const unknown = { ...workout('unknown', 0, true), sourceWeek: 9, custom: true };
  routine.workouts.push(unknown);
  expect(convertDeloadsToRest(routine).deloadRestCycles).toEqual([1]);
  expect(convertDeloadsToRest(routine).workouts).toContain(unknown);
  routine.workouts = routine.workouts.filter(item => item.cycleIndex < 2);
  expect(convertDeloadsToRest(routine).deloadRestCycles).toEqual([]);
});

it('purely migrates old backups and retains retired prescriptions and explicit boundaries on repeat import', () => {
  const routine = legacy();
  const backup = { format: 'mcilroy-method-backup', version: 25, dataSchemaVersion: 25,
    profiles: [{ id: 'profile' }], routines: [routine], templates: [], archives: [{ id: 'archive', record: routine }] };
  const before = JSON.stringify(backup);
  const migrated = migrateBackup(backup);
  expect(migrated).toMatchObject({ version: BACKUP_VERSION, dataSchemaVersion: DATABASE_VERSION });
  expect(migrated.routines[0].retiredDeloadWorkouts).toEqual([routine.workouts[1], routine.workouts[3]]);
  expect(migrated.routines[0].retiredDeloadWorkouts[0]).toBe(routine.workouts[1]);
  expect(convertDeloadsToRest(migrated.routines[0])).toBe(migrated.routines[0]);
  expect(migrateBackup(migrated)).toBe(migrated);
  expect(JSON.stringify(backup)).toBe(before);
  const roundTrip = parseBackup(exportBackup(migrated.profiles, migrated.routines, [], migrated.archives));
  expect(roundTrip.routines).toEqual(migrated.routines);
  expect(roundTrip.archives).toEqual(migrated.archives);
  const imported = createImportPlan(roundTrip, roundTrip.profiles, roundTrip.routines, [], roundTrip.archives);
  expect(imported.routines[0].status).toBe('duplicate');
});

it('normalizes a directly transferred legacy routine and losslessly merges retired workout variants', () => {
  const incoming = legacy();
  const local = convertDeloadsToRest(incoming);
  local.deloadRestCycles = [1];
  incoming.workouts[1] = { ...incoming.workouts[1], note: 'Imported customization' };
  const backup = { profiles: [{ id: 'profile' }], routines: [incoming] };
  const imported = createImportPlan(backup, backup.profiles, [local]);
  const merged = imported.routines[0].result;
  expect(merged.deloadRestCycles).toEqual([1]);
  expect(merged.workouts).toEqual(local.workouts);
  expect(merged.retiredDeloadWorkouts).toHaveLength(3);
  expect(merged.retiredDeloadWorkouts.some(item => item.note === 'Imported customization')).toBe(true);
  const repeated = createImportPlan(backup, backup.profiles, [merged]);
  expect(repeated.routines[0].result.retiredDeloadWorkouts).toEqual(merged.retiredDeloadWorkouts);
});

it.each([[-1], [2], [1, 0], [0, 0], ['0'], null])('rejects invalid explicit rest boundaries %p without changing import data', deloadRestCycles => {
  const routine = { ...convertDeloadsToRest(legacy()), deloadRestCycles };
  const before = JSON.stringify(routine);
  expect(() => parseBackup(exportBackup([{ id: 'profile' }], [routine]))).toThrow('invalid deload rest schedule');
  expect(() => createImportPlan({ profiles: [{ id: 'profile' }], routines: [routine] }, [], [])).toThrow('invalid deload rest schedule');
  expect(JSON.stringify(routine)).toBe(before);
});
