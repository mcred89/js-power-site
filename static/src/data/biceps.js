import { isTabataExercise } from './tabata';

// Legacy Press curls were generated; unmarked curls on other days can be
// imported/custom work. Keep that distinction when editing or copying plans.
export const isGeneratedBiceps = (exercise, workoutName) => exercise.generated?.movement === 'Curls' &&
  (workoutName === 'Press' || exercise.generatedRole === 'biceps');

// Keep retained custom work ahead of curls, with every Tabata finisher last.
export const orderWorkoutFinishers = (exercises, workoutName) => {
  const work = [];
  const biceps = [];
  const tabata = [];
  exercises.forEach(exercise => {
    const isTabata = exercise.generated?.movement === 'Tabata sprints' || isTabataExercise({
      weight: exercise.overrides?.weight ?? exercise.generated?.weight,
      prescription: exercise.overrides?.prescription ?? exercise.generated?.prescription,
    });
    if (isTabata) tabata.push(exercise);
    else if (isGeneratedBiceps(exercise, workoutName)) biceps.push(exercise);
    else work.push(exercise);
  });
  return [...work, ...biceps, ...tabata];
};
