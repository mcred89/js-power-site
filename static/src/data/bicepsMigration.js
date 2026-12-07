import { isStrengthPlan } from './deloadMigration';

const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
const legacyOptions = {
  squatBicepsEnabled: false,
  pressBicepsEnabled: true,
  deadliftBicepsEnabled: false,
};

// The old generator always put curls on Press day. Record that setting without
// rebuilding any saved workout, including completed sessions and manual edits.
export const addBicepsOptions = record => {
  if (!isStrengthPlan(record) || Object.keys(legacyOptions).every(key => has(record.inputs, key))) return record;
  return { ...record, inputs: { ...legacyOptions, ...record.inputs } };
};

export const addArchivedBicepsOptions = archive => {
  const record = addBicepsOptions(archive?.record);
  return record === archive?.record ? archive : { ...archive, record };
};

export const validateBicepsRecord = record => {
  if (!isStrengthPlan(record)) return;
  if (Object.keys(legacyOptions).some(key => has(record.inputs, key) && typeof record.inputs[key] !== 'boolean')) {
    throw new Error('The backup contains an invalid biceps day setting. Choose whether to include curls on each day.');
  }
};
