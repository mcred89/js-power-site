import React from 'react';

const lifts = [
  { key: 'squat', label: 'Squat' },
  { key: 'press', label: 'Press' },
  { key: 'deadlift', label: 'Deadlift' },
];

const BicepsControls = ({ inputs, onChange, className = 'event-group' }) => (
  <fieldset className={className}>
    <legend className="option-title">Biceps curls <span className="optional-label">Optional</span></legend>
    <p className="field-help">Add 3 sets of 5–20 curls to any lifting day. Curls always come last, after Strongman events and Tabata sprints.</p>
    {lifts.map(({ key, label }) => (
      <div className="event-option" key={key}>
        <label className="check-label standalone-check">
          <input type="checkbox" name={`${key}BicepsEnabled`} checked={Boolean(inputs[`${key}BicepsEnabled`])} onChange={onChange} />
          <span>Add biceps curls to {label} day</span>
        </label>
      </div>
    ))}
  </fieldset>
);

export default BicepsControls;
