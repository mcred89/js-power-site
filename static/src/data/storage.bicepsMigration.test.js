import { IDBFactory } from 'fake-indexeddb';
import { addArchivedBicepsOptions, addBicepsOptions } from './bicepsMigration';
import { DATABASE_VERSION, runDatabaseMigrations } from './storageMigrations';
import { BACKUP_VERSION, exportBackup, migrateBackup, parseBackup } from './storageBackup';
import { createImportPlan } from './importBackup';

if (!global.structuredClone) global.structuredClone = value => JSON.parse(JSON.stringify(value));

const legacyPlan = () => ({
  id: 'plan', profileId: 'athlete', kind: 'strength',
  inputs: { duration: '5 weeks', mainLiftChoice: 'Low', deloadInterval: 0, extension: { keep: true } },
  workouts: ['pending', 'completed', 'inProgress'].map((status, index) => ({
    id: status, name: 'Press', cycleIndex: 0, sourceWeek: index, weekIndex: index, sequence: index + 1,
    completedAt: status === 'completed' ? '2026-11-01' : null,
    session: status === 'pending' ? null : { status, exercises: [{ id: 'logged', actualWeight: 25 }] },
    exercises: [{ id: `curls-${index}`, generated: { movement: 'Curls', weight: '', prescription: '3 × 5–20' }, overrides: { weight: 30 } }],
  })),
  deletedWorkoutStages: ['0:Squat:0'], extension: ['keep'],
});

const legacySettings = { squatBicepsEnabled: false, pressBicepsEnabled: true, deadliftBicepsEnabled: false };
const noBiceps = { squatBicepsEnabled: false, pressBicepsEnabled: false, deadliftBicepsEnabled: false };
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

it('creates a current database and preserves explicit disabled settings across reopen', async () => {
  const factory = new IDBFactory();
  let database = await open(factory, 'new-biceps', DATABASE_VERSION);
  expect(database.version).toBe(27);
  expect(await read(database, 'metadata', 'dataSchemaVersion')).toEqual({ key: 'dataSchemaVersion', value: DATABASE_VERSION });
  const routine = legacyPlan();
  routine.inputs = { ...routine.inputs, ...noBiceps };
  await write(database, { routines: [routine] });
  database.close();
  database = await open(factory, 'new-biceps', DATABASE_VERSION);
  expect(await read(database, 'routines', routine.id)).toEqual(routine);
  database.close();
});

it.each([25, 26])('upgrades version %i without changing existing workout prescriptions, edits or sessions', async version => {
  const factory = new IDBFactory();
  let database = await open(factory, `old-biceps-${version}`, version);
  const routine = legacyPlan();
  const template = { id: 'template', inputs: routine.inputs };
  const archive = { id: 'archive', record: routine, extension: true };
  const unknown = { ...routine, id: 'unknown', kind: 'future-kind' };
  const explicit = { ...routine, id: 'explicit', inputs: { ...routine.inputs, ...noBiceps, squatBicepsEnabled: true } };
  await write(database, { routines: [routine, unknown, explicit], templates: [template], archives: [archive] });
  database.close();
  database = await open(factory, `old-biceps-${version}`, DATABASE_VERSION);
  const restored = await read(database, 'routines', routine.id);
  expect(restored).toEqual({ ...routine, inputs: { ...legacySettings, ...routine.inputs } });
  expect(restored.workouts).toEqual(routine.workouts);
  expect(await read(database, 'templates', template.id)).toEqual(addBicepsOptions(template));
  expect(await read(database, 'archives', archive.id)).toEqual(addArchivedBicepsOptions(archive));
  expect(await read(database, 'routines', unknown.id)).toEqual(unknown);
  expect(await read(database, 'routines', explicit.id)).toEqual(explicit);
  database.close();
});

it('purely upgrades old backups and preserves workouts, templates, archives and unknown records', () => {
  const routine = legacyPlan();
  const unknown = { ...routine, id: 'unknown', kind: 'future-kind' };
  const opaque = { id: 'opaque', inputs: { futureSchedule: true }, custom: true };
  const original = { format: 'mcilroy-method-backup', version: 26, dataSchemaVersion: 26,
    profiles: [{ id: 'athlete' }], routines: [routine, unknown, opaque],
    templates: [{ id: 'template', inputs: routine.inputs }],
    archives: [{ id: 'archive', record: routine }, { id: 'opaque-archive', record: unknown }], extension: true };
  const before = JSON.stringify(original);
  const migrated = migrateBackup(original);
  expect(migrated).toMatchObject({ version: BACKUP_VERSION, dataSchemaVersion: DATABASE_VERSION, extension: true });
  expect(migrated.routines[0]).toEqual(addBicepsOptions(routine));
  expect(migrated.routines[0].workouts).toBe(routine.workouts);
  expect(migrated.routines[0].inputs.extension).toBe(routine.inputs.extension);
  expect(migrated.routines[1]).toBe(unknown);
  expect(migrated.routines[2]).toBe(opaque);
  expect(migrated.templates[0].inputs).toMatchObject(legacySettings);
  expect(migrated.archives[0].record.workouts).toBe(routine.workouts);
  expect(migrated.archives[1]).toBe(original.archives[1]);
  expect(JSON.stringify(original)).toBe(before);
  expect(migrateBackup(migrated)).toBe(migrated);
  const restored = parseBackup(exportBackup(migrated.profiles, migrated.routines, migrated.templates, migrated.archives));
  expect(restored.routines).toEqual(migrated.routines);
  expect(restored.templates).toEqual(migrated.templates);
  expect(restored.archives).toEqual(migrated.archives);
});

it('retains explicit choices and only fills missing legacy options', () => {
  const routine = legacyPlan();
  routine.inputs = { ...routine.inputs, pressBicepsEnabled: false, deadliftBicepsEnabled: true };
  const restored = addBicepsOptions(routine);
  expect(restored.inputs).toMatchObject({ ...noBiceps, deadliftBicepsEnabled: true });
  expect(addBicepsOptions(restored)).toBe(restored);
  expect(restored.workouts).toBe(routine.workouts);
});

it.each([true, false])('round-trips explicit biceps choice %p without changing prescriptions', enabled => {
  const routine = legacyPlan();
  routine.inputs = { ...routine.inputs, ...noBiceps, squatBicepsEnabled: enabled, deadliftBicepsEnabled: enabled };
  const template = { id: 'template', inputs: routine.inputs };
  const archive = { id: 'archive', record: routine };
  const restored = parseBackup(exportBackup([{ id: 'athlete' }], [routine], [template], [archive]));
  expect(restored.routines).toEqual([routine]);
  expect(restored.templates).toEqual([template]);
  expect(restored.archives).toEqual([archive]);
});

it('normalizes legacy direct transfers without overwriting the local biceps configuration or history', () => {
  const incoming = legacyPlan();
  const before = JSON.stringify(incoming);
  const backup = { profiles: [{ id: 'athlete' }], routines: [incoming] };
  expect(createImportPlan(backup, [], []).routines[0].result).toEqual(addBicepsOptions(incoming));
  const local = { ...incoming, inputs: { ...incoming.inputs, ...noBiceps, deadliftBicepsEnabled: true } };
  const result = createImportPlan(backup, backup.profiles, [local]).routines[0];
  expect(result).toMatchObject({ status: 'conflict', action: 'merge' });
  expect(result.result.inputs).toEqual(local.inputs);
  expect(result.result.workouts).toEqual(local.workouts);
  expect(JSON.stringify(incoming)).toBe(before);
});

it.each(['false', 0, 1, null, {}, []])('rejects invalid biceps flags %p before importing', value => {
  const routine = legacyPlan();
  routine.inputs.squatBicepsEnabled = value;
  const before = JSON.stringify(routine);
  expect(() => parseBackup(exportBackup([{ id: 'athlete' }], [routine]))).toThrow('invalid biceps day setting');
  expect(() => createImportPlan({ profiles: [{ id: 'athlete' }], routines: [routine] }, [], [])).toThrow('invalid biceps day setting');
  expect(JSON.stringify(routine)).toBe(before);
});
