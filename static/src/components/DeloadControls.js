import React from 'react';
import './DeloadControls.css';

export const describeDeloadInterval = interval => Number(interval) > 0
  ? `Every ${interval} ${Number(interval) === 1 ? 'microcycle' : 'microcycles'}`
  : 'Off';

const DeloadControls = ({ interval = 0, cycleCount, onChange }) => {
  const enabled = interval !== 0 && interval !== '0';
  return <fieldset className="option-group plan-update-group deload-controls">
    <legend className="option-title">Deload weeks</legend>
    <label className="check-label standalone-check">
      <input type="checkbox" name="deloadEnabled" checked={enabled} onChange={event => onChange(event.target.checked ? 2 : 0)} />
      <span>Include deload weeks</span>
    </label>
    {enabled && <label className="form-field">
      <span className="field-label">Deload every (microcycles)</span>
      <input className="number-input" type="number" name="deloadInterval" value={interval}
        required min={1} max={100} step={1}
        onChange={event => onChange(event.target.value === '' ? '' : Number(event.target.value))} />
    </label>}
    <p className="field-help">Add one light week after each interval of microcycles. No deload is added after the final cycle.</p>
    {enabled && <p className="field-help">Squat, press, and deadlift each get one session of 3 × 5 at 50% of that cycle’s max, rounded up to 5 lb. No back-off sets, accessories, Strongman, or Tabata.</p>}
    {enabled && Number(interval) >= cycleCount && <p className="field-help">This interval adds no deload weeks to a {cycleCount}-cycle plan. Choose a shorter interval or add more cycles.</p>}
  </fieldset>;
};

export default DeloadControls;
