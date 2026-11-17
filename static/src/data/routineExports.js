import { buildRoutinePlan, getLiftProgressionMode } from './routineGeneration';

// Export formatting belongs to the optional calculator/export UI, not tracker startup.
const escapeCsv = value => `"${String(value).replace(/"/g, '""')}"`;
export const routineToCsv = props => {
  const rows = [['Microcycle', 'Week', 'Day', 'Session', 'Movement', 'Weight (lb)', 'Prescription']];
  buildRoutinePlan(props).forEach((cycle, cycleIndex) => cycle.weeks.forEach((week, weekIndex) => {
    if (cycle.deloadWeekIndex === weekIndex) rows.push([cycleIndex + 1, 'Deload', '', 'Full rest week', '', '', '0 workouts']);
    week.forEach(day => day.exercises.forEach(exercise => rows.push([
      cycleIndex + 1, day.isDeload ? 'Deload' : weekIndex + 1, day.dayNumber, day.name,
      exercise.movement, exercise.weight, exercise.prescription,
    ])));
  }));
  return rows.map(row => row.map(escapeCsv).join(',')).join('\n');
};

export const routineToMarkdown = props => buildRoutinePlan(props).map((cycle, cycleIndex) => {
  const maxes = [
    ['squat', 'Squat', 'maxSquat'],
    ['press', 'Press', 'maxPress'],
    ['deadlift', 'Deadlift', 'maxDead'],
  ].map(([key, label, maxKey]) => `${label} ${cycle.effectiveMaxes[maxKey]} lb${getLiftProgressionMode(props, key) === 'adaptive' && cycleIndex > 0 ? ' (projected; updates from completed sets)' : ''}`).join(' · ');
  const heading = props.mesoMode
    ? `## Microcycle ${cycleIndex + 1}: ${cycle.duration}, ${cycle.volume} volume\n\nMaxes: ${maxes}`
    : `## ${cycle.duration}, ${cycle.volume} volume`;
  const weeks = cycle.weeks.map((week, weekIndex) => {
    if (cycle.deloadWeekIndex === weekIndex) return '### Deload week\n\nFull rest week · 0 workouts';
    const sessions = week.map(day => {
      const exercises = day.exercises.map(exercise => `- ${exercise.movement}${exercise.weight !== '' ? `: ${exercise.weight} lb` : ''}${exercise.prescription ? ` · ${exercise.prescription}` : ''}`).join('\n');
      return `#### Day ${day.dayNumber}: ${day.name}\n\n${exercises}`;
    }).join('\n\n');
    return `### ${week[0]?.isDeload ? 'Deload week' : `Week ${weekIndex + 1}`}\n\n${sessions}`;
  }).join('\n\n');
  return `${heading}\n\n${weeks}`;
}).join('\n\n---\n\n');
