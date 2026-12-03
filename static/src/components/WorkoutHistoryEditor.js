import React, { useEffect, useRef, useState } from 'react';
import { createWorkoutHistoryDraft } from '../data/workoutHistory';
import { isTabataRound } from '../data/tabata';
import { RpePicker } from './RpePicker';
import { useUnsavedChanges } from './useUnsavedChanges';
import './WorkoutHistoryEditor.css';

export const WorkoutHistoryEditor = ({ workout, onSave, onCancel }) => {
  const [original] = useState(workout);
  const [draft, setDraft] = useState(() => createWorkoutHistoryDraft(workout));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const savingRef = useRef(false);
  const headingRef = useRef(null);
  useUnsavedChanges(true, saving);
  useEffect(() => { headingRef.current?.focus(); }, []);

  const changeSet = (exerciseId, setId, values) => {
    setDraft(current => ({ ...current, exercises: current.exercises.map(exercise => (
      exercise.exerciseId === exerciseId ? { ...exercise, sets: exercise.sets.map(set => (
        set.id === setId ? { ...set, ...values } : set
      )) } : exercise
    )) }));
    setError('');
  };
  const save = async event => {
    event.preventDefault();
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setError('');
    try {
      await onSave(draft, original);
    } catch (failure) {
      setError(failure.message || 'Could not save this workout. Your changes are still here; please try again.');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return <form className="workout-history-editor" onSubmit={save}>
    <h2 tabIndex="-1" ref={headingRef}>Edit recorded workout</h2>
    <p className="field-help">Correct your results and save. The workout keeps its original date and stays in History. Adaptive plans will use corrected results for future workouts.</p>
    <fieldset disabled={saving} className="history-editor-fields">
      {original.session.exercises.map((exercise, exerciseIndex) => (
        <section className="history-exercise" key={exercise.exerciseId} aria-label={exercise.movement}>
          <h3>{exercise.movement}</h3>
          {exercise.original && <p>Substituted for {exercise.original.movement}</p>}
          <p>{exercise.prescription || 'Open work'}</p>
          {exercise.sets.map((set, setIndex) => {
            const edited = draft.exercises[exerciseIndex].sets[setIndex];
            const tabata = isTabataRound(exercise, set);
            const label = `${tabata && !Object.prototype.hasOwnProperty.call(set, 'tabataTimer') ? 'Round' : 'Set'} ${set.number}`;
            return <fieldset className="history-editor-set" key={set.id}>
              <legend>{label}</legend>
              <label className="history-editor-status"><span className="field-label">Result</span>
                <select aria-label={`${exercise.movement} ${label} result`} value={edited.status}
                  onChange={event => changeSet(exercise.exerciseId, set.id, { status: event.target.value })}>
                  <option value="completed">Completed</option>
                  <option value="skipped">Skipped</option>
                </select>
              </label>
              {!tabata && <div className="history-editor-metrics">
                <label><span className="field-label">Weight (lb)</span>
                  <input inputMode="decimal" value={edited.actualWeight ?? ''} placeholder="Open weight"
                    aria-label={`${exercise.movement} ${label} weight`} disabled={edited.status === 'skipped'}
                    onChange={event => changeSet(exercise.exerciseId, set.id, { actualWeight: event.target.value })} />
                </label>
                <label><span className="field-label">Reps</span>
                  <input inputMode="numeric" value={edited.actualReps ?? ''} placeholder="Open reps"
                    aria-label={`${exercise.movement} ${label} reps`} disabled={edited.status === 'skipped'}
                    onChange={event => changeSet(exercise.exerciseId, set.id, { actualReps: event.target.value })} />
                </label>
              </div>}
              {set.status !== 'completed' && edited.status === 'completed' && <p className="field-help">No set time was recorded for this result.</p>}
            </fieldset>;
          })}
        </section>
      ))}
      <RpePicker value={draft.rpe} onChange={rpe => setDraft(current => ({ ...current, rpe }))} />
      <button className="text-button" type="button" onClick={() => setDraft(current => ({ ...current, rpe: null }))}>Clear RPE</button>
    </fieldset>
    {error && <p role="alert">{error}</p>}
    <div className="button-row history-editor-actions">
      <button className="secondary-button" type="button" disabled={saving} onClick={onCancel}>Cancel</button>
      <button className="primary-button" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save changes'}</button>
    </div>
  </form>;
};
