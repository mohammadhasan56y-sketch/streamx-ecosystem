'use client';

// Preview toggle: .tgl[aria-pressed] > .tr (track+knob via CSS) + .st label.
export function Toggle({ on, onChange, disabled, label, id }) {
  return (
    <button type="button" id={id} className="tgl" disabled={disabled}
      role="switch" aria-checked={!!on}
      aria-label={label || undefined} onClick={() => onChange && onChange(!on)}>
      <span className="tr" /><span className="st">{on ? 'On' : 'Off'}</span>
    </button>
  );
}
