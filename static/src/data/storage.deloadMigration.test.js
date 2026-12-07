import { IDBFactory } from 'fake-indexeddb';
import { addArchivedDeloadInterval, addDeloadInterval } from './deloadMigration';
import { DATABASE_VERSION, runDatabaseMigrations } from './storageMigrations';
import { BACKUP_VERSION, exportBackup, migrateBackup, parseBackup } from './storageBackup';
import { createImportPlan } from './importBackup';
import { convertDeloadsToRest } from './restDeloadMigration';
import { addArchivedBicepsOptions, addBicepsOptions } from './bicepsMigration';

if (!global.structuredClone) global.structuredClone = value => JSON.parse(JSON.stringify(value));

const legacyPlan = () => ({
  id: 'plan', profileId: 'athlete', kind: 'strength',
  inputs: {
    mesoMode: true, microCycles: [{ duration: '3 weeks', volume: 'Low' }, { duration: '5 weeks', volume: 'High' }],
    maxSquat: 315, maxPress: 185, maxDead: 405, extension: { keep: 'input' },
  },
  workouts: [{
    id: 'completed', cycleIndex: 0, sourceWeek: 0, weekIndex: 0, weekLabel: 'Week 1', name: 'Squat', sequence: 1,
    completedAt: '2026-11-01T12:00:00.000Z', session: { status: 'completed', notes: 'Keep my history' },
    exercises: [{ id: 'squat', generated: { movement: 'Squat', weight: 205, prescription: '4 × 6' }, overrides: { weight: 200 } }],
  }],
  deletedWorkoutStages: ['0:Press:2'],
  extension: { keep: 'plan' },
});

const deloadPlan = (interval = 1) => {
  const plan = legacyPlan();
  return {
    ...plan,
    inputs: { ...plan.inputs, deloadInterval: interval },
    workouts: [...plan.workouts, {
      id: 'deload-squat', cycleIndex: 0, sourceWeek: 5, weekIndex: 3, weekLabel: 'Deload', name: 'Squat', sequence: 2,
      isDeload: true, completedAt: null, session: null,
      exercises: [{ id: 'deload-exercise', generated: { movement: 'Squat', weight: 160, prescription: '3 × 5' }, overrides: {} }],
    }],
  };
};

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

it('creates a current database and round-trips deload settings and workout identities across reopen', async () => {
  const factory = new IDBFactory();
  let database = await open(factory, 'new-deload', DATABASE_VERSION);
  expect(database.version).toBe(DATABASE_VERSION);
  expect(await read(database, 'metadata', 'dataSchemaVersion')).toEqual({ key: 'dataSchemaVersion', value: DATABASE_VERSION });
  const plan = deloadPlan();
  await write(database, { routines: [plan] });
  database.close();
  database = await open(factory, 'new-deload', DATABASE_VERSION);
  expect(await read(database, 'routines', plan.id)).toEqual(plan);
  database.close();
});

it.each([23, 24])('upgrades v%i routines, templates, and archives without inserting workouts or changing history', async version => {
  const factory = new IDBFactory();
  const name = `deload-upgrade-${version}`;
  let database = await open(factory, name, version);
  const plan = legacyPlan();
  const template = { id: 'template', kind: 'strength', inputs: { duration: '5 weeks', unknown: true } };
  const archive = { id: 'archive', record: plan, custom: true };
  const unknown = { id: 'unknown', kind: 'future-kind', inputs: { duration: '5 weeks' }, opaque: ['keep'] };
  const enabled = { ...deloadPlan(2), id: 'enabled' };
  await write(database, { routines: [plan, unknown, enabled], templates: [template], archives: [archive] });
  database.close();
  database = await open(factory, name, DATABASE_VERSION);
  expect(await read(database, 'routines', plan.id)).toEqual(addBicepsOptions(addDeloadInterval(plan)));
  expect(await read(database, 'templates', template.id)).toEqual(addBicepsOptions(addDeloadInterval(template)));
  expect(await read(database, 'archives', archive.id)).toEqual(addArchivedBicepsOptions(addArchivedDeloadInterval(archive)));
  expect(await read(database, 'routines', unknown.id)).toEqual(unknown);
  expect(await read(database, 'routines', enabled.id)).toEqual(addBicepsOptions(convertDeloadsToRest(enabled)));
  expect(await read(database, 'metadata', 'dataSchemaVersion')).toEqual({ key: 'dataSchemaVersion', value: DATABASE_VERSION });
  database.close();
});

it('purely migrates a v24 backup, preserving unknown records, existing intervals, and archived history', () => {
  const plan = legacyPlan();
  const enabled = deloadPlan('2');
  const unknown = { id: 'unknown', kind: 'future-kind', inputs: { deloadInterval: 'opaque' }, custom: true };
  const opaque = { id: 'opaque', inputs: { futureSchedule: true } };
  const original = {
    format: 'mcilroy-method-backup', version: 24, dataSchemaVersion: 24,
    profiles: [{ id: 'athlete' }], routines: [plan, enabled, unknown, opaque],
    templates: [{ id: 'template', inputs: plan.inputs }],
    archives: [{ id: 'archive', record: plan }, { id: 'opaque-archive', record: unknown }],
    extension: ['keep'],
  };
  const snapshot = JSON.stringify(original);
  const migrated = migrateBackup(original);
  expect(migrated).toMatchObject({ version: BACKUP_VERSION, dataSchemaVersion: DATABASE_VERSION, extension: original.extension });
  expect(migrated.routines[0]).toEqual(addBicepsOptions(addDeloadInterval(plan)));
  expect(migrated.routines[0].workouts).toBe(plan.workouts);
  expect(migrated.routines.slice(1)).toEqual([addBicepsOptions(convertDeloadsToRest(enabled)), unknown, opaque]);
  expect(migrated.routines[1].retiredDeloadWorkouts[0]).toBe(enabled.workouts[1]);
  expect(migrated.routines[2]).toBe(unknown);
  expect(migrated.routines[3]).toBe(opaque);
  expect(migrated.templates[0].inputs.deloadInterval).toBe(0);
  expect(migrated.archives[0].record.workouts).toBe(plan.workouts);
  expect(migrated.archives[1]).toBe(original.archives[1]);
  expect(JSON.stringify(original)).toBe(snapshot);
  expect(migrateBackup(migrated)).toBe(migrated);
});

it.each([0, 1, 2, 100, '3'])('round-trips interval %p and customized deload workouts through current backups', interval => {
  const plan = deloadPlan(interval);
  plan.workouts[1].exercises[0].overrides.weight = 145;
  const template = { id: 'template', inputs: plan.inputs };
  const parsed = parseBackup(exportBackup([{ id: 'athlete' }], [plan], [template]));
  expect(parsed.routines).toEqual([plan]);
  expect(parsed.templates).toEqual([template]);
});

it.each([-1, 101, 1.5, '', ' ', null, true, {}, [], 'two'])('rejects an invalid interval %p before import without changing data', interval => {
  const plan = deloadPlan(interval);
  const original = { profiles: [{ id: 'athlete' }], routines: [plan], templates: [], archives: [] };
  const snapshot = JSON.stringify(original);
  expect(() => parseBackup(exportBackup(original.profiles, original.routines))).toThrow('invalid deload interval');
  expect(() => createImportPlan(original, [], [])).toThrow('invalid deload interval');
  expect(JSON.stringify(original)).toBe(snapshot);
});

it.each([{ sourceWeek: 0 }, { cycleIndex: -1 }, { weekIndex: 6 }, { name: 'Strongman' }])('rejects malformed known deload schedule %p', change => {
  const plan = deloadPlan();
  plan.workouts[1] = { ...plan.workouts[1], ...change };
  expect(() => parseBackup(exportBackup([{ id: 'athlete' }], [plan]))).toThrow('invalid deload workout schedule');
});

it('keeps local interval and recorded snapshots when an imported copy conflicts', () => {
  const local = deloadPlan(2);
  const imported = deloadPlan(3);
  imported.workouts[0].exercises[0].overrides.weight = 250;
  const snapshot = JSON.stringify({ local, imported });
  const plan = createImportPlan({ profiles: [{ id: 'athlete' }], routines: [imported] }, [{ id: 'athlete' }], [local]);
  expect(plan.routines[0]).toMatchObject({ status: 'conflict', action: 'merge' });
  expect(plan.routines[0].result.inputs.deloadInterval).toBe(2);
  expect(plan.routines[0].result.workouts).toEqual(local.workouts);
  expect(JSON.stringify({ local, imported })).toBe(snapshot);
});
