export const deloadInterval = inputs => Number(inputs?.deloadInterval || 0);

export const hasDeloadAfterCycle = (inputs, cycleIndex) => {
  const interval = deloadInterval(inputs);
  return Boolean(inputs?.mesoMode) && Number.isInteger(interval) && interval > 0 && interval <= 100 &&
    cycleIndex < (inputs.microCycles?.length || 0) - 1 && (cycleIndex + 1) % interval === 0;
};

export const deloadIntervalChanged = (before, after) => deloadInterval(before) !== deloadInterval(after);
