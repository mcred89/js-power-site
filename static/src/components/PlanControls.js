import React, { useRef, useState } from 'react';
import { getLiftProgressionMode } from '../data/routineGeneration';
import { useUnsavedChanges } from './useUnsavedChanges';
import { describeDeloadInterval } from './DeloadControls';

export const RoutineNameEditor = ({ routine, onSave, label = 'Routine' }) => {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(routine.name);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const savingRef = useRef(false);
  useUnsavedChanges(editing, saving);

  const cancel = () => {
    setName(routine.name);
    setError('');
    setEditing(false);
  };

  if (!editing) return <button className="text-button" type="button" onClick={() => setEditing(true)}>Rename</button>;

  return (
    <form className="routine-name-editor" onSubmit={async event => {
      event.preventDefault();
      const nextName = name.trim();
      if (!nextName || savingRef.current) return;
      savingRef.current = true;
      setSaving(true);
      setError('');
      try {
        await onSave(nextName);
        setEditing(false);
      } catch (failure) {
        setError(failure.message || 'Could not save this name. Please try again.');
      } finally {
        savingRef.current = false;
        setSaving(false);
      }
    }}>
      <label className="form-field">
        <span className="field-label">{label} name</span>
        <input aria-label={`${label} name`} className="number-input" value={name} onChange={event => setName(event.target.value)} disabled={saving} required autoFocus />
      </label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="button-row">
        <button className="secondary-button" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save name'}</button>
        <button className="text-button" type="button" onClick={cancel} disabled={saving}>Cancel</button>
      </div>
    </form>
  );
};

const setupValue = value => value === true ? 'Yes' : value === false ? 'No' : value || 'Not set';
const progressionLabel = mode => ({
  same: 'Keep maxes the same',
  fixed: 'Fixed increases',
  adaptive: 'Adaptive from completed sets',
}[mode || 'fixed']);

export const PlanSetup = ({ routine }) => {
  const { inputs = {} } = routine;
  const eventLifts = [['squat', 'Squat day'], ['press', 'Press day'], ['deadlift', 'Deadlift day']];

  return (
    <details className="settings-card plan-setup">
      <summary>View plan setup</summary>
      <div className="setup-section">
        <h3>Starting maxes</h3>
        <dl className="setup-grid">
          <div><dt>Squat</dt><dd>{setupValue(inputs.maxSquat)} lb</dd></div>
          <div><dt>Press</dt><dd>{setupValue(inputs.maxPress)} lb</dd></div>
          <div><dt>Deadlift</dt><dd>{setupValue(inputs.maxDead)} lb</dd></div>
        </dl>
      </div>
      <div className="setup-section">
        <h3>Cycle structure</h3>
        {inputs.mesoMode ? (
          <>
            <p>Mesocycle with {inputs.microCycles?.length || 0} microcycles</p>
            <ol className="setup-cycles">
              {(inputs.microCycles || []).map((cycle, index) => <li key={index}>Cycle {index + 1}: {setupValue(cycle.duration)}, {setupValue(cycle.volume)} volume</li>)}
            </ol>
            <p><strong>Deload weeks:</strong> {describeDeloadInterval(inputs.deloadInterval)}{Number(inputs.deloadInterval) > 0 ? ' · One full rest week with 0 workouts at each interval, except after the final cycle.' : ''}</p>
            <p><strong>Shared max progression:</strong> {progressionLabel(inputs.maxProgressionMode)}</p>
            <dl className="setup-grid">
              {eventLifts.map(([key, label]) => {
                const mode = getLiftProgressionMode(inputs, key);
                return <div key={key}><dt>{label.replace(' day', '')} progression</dt><dd>{mode === 'fixed' ? `+${Number(inputs[`${key}Increment`]) || 0} lb per microcycle` : progressionLabel(mode)}</dd></div>;
              })}
            </dl>
          </>
        ) : <p>{setupValue(inputs.duration)} · {setupValue(inputs.mainLiftChoice)} volume</p>}
      </div>
      <div className="setup-section">
        <h3>Options</h3>
        <dl className="setup-grid">
          <div><dt>Back-off sets</dt><dd>{setupValue(inputs.includeBackoffSets)}</dd></div>
          <div><dt>Dedicated Strongman day</dt><dd>{setupValue(inputs.includeStrongmanDay)}</dd></div>
          <div><dt>Press weak point</dt><dd>{setupValue(inputs.pressWeakPoint)}</dd></div>
          <div><dt>Deadlift weak point</dt><dd>{setupValue(inputs.deadliftWeakPoint)}</dd></div>
        </dl>
      </div>
      <div className="setup-section">
        <h3>Biceps curls</h3>
        <p>After Strongman events and before Tabata sprints.</p>
        <dl className="setup-events">
          {eventLifts.map(([key, label]) => (
            <div key={key}><dt>{label}</dt><dd>{inputs[`${key}BicepsEnabled`] ? '3 sets × 5–20 reps' : 'None'}</dd></div>
          ))}
        </dl>
      </div>
      <div className="setup-section">
        <h3>Strongman events</h3>
        <dl className="setup-events">
          {eventLifts.map(([key, label]) => {
            const enabled = inputs[`${key}EventEnabled`];
            return <div key={key}><dt>{label}</dt><dd>{enabled ? `${setupValue(inputs[`${key}EventMovement`])} · ${setupValue(inputs[`${key}EventSets`])} sets × ${setupValue(inputs[`${key}EventReps`])} reps` : 'None'}</dd></div>;
          })}
        </dl>
      </div>
      <div className="setup-section">
        <h3>Tabata sprints</h3>
        <p>Always last, after accessories, Strongman work, and biceps curls.</p>
        <dl className="setup-events">
          {eventLifts.map(([key, label]) => (
            <div key={key}><dt>{label}</dt><dd>{inputs[`${key}TabataEnabled`] ? '8 rounds · 20 seconds sprint / 10 seconds rest' : 'None'}</dd></div>
          ))}
        </dl>
      </div>
    </details>
  );
};
