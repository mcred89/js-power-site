import React, { Component } from 'react';
import RadioOrCheckGroup from './RadioOrCheckGroup';
import NumberInput from './NumberInput';
import LiftProgressionControls from './LiftProgressionControls';
import DeloadControls from './DeloadControls';
import BicepsControls from './BicepsControls';
import { StrongmanCompetitionEditor } from './StrongmanCompetition';
import { normalizeStrongmanCompetition } from '../data/strongman';
import { useUnsavedChanges } from './useUnsavedChanges';

const RoutineCreationGuard = ({ saving }) => {
  useUnsavedChanges(saving, saving);
  return null;
};

const eventLifts = [
  { key: 'squat', label: 'Squat' },
  { key: 'press', label: 'Press' },
  { key: 'deadlift', label: 'Deadlift' },
];

const defaultFormState = {
  maxSquat: '',
  maxPress: '',
  maxDead: '',
  mainLiftChoices: ['Low', 'High'],
  mainLiftChoice: '',
  durationChoices: ['3 weeks', '5 weeks'],
  duration: '5 weeks',
  mesoMode: false,
  deloadInterval: 0,
  maxProgressionMode: 'fixed',
  liftProgressionModes: {},
  microCycles: [
    { duration: '5 weeks', volume: 'Low' },
    { duration: '5 weeks', volume: 'Low' },
  ],
  squatIncrement: '10',
  pressIncrement: '5',
  deadliftIncrement: '10',
  pressWeakPoint: '',
  deadliftWeakPoint: '',
  includeStrongmanDay: false,
  strongmanCompetition: null,
  includeBackoffSets: false,
  squatEventEnabled: false,
  squatEventMovement: '',
  squatEventSets: '',
  squatEventReps: '',
  pressEventEnabled: false,
  pressEventMovement: '',
  pressEventSets: '',
  pressEventReps: '',
  deadliftEventEnabled: false,
  deadliftEventMovement: '',
  deadliftEventSets: '',
  deadliftEventReps: '',
  squatTabataEnabled: false,
  pressTabataEnabled: false,
  deadliftTabataEnabled: false,
  squatBicepsEnabled: false,
  pressBicepsEnabled: false,
  deadliftBicepsEnabled: false,
  needsToFillOutForm: true,
};

const initialFormState = initialInputs => {
  const allowedInputs = Object.keys(defaultFormState).reduce((result, key) => (
    Object.prototype.hasOwnProperty.call(initialInputs || {}, key)
      ? { ...result, [key]: initialInputs[key] }
      : result
  ), {});
  return {
    ...defaultFormState,
    ...allowedInputs,
    mainLiftChoices: [...defaultFormState.mainLiftChoices],
    durationChoices: [...defaultFormState.durationChoices],
    liftProgressionModes: { ...allowedInputs.liftProgressionModes },
    microCycles: (allowedInputs.microCycles || defaultFormState.microCycles)
      .map(cycle => ({ ...cycle })),
    needsToFillOutForm: true,
  };
};

export class RoutineForm extends Component {
  constructor(props) {
    super(props);
    this.state = { ...initialFormState(props.initialInputs), competitionError: '', createError: '', creating: false };
    this.creating = false;
    this.mounted = false;
    this.handleChange = this.handleChange.bind(this);
    this.handleCheckbox = this.handleCheckbox.bind(this);
    this.handleSubmit = this.handleSubmit.bind(this);
    this.resetForm = this.resetForm.bind(this);
    this.handleCycleChange = this.handleCycleChange.bind(this);
    this.addCycle = this.addCycle.bind(this);
  }

  componentDidMount() { this.mounted = true; }

  componentDidUpdate(previousProps) {
    if (!previousProps.sharedCompetition || previousProps.sharedCompetition === this.props.sharedCompetition) return;
    // Shared meets are references, not editable drafts. Once that reference
    // changes or ends, its initial snapshot must not reappear as a new meet.
    this.setState(state => {
      const draft = state.strongmanCompetition;
      return draft && (draft === previousProps.sharedCompetition ||
        (draft.id && draft.id === previousProps.sharedCompetition.id))
        ? { strongmanCompetition: null, competitionError: '' } : null;
    });
  }

  componentWillUnmount() { this.mounted = false; }

  handleChange(event) {
    this.setState({ [event.target.name]: event.target.value });
  }

  handleCheckbox(event) {
    this.setState({
      [event.target.name]: event.target.checked,
      ...(event.target.name === 'includeStrongmanDay' ? { competitionError: '' } : {}),
    });
  }

  handleCycleChange(event) {
    const cycleIndex = Number(event.target.dataset.cycleIndex);
    const field = event.target.name;
    const microCycles = this.state.microCycles.map((cycle, index) => (
      index === cycleIndex ? { ...cycle, [field]: event.target.value } : cycle
    ));
    this.setState({ microCycles });
  }

  addCycle() {
    this.setState(state => ({
      microCycles: [...state.microCycles, { duration: '5 weeks', volume: 'Low' }],
    }));
  }

  removeCycle(cycleIndex) {
    this.setState(state => ({
      microCycles: state.microCycles.filter((cycle, index) => index !== cycleIndex),
    }));
  }

  async handleSubmit(event) {
    event.preventDefault();
    if (this.creating) return;
    const interval = this.state.deloadInterval;
    if (this.state.mesoMode && (String(interval).trim() === '' ||
        !Number.isInteger(Number(interval)) || Number(interval) < 0 || Number(interval) > 100)) {
      this.setState({ createError: 'Enter a whole number from 1 to 100 for the deload interval, or turn deload weeks off.' });
      return;
    }
    let strongmanCompetition;
    try {
      strongmanCompetition = this.props.sharedCompetition || (this.state.includeStrongmanDay
        ? normalizeStrongmanCompetition(this.state.strongmanCompetition) : null);
    } catch (error) {
      this.setState({ competitionError: error.message });
      return;
    }
    const submitted = {
      ...this.state,
      deloadInterval: this.state.mesoMode ? Number(interval) : 0,
      strongmanCompetition,
    };
    delete submitted.competitionError;
    delete submitted.createError;
    delete submitted.creating;
    if (this.props.onCreate) {
      this.creating = true;
      this.setState({ competitionError: '', createError: '', creating: true });
      try {
        const pending = this.props.onCreate(submitted);
        if (pending?.then) await pending;
      } catch (error) {
        if (this.mounted) this.setState({ createError: error.message || 'Could not create your plan. Your entries are still here; please try again.' });
      } finally {
        this.creating = false;
        if (this.mounted) this.setState({ creating: false });
      }
      return;
    }
    this.setState({ ...submitted, competitionError: '', needsToFillOutForm: false });
  }

  resetForm() {
    this.setState({ needsToFillOutForm: true });
  }

  renderEventFields(eventLift) {
    const enabledName = `${eventLift.key}EventEnabled`;
    const enabled = this.state[enabledName];

    return (
      <div className="event-option" key={eventLift.key}>
        <label className="check-label">
          <input
            type="checkbox"
            name={enabledName}
            checked={enabled}
            onChange={this.handleCheckbox}
          />
          <span>Add a Strongman event to {eventLift.label} day</span>
        </label>
        {enabled && (
          <div className="event-fields">
            <label className="form-field event-movement">
              <span className="field-label">Movement</span>
              <input
                className="number-input"
                type="text"
                name={`${eventLift.key}EventMovement`}
                value={this.state[`${eventLift.key}EventMovement`]}
                onChange={this.handleChange}
                placeholder="e.g. Farmer's carry"
                required
              />
            </label>
            <NumberInput
              name={`${eventLift.key}EventSets`}
              label="Sets"
              controlFunc={this.handleChange}
              content={this.state[`${eventLift.key}EventSets`]}
              min={1}
              max={20}
            />
            <NumberInput
              name={`${eventLift.key}EventReps`}
              label="Reps"
              controlFunc={this.handleChange}
              content={this.state[`${eventLift.key}EventReps`]}
              min={1}
              max={100}
            />
          </div>
        )}
      </div>
    );
  }

  render() {
    if (!this.state.needsToFillOutForm && this.props.renderResult) {
      return this.props.renderResult(this.state, this.resetForm);
    }

    return (
      <div className="page routine-form-page">
        <RoutineCreationGuard saving={this.state.creating} />
        <form className="panel" onSubmit={this.handleSubmit}>
          <div className="panel-header">
            <h2 className="panel-title">Build your routine</h2>
            <p className="panel-subtitle">Use pounds. Your maxes should reflect a recent, clean rep.</p>
          </div>
          <fieldset className="strongman-saving-fieldset" disabled={this.state.creating}>
          {this.props.onCancel && <button className="text-button form-cancel" type="button" onClick={this.props.onCancel}>← Cancel</button>}
          <div className="field-grid three-fields">
            <NumberInput name="maxSquat" label="Squat max" controlFunc={this.handleChange} content={this.state.maxSquat} placeholder="e.g. 315" min={1} max={1001} />
            <NumberInput name="maxPress" label="Press max" controlFunc={this.handleChange} content={this.state.maxPress} placeholder="e.g. 225" min={1} max={1001} />
            <NumberInput name="maxDead" label="Deadlift max" controlFunc={this.handleChange} content={this.state.maxDead} placeholder="e.g. 405" min={1} max={1001} />
          </div>
          <div className="option-group">
            <label className="check-label standalone-check">
              <input type="checkbox" name="mesoMode" checked={this.state.mesoMode} onChange={this.handleCheckbox} />
              <span>Build a mesocycle from multiple cycles</span>
            </label>
          </div>
          {!this.state.mesoMode && (
            <React.Fragment>
              <RadioOrCheckGroup title="Training volume" setName="mainLiftChoice" controlFunc={this.handleChange} type="radio" options={this.state.mainLiftChoices} selectedValue={this.state.mainLiftChoice} />
              <RadioOrCheckGroup title="Routine length" setName="duration" controlFunc={this.handleChange} type="radio" options={this.state.durationChoices} selectedValue={this.state.duration} />
            </React.Fragment>
          )}
          <RadioOrCheckGroup title="Press weak point" setName="pressWeakPoint" controlFunc={this.handleChange} type="radio" options={['Shoulders', 'Triceps']} selectedValue={this.state.pressWeakPoint} />
          <p className="field-help">Sets the press-day accessory: dumbbell overhead press or tricep extensions.</p>
          <RadioOrCheckGroup title="Deadlift weak point" setName="deadliftWeakPoint" controlFunc={this.handleChange} type="radio" options={['Back', 'Glutes', 'Hamstrings']} selectedValue={this.state.deadliftWeakPoint} />
          <p className="field-help">Sets the deadlift-day accessory: bent over rows, hip thrusters, or Romanian deadlifts.</p>
          {this.state.mesoMode && (
            <fieldset className="mesocycle-group">
              <legend className="option-title">Microcycles</legend>
              <p className="field-help">Choose the length and volume of each block. The percentages restart with every block.</p>
              <div className="cycle-list">
                {this.state.microCycles.map((cycle, cycleIndex) => (
                  <div className="cycle-row" key={cycleIndex}>
                    <span className="cycle-label">Cycle {cycleIndex + 1}</span>
                    <select className="select-input" name="duration" data-cycle-index={cycleIndex} value={cycle.duration} onChange={this.handleCycleChange}>
                      {this.state.durationChoices.map(choice => <option key={choice}>{choice}</option>)}
                    </select>
                    <select className="select-input" name="volume" data-cycle-index={cycleIndex} value={cycle.volume} onChange={this.handleCycleChange}>
                      {this.state.mainLiftChoices.map(choice => <option key={choice}>{choice}</option>)}
                    </select>
                    <button className="remove-cycle" type="button" onClick={() => this.removeCycle(cycleIndex)} disabled={this.state.microCycles.length === 1} aria-label={`Remove cycle ${cycleIndex + 1}`}>Remove</button>
                  </div>
                ))}
              </div>
              <button className="add-cycle" type="button" onClick={this.addCycle}>+ Add microcycle</button>
              <DeloadControls interval={this.state.deloadInterval} cycleCount={this.state.microCycles.length}
                onChange={deloadInterval => this.setState({ deloadInterval })} />
              <LiftProgressionControls inputs={this.state} onChange={changes => this.setState(changes)} />
            </fieldset>
          )}
          {(this.state.mainLiftChoice === 'Low' || (this.state.mesoMode && this.state.microCycles.some(cycle => cycle.volume === 'Low'))) && (
            <div className="option-group nested-option">
              <label className="check-label standalone-check">
                <input type="checkbox" name="includeBackoffSets" checked={this.state.includeBackoffSets} onChange={this.handleCheckbox} />
                <span>Include three descending back-off sets</span>
              </label>
              <p className="field-help backoff-help">Three descending sets of 8, 12, and 15 reps, with weight capped as the main work gets heavier.</p>
            </div>
          )}
          <div className="option-group">
            <label className="check-label standalone-check">
              <input type="checkbox" name="includeStrongmanDay" checked={this.state.includeStrongmanDay} onChange={this.handleCheckbox} />
              <span>Include a dedicated Strongman day</span>
            </label>
          </div>
          {this.props.sharedCompetition && <p className="field-help">Training toward {this.props.sharedCompetition.name || 'your upcoming competition'}. This competition carries across plans. Edit its events from Plans.</p>}
          {this.state.includeStrongmanDay && !this.props.sharedCompetition && <StrongmanCompetitionEditor
            value={this.state.strongmanCompetition}
            knownMovements={this.props.knownMovements}
            onChange={strongmanCompetition => this.setState({ strongmanCompetition, competitionError: '' })}
          />}
          {this.state.competitionError && <p className="form-error" role="alert">{this.state.competitionError}</p>}
          <BicepsControls inputs={this.state} onChange={this.handleCheckbox} />
          <fieldset className="event-group">
            <legend className="option-title">Strongman events <span className="optional-label">Optional</span></legend>
            <p className="field-help">Add your own event to any main-lift day.</p>
            {eventLifts.map(eventLift => this.renderEventFields(eventLift))}
          </fieldset>
          <fieldset className="event-group">
            <legend className="option-title">Tabata sprints <span className="optional-label">Optional</span></legend>
            <p className="field-help">Each selected day ends with 8 rounds of 20 seconds sprint / 10 seconds rest, after accessories and Strongman work.</p>
            {eventLifts.map(({ key, label }) => (
              <div className="event-option" key={key}>
                <label className="check-label">
                  <input
                    type="checkbox"
                    name={`${key}TabataEnabled`}
                    checked={this.state[`${key}TabataEnabled`]}
                    onChange={this.handleCheckbox}
                  />
                  <span>Add Tabata sprints to {label} day</span>
                </label>
              </div>
            ))}
          </fieldset>
          {this.state.createError && <p className="form-error" role="alert">{this.state.createError}</p>}
          <button type="submit" className="primary-button">{this.state.creating ? 'Creating plan…' : <>Generate plan <span aria-hidden="true">→</span></>}</button>
          </fieldset>
        </form>
      </div>
    );
  }
}
