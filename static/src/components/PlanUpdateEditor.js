import React, { useEffect, useRef, useState } from 'react';
import NumberInput from './NumberInput';
import LiftProgressionControls from './LiftProgressionControls';
import DeloadControls, { describeDeloadInterval } from './DeloadControls';
import BicepsControls from './BicepsControls';
import { getLiftProgressionMode } from '../data/routineGeneration';
import { getPlanUpdateSummary, updateRoutinePlan } from '../data/routineUpdates';
import { buildPlanCalendar, formatCalendarDate, localDateKey } from '../data/planCalendar';
import { useCalendarDay } from './WorkoutWeekLabel';
import './PlanUpdateEditor.css';

const lifts = [
  { key: 'squat', label: 'Squat', max: 'maxSquat' },
  { key: 'press', label: 'Press', max: 'maxPress' },
  { key: 'deadlift', label: 'Deadlift', max: 'maxDead' },
];

const progressionLabels = {
  same: 'Keep maxes the same',
  fixed: 'Increase by set amounts',
  adaptive: 'Adapt from completed sets',
};

const accessoryChoices = {
  pressWeakPoint: [
    ['', 'None'],
    ['Shoulders', 'Shoulders — Dumbbell overhead press'],
    ['Triceps', 'Triceps — Tricep extensions'],
  ],
  deadliftWeakPoint: [
    ['', 'None'],
    ['Back', 'Back — Bent over rows'],
    ['Glutes', 'Glutes — Hip thrusters'],
    ['Hamstrings', 'Hamstrings — Romanian deadlifts'],
  ],
};

// Older plans may predate optional controls. Match generator behavior when
// displaying them, so opening the editor does not introduce settings changes.
const initialDraft = inputs => ({
  ...inputs,
  maxProgressionMode: inputs.maxProgressionMode || 'fixed',
  deloadInterval: inputs.deloadInterval ?? 0,
  liftProgressionModes: { ...inputs.liftProgressionModes },
  squatIncrement: inputs.squatIncrement ?? 0,
  pressIncrement: inputs.pressIncrement ?? 0,
  deadliftIncrement: inputs.deadliftIncrement ?? 0,
  pressWeakPoint: inputs.pressWeakPoint || '',
  deadliftWeakPoint: inputs.deadliftWeakPoint || '',
  includeBackoffSets: Boolean(inputs.includeBackoffSets),
  ...Object.fromEntries(lifts.flatMap(({ key }) => [
    [`${key}BicepsEnabled`, Boolean(inputs[`${key}BicepsEnabled`])],
    [`${key}TabataEnabled`, Boolean(inputs[`${key}TabataEnabled`])],
    [`${key}EventEnabled`, Boolean(inputs[`${key}EventEnabled`])],
    [`${key}EventMovement`, inputs[`${key}EventMovement`] || ''],
    [`${key}EventSets`, inputs[`${key}EventSets`] ?? ''],
    [`${key}EventReps`, inputs[`${key}EventReps`] ?? ''],
  ])),
  ...(inputs.microCycles && { microCycles: inputs.microCycles.map(cycle => ({ ...cycle })) }),
});

const eventDescription = (inputs, key) => inputs[`${key}EventEnabled`]
  ? `${String(inputs[`${key}EventMovement`]).trim()} · ${inputs[`${key}EventSets`]} × ${inputs[`${key}EventReps`]}`
  : 'Off';

const describeChanges = (before, after) => {
  const changes = [];
  const add = (label, previous, next) => {
    if (String(previous) !== String(next)) changes.push({ label, previous, next });
  };
  lifts.forEach(({ key, label }) => add(`${label} day Tabata`, before[`${key}TabataEnabled`] ? 'On' : 'Off', after[`${key}TabataEnabled`] ? 'On' : 'Off'));
  lifts.forEach(({ key, label }) => add(`${label} day biceps curls`, before[`${key}BicepsEnabled`] ? 'On' : 'Off', after[`${key}BicepsEnabled`] ? 'On' : 'Off'));
  lifts.forEach(({ max, label }) => add(`${label} starting max`, `${Number(before[max])} lb`, `${Number(after[max])} lb`));
  if (after.mesoMode) {
    add('Max progression', progressionLabels[before.maxProgressionMode], progressionLabels[after.maxProgressionMode]);
    lifts.forEach(({ key, label }) => {
      const description = inputs => inputs.liftProgressionModes[key]
        ? progressionLabels[inputs.liftProgressionModes[key]]
        : `Use shared setting (${progressionLabels[inputs.maxProgressionMode]})`;
      add(`${label} progression`, description(before), description(after));
      if (getLiftProgressionMode(after, key) === 'fixed') {
        add(`${label} increase per microcycle`, getLiftProgressionMode(before, key) === 'fixed' ? `${Number(before[`${key}Increment`])} lb` : 'Not used', `${Number(after[`${key}Increment`])} lb`);
      }
    });
  }
  lifts.forEach(({ key, label }) => add(`${label} day Strongman`, eventDescription(before, key), eventDescription(after, key)));
  if (after.mesoMode) {
    add('Deload weeks', describeDeloadInterval(before.deloadInterval), describeDeloadInterval(after.deloadInterval));
    after.microCycles.forEach((cycle, index) => {
      add(`Cycle ${index + 1} duration`, before.microCycles[index].duration, cycle.duration);
      add(`Cycle ${index + 1} volume`, before.microCycles[index].volume, cycle.volume);
    });
  } else {
    add('Cycle duration', before.duration, after.duration);
    add('Training volume', before.mainLiftChoice, after.mainLiftChoice);
  }
  add('Low-volume back-off sets', before.includeBackoffSets ? 'On' : 'Off', after.includeBackoffSets ? 'On' : 'Off');
  Object.entries(accessoryChoices).forEach(([key, choices]) => {
    const description = value => choices.find(([option]) => option === value)?.[1] || value;
    add(key === 'pressWeakPoint' ? 'Press accessory' : 'Deadlift accessory', description(before[key]), description(after[key]));
  });
  return changes;
};

export const PlanUpdateEditor = ({ routine, onSave, onCancel }) => {
  const [original] = useState(() => initialDraft(routine.inputs));
  const [draft, setDraft] = useState(() => initialDraft(routine.inputs));
  const [review, setReview] = useState(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const headingRef = useRef(null);
  const calendarDay = useCalendarDay();
  const changes = describeChanges(original, draft);

  useEffect(() => {
    headingRef.current?.focus();
  }, [review]);

  const changeInput = event => {
    const { name, type, checked, value } = event.target;
    setDraft(current => ({ ...current, [name]: type === 'checkbox' ? checked : value }));
    setError('');
  };

  const changeCycle = (index, key, value) => {
    setDraft(current => ({
      ...current,
      microCycles: current.microCycles.map((cycle, cycleIndex) => cycleIndex === index ? { ...cycle, [key]: value } : cycle),
    }));
    setError('');
  };

  const reviewChanges = event => {
    event.preventDefault();
    if (!changes.length) return;
    try {
      const updated = updateRoutinePlan(routine, draft);
      setReview({ ...getPlanUpdateSummary(routine, updated, calendarDay), routine: updated });
      setError('');
    } catch (reviewError) {
      setError(reviewError.message || 'Could not review this update. Check the plan settings and try again.');
    }
  };

  const save = async () => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setError('');
    try {
      await onSave(draft);
    } catch (saveError) {
      setError(saveError.message || 'Could not save the update. Your changes are still here; please try again.');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const lowVolume = draft.mesoMode
    ? draft.microCycles.some(cycle => cycle.volume === 'Low')
    : draft.mainLiftChoice === 'Low';
  const cycles = draft.mesoMode ? draft.microCycles : [{ duration: draft.duration }];
  const originalCycles = original.mesoMode ? original.microCycles : [{ duration: original.duration }];
  const shortening = cycles.some((cycle, index) => cycle.duration === '3 weeks' && originalCycles[index].duration === '5 weeks');
  const lengthening = cycles.some((cycle, index) => cycle.duration === '5 weeks' && originalCycles[index].duration === '3 weeks');
  const durationChanged = shortening || lengthening;
  const deloadChanged = Number(original.deloadInterval) !== Number(draft.deloadInterval);
  const scheduleChanged = durationChanged || deloadChanged;
  const unfinishedCycles = new Set(routine.workouts.filter(workout => !workout.completedAt && !workout.skippedAt).map(workout => workout.cycleIndex));
  const canLengthenFutureCycles = cycles.some((cycle, index) => unfinishedCycles.has(index) && cycle.duration !== '5 weeks');
  const lengthenFutureCycles = () => {
    setDraft(current => ({
      ...current,
      microCycles: current.microCycles.map((cycle, index) => unfinishedCycles.has(index) ? { ...cycle, duration: '5 weeks' } : cycle),
    }));
    setError('');
  };
  const calendarBefore = review && scheduleChanged ? buildPlanCalendar(routine, calendarDay) : null;
  const calendarAfter = review && scheduleChanged ? buildPlanCalendar(review.routine, calendarDay) : null;
  const addedRestWeeks = review ? (review.routine.deloadRestCycles || []).filter(index => !(routine.deloadRestCycles || []).includes(index)).length : 0;
  const removedRestWeeks = review ? (routine.deloadRestCycles || []).filter(index => !(review.routine.deloadRestCycles || []).includes(index)).length : 0;

  return (
    <section className="plan-update-editor" aria-labelledby="plan-update-heading" aria-busy={saving}>
      <header className="plan-update-header">
        <p className="eyebrow">{routine.name}</p>
        <h1 id="plan-update-heading" tabIndex={-1} ref={headingRef}>{review ? 'Review changes' : 'Update plan'}</h1>
        <p>Update future workouts in this plan. Completed workouts and sessions already started keep their recorded weights, exercises, and results.</p>
      </header>
      {review ? (
        <div className="panel plan-update-panel">
          <div className="plan-update-impact" role="status">
            <strong>{review.changedWorkouts} future {review.changedWorkouts === 1 ? 'workout' : 'workouts'} will change</strong>
            <p>{review.completedWorkouts} completed · {review.startedWorkouts} already started — preserved</p>
            {addedRestWeeks > 0 && <p>{addedRestWeeks} full rest {addedRestWeeks === 1 ? 'week' : 'weeks'} will be added · 0 workouts</p>}
            {removedRestWeeks > 0 && <p>{removedRestWeeks} full rest {removedRestWeeks === 1 ? 'week' : 'weeks'} will be removed · 0 workouts</p>}
            {review.addedWorkouts > 0 && <React.Fragment>
              <strong>{review.addedWorkouts} future {review.addedWorkouts === 1 ? 'workout' : 'workouts'} will be added</strong>
              <p>{Object.entries(review.addedByName).map(([name, count]) => `${name}: ${count}`).join(' · ')}</p>
            </React.Fragment>}
            {review.removedWorkouts > 0 && <React.Fragment>
              <strong>{review.removedWorkouts} unstarted {review.removedWorkouts === 1 ? 'workout' : 'workouts'} will be removed</strong>
              <p>{Object.entries(review.removedByName).map(([name, count]) => `${name}: ${count}`).join(' · ')}</p>
            </React.Fragment>}
            {review.preservedExtraWorkouts > 0 && <p>{review.preservedExtraWorkouts} recorded or started {review.preservedExtraWorkouts === 1 ? 'workout falls' : 'workouts fall'} outside the shorter schedule and will stay in the plan.</p>}
            {!review.changedWorkouts && !review.removedWorkouts && !review.addedWorkouts && <p>{addedRestWeeks || removedRestWeeks ? 'Your workout prescriptions stay the same. The calendar changes to include the selected rest weeks.' : 'These settings will be saved, but no remaining workout prescriptions change.'}</p>}
          </div>
          <h2 className="plan-update-subheading">Your changes</h2>
          <dl className="plan-update-changes">
            {changes.map(change => (
              <div key={change.label}>
                <dt>{change.label}</dt>
                <dd><span><small>From</small>{change.previous}</span><span><small>To</small>{change.next}</span></dd>
              </div>
            ))}
          </dl>
          {calendarBefore && calendarAfter && <section className="plan-update-dates" aria-label="Estimated end change">
            <h2 className="plan-update-subheading">Estimated end</h2>
            <dl>
              {[['Before', calendarBefore], ['After', calendarAfter]].map(([label, calendar]) => <div key={label}>
                <dt>{label}</dt>
                <dd>{calendar.end ? <time dateTime={localDateKey(calendar.end)}>{formatCalendarDate(calendar.end)}</time> : 'Not recorded'}</dd>
                <dd>{calendar.remainingWeeks} {calendar.remainingWeeks === 1 ? 'week' : 'weeks'} remaining</dd>
              </div>)}
            </dl>
            {localDateKey(calendarBefore.end) === localDateKey(calendarAfter.end) &&
              calendarBefore.remainingWeeks === calendarAfter.remainingWeeks && <p className="field-help">The estimated end stays the same because the remaining schedule still spans the same number of weeks. Started and recorded weeks are kept.</p>}
          </section>}
          {scheduleChanged && review.futureWeeks?.length > 0 && <section className="plan-update-schedule" aria-label="Remaining workout schedule">
            <h2 className="plan-update-subheading">Remaining workout schedule</h2>
            <ol>
              {review.futureWeeks.map((week, index) => <li key={index}>
                <strong>{week.cycleLabel ? `${week.cycleLabel} · ` : ''}{week.weekLabel} · {week.workouts.length} {week.workouts.length === 1 ? 'workout' : 'workouts'}</strong>
                <p>{week.isRestWeek ? 'Full rest week. Nothing to start or mark complete.' : week.workouts.join(' → ')}</p>
              </li>)}
            </ol>
          </section>}
          {review.removedOverrides > 0 && <p className="plan-update-warning">The removed workouts include {review.removedOverrides} customized {review.removedOverrides === 1 ? 'exercise' : 'exercises'}. Those exercise edits will be removed with their workouts.</p>}
          <p className="plan-update-note">{review.preservedOverrides > 0 ? `${review.preservedOverrides} individual exercise ${review.preservedOverrides === 1 ? 'customization stays' : 'customizations stay'} in place on remaining workouts. ` : ''}Individual exercise edits on remaining workouts are kept, including customized exercises whose plan option you turn off. Edit those exercises from the workout if needed.</p>
          {shortening && <p className="plan-update-note">Remaining workouts keep their order. Only untouched weeks after your latest recorded or started workout are combined. Earlier weeks keep their original schedule, so the total cycle may span more than three calendar weeks.</p>}
          {lengthening && <p className="plan-update-note">Lengthened cycles keep recorded or started weeks and all earlier weeks on their existing schedule. Only untouched later weeks are split into separate weeks, restoring omitted Deadlift and dedicated Strongman days. A cycle already underway may span fewer than five calendar weeks.</p>}
          {deloadChanged && <p className="plan-update-note">Deload changes apply to upcoming cycle breaks. Each is a full rest week with 0 workouts. Recorded training stays in place. No deload is added after the final cycle.</p>}
          {!scheduleChanged && <p className="plan-update-note">Your workout order and cycle schedule stay the same.</p>}
          {error && <p className="plan-update-error" role="alert">{error}</p>}
          <div className="plan-update-actions">
            <button type="button" className="primary-button" disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save update'}</button>
            <button type="button" className="secondary-button" disabled={saving} onClick={() => { setReview(null); setError(''); }}>Back to editing</button>
            <button type="button" className="text-button" disabled={saving} onClick={onCancel}>Cancel</button>
          </div>
        </div>
      ) : (
        <form className="panel plan-update-panel" onSubmit={reviewChanges}>
          <fieldset className="plan-update-group plan-update-tabata">
            <legend>Tabata sprints</legend>
            <p className="field-help">Finish with 8 rounds of 20 seconds sprint / 10 seconds rest after accessories, Strongman work, and biceps curls.</p>
            <div className="plan-update-checks">
              {lifts.map(({ key, label }) => (
                <label className="check-label standalone-check" key={key}>
                  <input type="checkbox" name={`${key}TabataEnabled`} checked={draft[`${key}TabataEnabled`]} onChange={changeInput} />
                  <span>Add Tabata sprints to {label} day</span>
                </label>
              ))}
            </div>
          </fieldset>
          <BicepsControls inputs={draft} onChange={changeInput} className="plan-update-group" />
          <fieldset className="plan-update-group">
            <legend>Weights and progression</legend>
            <p className="field-help">Use pounds. Starting maxes are the baseline for cycle 1. Each future workout uses its original cycle number and the plan's weekly percentages; changing volume changes those prescriptions. Past workouts stay unchanged.</p>
            <div className="field-grid three-fields">
              {lifts.map(({ max, label }) => <NumberInput key={max} name={max} label={`${label} max`} controlFunc={changeInput} content={draft[max]} min={1} max={1001} />)}
            </div>
            {draft.mesoMode ? (
              <React.Fragment>
                <LiftProgressionControls inputs={draft} sharedControl="select" onChange={changes => {
                  setDraft(current => ({ ...current, ...changes }));
                  setError('');
                }} />
                {lifts.some(({ key }) => getLiftProgressionMode(draft, key) === 'fixed') && <p className="field-help">Fixed increases use the cycle 1 starting max. Cycle 2 adds the amount once, cycle 3 adds it twice, even when you update the plan midway through.</p>}
              </React.Fragment>
            ) : <p className="field-help plan-update-note">This plan has one cycle. Its weekly weight progression follows the selected training volume.</p>}
          </fieldset>
          <fieldset className="plan-update-group">
            <legend>Strongman events by day</legend>
            <p className="field-help">Change the event, sets, or reps for each lifting day.</p>
            {lifts.map(({ key, label }) => (
              <div className="event-option" key={key}>
                <label className="check-label standalone-check">
                  <input type="checkbox" name={`${key}EventEnabled`} checked={draft[`${key}EventEnabled`]} onChange={changeInput} />
                  <span>Add a Strongman event to {label} day</span>
                </label>
                {draft[`${key}EventEnabled`] && <div className="event-fields">
                  <label className="form-field event-movement">
                    <span className="field-label">{label} event movement</span>
                    <input className="number-input" required type="text" name={`${key}EventMovement`} value={draft[`${key}EventMovement`]} onChange={changeInput} />
                  </label>
                  <NumberInput name={`${key}EventSets`} label={`${label} event sets`} controlFunc={changeInput} content={draft[`${key}EventSets`]} min={1} max={20} />
                  <NumberInput name={`${key}EventReps`} label={`${label} event reps`} controlFunc={changeInput} content={draft[`${key}EventReps`]} min={1} max={100} />
                </div>}
              </div>
            ))}
          </fieldset>
          <fieldset className="plan-update-group">
            <legend>Cycle length</legend>
            <p className="field-help" id="plan-update-duration-help">Changing to 5 weeks spreads remaining untouched weeks out and restores omitted Deadlift and dedicated Strongman days. Changing to 3 weeks combines remaining untouched weeks in pairs. In each cycle, weeks with completed, skipped, started, or logged workouts and all earlier weeks keep their original schedule. Your estimated end date follows the updated schedule.</p>
            {draft.mesoMode && cycles.length > 1 && <p><button type="button" className="secondary-button" disabled={!canLengthenFutureCycles} onClick={lengthenFutureCycles}>Set future cycles to 5 weeks</button></p>}
            <div className="plan-update-volumes">
              {cycles.map((cycle, index) => (
                <label className="form-field" key={index}>
                  <span className="field-label">{draft.mesoMode ? `Cycle ${index + 1} duration` : 'Cycle duration'}</span>
                  <select className="select-input" name="duration" data-cycle-index={index} value={cycle.duration} aria-describedby="plan-update-duration-help" onChange={event => draft.mesoMode ? changeCycle(index, 'duration', event.target.value) : changeInput(event)}>
                    <option>5 weeks</option><option>3 weeks</option>
                  </select>
                </label>
              ))}
            </div>
          </fieldset>
          {draft.mesoMode && <DeloadControls interval={draft.deloadInterval} cycleCount={draft.microCycles.length}
            onChange={deloadInterval => { setDraft(current => ({ ...current, deloadInterval })); setError(''); }} />}
          <fieldset className="plan-update-group">
            <legend>Volume and accessories</legend>
            <div className="plan-update-volumes">
              {draft.mesoMode ? draft.microCycles.map((cycle, index) => (
                <label className="form-field" key={index}>
                  <span className="field-label">Cycle {index + 1} volume <small>({cycle.duration})</small></span>
                  <select className="select-input" name="volume" data-cycle-index={index} value={cycle.volume} onChange={event => changeCycle(index, 'volume', event.target.value)}>
                    <option>Low</option><option>High</option>
                  </select>
                </label>
              )) : (
                <label className="form-field">
                  <span className="field-label">Training volume</span>
                  <select className="select-input" name="mainLiftChoice" value={draft.mainLiftChoice} onChange={changeInput}><option>Low</option><option>High</option></select>
                </label>
              )}
            </div>
            <label className="check-label standalone-check plan-update-backoff">
              <input type="checkbox" name="includeBackoffSets" checked={draft.includeBackoffSets} onChange={changeInput} />
              <span>Include three descending back-off sets</span>
            </label>
            <p className="field-help">Back-off sets apply to low-volume cycles only.{!lowVolume && ' Your current cycles all use high volume.'}</p>
            <div className="plan-update-accessories">
              {Object.entries(accessoryChoices).map(([key, choices]) => (
                <label className="form-field" key={key}>
                  <span className="field-label">{key === 'pressWeakPoint' ? 'Press weak point' : 'Deadlift weak point'}</span>
                  <select className="select-input" name={key} value={draft[key]} onChange={changeInput}>
                    {choices.map(([value, label]) => <option value={value} key={value}>{label}</option>)}
                  </select>
                </label>
              ))}
            </div>
          </fieldset>
          <p className="plan-update-note">Individual exercise edits on remaining workouts are kept. Review the exact changes and any workouts that will be added or removed before saving. Existing workouts keep their order and the dedicated Strongman day setting stays the same.</p>
          {error && <p className="plan-update-error" role="alert">{error}</p>}
          <div className="plan-update-actions">
            <button type="submit" className="primary-button" disabled={!changes.length}>Review changes</button>
            <button type="button" className="text-button" onClick={onCancel}>Cancel</button>
          </div>
        </form>
      )}
    </section>
  );
};

export default PlanUpdateEditor;
