// Legacy Press curls were generated; unmarked curls on other days can be
// imported/custom work. Keep that distinction when editing or copying plans.
export const isGeneratedBiceps = (exercise, workoutName) => exercise.generated?.movement === 'Curls' &&
  (workoutName === 'Press' || exercise.generatedRole === 'biceps');

export const moveBicepsLast = (exercises, workoutName) => [
  ...exercises.filter(exercise => !isGeneratedBiceps(exercise, workoutName)),
  ...exercises.filter(exercise => isGeneratedBiceps(exercise, workoutName)),
];
