import {
  DATABASE_VERSION, addActiveWorkoutReferences, addEffectiveMaxSnapshots,
  addWorkoutSessions, addSessionActionMetadata, addAccessoryWeakPoints,
  addMaxProgressionMode, addRoutineKind, addTrainingPlanReferences, addEventEvidenceSnapshots,
  addTabataSprintOptions, addLiftProgressionModes,
} from './storageMigrations';
import { retireStrongmanData } from './retiredStrongman';
import { addTabataTimers } from './tabataSessionMigration';
import { addSetTimerPreference, addSetTimers } from './setTimerMigration';
import { addStrongmanTracking, validateStrongmanRecord } from './strongman';
import { migrateStrongmanCompetitions, validateProfileCompetitions } from './strongmanCompetitions';
import { addWorkoutSourceWeeks } from './workoutScheduleIdentity';
import { repairShortenedCycles } from './cycleShorteningRepair';
import { addDeletedWorkoutStages } from './deletedWorkoutStages';
import { addArchivedDeloadInterval, addDeloadInterval, validateDeloadRecord } from './deloadMigration';
import { convertArchivedDeloadsToRest, convertDeloadsToRest } from './restDeloadMigration';
import { addArchivedBicepsOptions, addBicepsOptions, validateBicepsRecord } from './bicepsMigration';

// Backup preparation runs in the on-demand data task worker, outside startup.
export const BACKUP_VERSION = 27;

const addArchivedDeletedWorkoutStages = archives => {
  if (!Array.isArray(archives)) return archives;
  const migrated = archives.map(archive => {
    const record = addDeletedWorkoutStages(archive?.record);
    return record === archive?.record ? archive : { ...archive, record };
  });
  return migrated.every((archive, index) => archive === archives[index]) ? archives : migrated;
};

const addArchivedDeloadIntervals = archives => {
  if (!Array.isArray(archives)) return archives;
  const migrated = archives.map(addArchivedDeloadInterval);
  return migrated.every((archive, index) => archive === archives[index]) ? archives : migrated;
};

const mapRestRecords = (records, transform) => {
  if (!Array.isArray(records)) return records;
  const result = records.map(transform);
  return result.every((record, index) => record === records[index]) ? records : result;
};

// Backup migrations must be pure: never mutate the object parsed from the
// user's file. This makes failed imports safe and migrations easy to test.
export const backupMigrations = {
  2: backup => ({
    ...backup,
    version: 2,
    dataSchemaVersion: 2,
  }),
  3: backup => ({
    ...backup,
    version: 3,
    dataSchemaVersion: 3,
    routines: Array.isArray(backup.routines)
      ? backup.routines.map(addEffectiveMaxSnapshots)
      : backup.routines,
  }),
  4: backup => ({
    ...backup,
    version: 4,
    dataSchemaVersion: 4,
    routines: Array.isArray(backup.routines)
      ? backup.routines.map(addWorkoutSessions)
      : backup.routines,
  }),
  5: backup => ({
    ...backup,
    version: 5,
    dataSchemaVersion: 5,
    templates: Array.isArray(backup.templates) ? backup.templates : [],
  }),
  6: backup => ({
    ...backup,
    version: 6,
    dataSchemaVersion: 6,
    routines: Array.isArray(backup.routines)
      ? backup.routines.map(addSessionActionMetadata)
      : backup.routines,
  }),
  7: backup => ({
    ...backup,
    version: 7,
    dataSchemaVersion: 7,
    profiles: addActiveWorkoutReferences(backup.profiles, backup.routines),
  }),
  8: backup => ({
    ...backup,
    version: 8,
    dataSchemaVersion: 8,
    routines: Array.isArray(backup.routines)
      ? backup.routines.map(addAccessoryWeakPoints)
      : backup.routines,
    templates: Array.isArray(backup.templates)
      ? backup.templates.map(addAccessoryWeakPoints)
      : backup.templates,
  }),
  9: backup => ({
    ...backup,
    version: 9,
    dataSchemaVersion: 9,
    routines: Array.isArray(backup.routines)
      ? backup.routines.map(addMaxProgressionMode)
      : backup.routines,
    templates: Array.isArray(backup.templates)
      ? backup.templates.map(addMaxProgressionMode)
      : backup.templates,
  }),
  10: backup => ({
    ...backup, version: 10, dataSchemaVersion: 10,
    profiles: Array.isArray(backup.profiles) ? backup.profiles.map(addTrainingPlanReferences) : backup.profiles,
    routines: Array.isArray(backup.routines) ? backup.routines.map(addRoutineKind) : backup.routines,
    templates: Array.isArray(backup.templates) ? backup.templates.map(addRoutineKind) : backup.templates,
  }),
  11: backup => ({
    ...backup, version: 11, dataSchemaVersion: 11,
    routines: Array.isArray(backup.routines) ? backup.routines.map(addEventEvidenceSnapshots) : backup.routines,
    templates: Array.isArray(backup.templates) ? backup.templates.map(addEventEvidenceSnapshots) : backup.templates,
  }),
  12: backup => retireStrongmanData({ ...backup, version: 12, dataSchemaVersion: 12 }, { preferScheduled: true }),
  13: backup => ({
    ...backup,
    version: 13,
    dataSchemaVersion: 13,
    routines: Array.isArray(backup.routines) ? backup.routines.map(addTabataSprintOptions) : backup.routines,
    templates: Array.isArray(backup.templates) ? backup.templates.map(addTabataSprintOptions) : backup.templates,
  }),
  14: backup => ({
    ...backup,
    version: 14,
    dataSchemaVersion: 14,
    routines: Array.isArray(backup.routines) ? backup.routines.map(addTabataTimers) : backup.routines,
    templates: Array.isArray(backup.templates) ? backup.templates.map(addTabataTimers) : backup.templates,
  }),
  15: backup => ({
    ...backup,
    version: 15,
    dataSchemaVersion: 15,
    profiles: Array.isArray(backup.profiles) ? backup.profiles.map(addSetTimerPreference) : backup.profiles,
    routines: Array.isArray(backup.routines) ? backup.routines.map(addSetTimers) : backup.routines,
    templates: Array.isArray(backup.templates) ? backup.templates.map(addSetTimers) : backup.templates,
  }),
  16: backup => ({
    ...backup,
    version: 16,
    dataSchemaVersion: 16,
    routines: Array.isArray(backup.routines) ? backup.routines.map(addLiftProgressionModes) : backup.routines,
    templates: Array.isArray(backup.templates) ? backup.templates.map(addLiftProgressionModes) : backup.templates,
  }),
  17: backup => ({
    ...backup,
    version: 17,
    dataSchemaVersion: 17,
    routines: Array.isArray(backup.routines) ? backup.routines.map(addStrongmanTracking) : backup.routines,
    templates: Array.isArray(backup.templates) ? backup.templates.map(addStrongmanTracking) : backup.templates,
  }),
  // Adding the reps goal does not change the meaning of any existing record.
  18: backup => ({ ...backup, version: 18, dataSchemaVersion: 18 }),
  // New score fields stay optional, preserving unknown data and saved setups.
  19: backup => ({ ...backup, version: 19, dataSchemaVersion: 19 }),
  20: backup => migrateStrongmanCompetitions({ ...backup, version: 20, dataSchemaVersion: 20 }),
  21: backup => ({
    ...backup,
    version: 21,
    dataSchemaVersion: 21,
    routines: Array.isArray(backup.routines) ? backup.routines.map(addWorkoutSourceWeeks) : backup.routines,
    templates: Array.isArray(backup.templates) ? backup.templates.map(addWorkoutSourceWeeks) : backup.templates,
  }),
  // Compatibility for explicitly imported pre-v22 files. Current backups skip
  // this step, so later manual deletions remain intentional after export/import.
  22: backup => ({
    ...backup,
    version: 22,
    dataSchemaVersion: 22,
    routines: Array.isArray(backup.routines) ? backup.routines.map(repairShortenedCycles) : backup.routines,
  }),
  // A missing pending queue means no copied work; retain every saved record.
  23: backup => ({ ...backup, version: 23, dataSchemaVersion: 23 }),
  24: backup => ({
    ...backup,
    version: 24,
    dataSchemaVersion: 24,
    routines: Array.isArray(backup.routines) ? backup.routines.map(addDeletedWorkoutStages) : backup.routines,
    templates: Array.isArray(backup.templates) ? backup.templates.map(addDeletedWorkoutStages) : backup.templates,
    archives: addArchivedDeletedWorkoutStages(backup.archives),
  }),
  25: backup => ({
    ...backup,
    version: 25,
    dataSchemaVersion: 25,
    routines: Array.isArray(backup.routines) ? backup.routines.map(addDeloadInterval) : backup.routines,
    templates: Array.isArray(backup.templates) ? backup.templates.map(addDeloadInterval) : backup.templates,
    archives: addArchivedDeloadIntervals(backup.archives),
  }),
  26: backup => ({
    ...backup,
    version: 26,
    dataSchemaVersion: 26,
    routines: mapRestRecords(backup.routines, convertDeloadsToRest),
    templates: mapRestRecords(backup.templates, convertDeloadsToRest),
    archives: mapRestRecords(backup.archives, convertArchivedDeloadsToRest),
  }),
  27: backup => ({
    ...backup,
    version: 27,
    dataSchemaVersion: 27,
    routines: mapRestRecords(backup.routines, addBicepsOptions),
    templates: mapRestRecords(backup.templates, addBicepsOptions),
    archives: mapRestRecords(backup.archives, addArchivedBicepsOptions),
  }),
};

export const migrateBackup = original => {
  if (!Number.isInteger(original?.version) || original.version < 1 || original.version > BACKUP_VERSION) {
    throw new Error('This is not a supported McIlroy Method backup.');
  }

  let backup = original;
  for (let version = original.version + 1; version <= BACKUP_VERSION; version += 1) {
    const migrate = backupMigrations[version];
    if (!migrate) {
      throw new Error(`Missing backup migration for version ${version}.`);
    }
    backup = migrate(backup);
  }
  return backup;
};

export const exportBackup = (profiles, routines, templates = [], archives = []) => JSON.stringify({
  format: 'mcilroy-method-backup',
  version: BACKUP_VERSION,
  dataSchemaVersion: DATABASE_VERSION,
  exportedAt: new Date().toISOString(),
  profiles,
  routines,
  templates,
  archives,
}, null, 2);

export const parseBackup = contents => {
  const migrated = migrateBackup(JSON.parse(contents));
  // Normalize even current-version files: hand-edited or partially copied backups may
  // contain dangling active-workout references, which startup must never chase.
  const backup = retireStrongmanData(migrated);
  if (backup.format !== 'mcilroy-method-backup' ||
      !Array.isArray(backup.profiles) || !Array.isArray(backup.routines) ||
      !Array.isArray(backup.templates) || !Array.isArray(backup.archives)) {
    throw new Error('This is not a supported McIlroy Method backup.');
  }
  [...backup.routines, ...backup.templates].forEach(validateStrongmanRecord);
  [...backup.routines, ...backup.templates].forEach(validateDeloadRecord);
  [...backup.routines, ...backup.templates].forEach(validateBicepsRecord);
  backup.profiles.forEach(validateProfileCompetitions);
  return backup;
};
