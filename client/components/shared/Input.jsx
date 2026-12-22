import { Button } from './Button.jsx';
import React from 'react';
import { useI18n } from '../../lib/i18n.js';
import { Icon } from '../icons/Icon.js';

// Keep explicit and wrapping labels as accessible names, without forwarding their clicks.
export function preventLabelActivation(event) {
  const control = event.target.closest('label')?.control;
  if (!control || ['file', 'checkbox', 'radio'].includes(control.type) || control.contains(event.target)) return;
  if (!event.target.closest('a, button')) event.preventDefault();
}

// Keep a native element at the root for the existing search, credential and URL layouts.
export const Input = React.forwardRef(function Input({ className = '', ...props }, ref) {
  return <input {...props} ref={ref} className={`ev-input ${className}`.trim()} />;
});

// Both typing and the step buttons deliver the same string, including an empty draft.
export function NumberInput({
  label, id, value, onValueChange, min, max, step = 1, disabled, readOnly, ...props
}) {
  const { isEn } = useI18n();
  const generatedId = React.useId();
  const fieldId = id ?? generatedId;
  const input = React.useRef(null);
  const current = value === '' || value == null ? NaN : Number(value);
  const name = label || props['aria-label'] || '';

  function adjust(up) {
    const field = input.current;
    if (up) field.stepUp();
    else field.stepDown();
    onValueChange(field.value);
  }

  return (
    <div className="ev-number-field">
      {label && <label className="ev-label" htmlFor={fieldId}>{label}</label>}
      <span className="ev-number">
        <Input {...props} ref={input} id={fieldId} type="number" min={min} max={max} step={step}
          value={value} disabled={disabled} readOnly={readOnly} onChange={e => onValueChange(e.target.value)} />
        {!readOnly && step !== 'any' && <>
          <Button variant="plain" aria-label={isEn ? `Decrease ${name}` : `减小${name}`}
            aria-controls={fieldId} disabled={disabled || current <= min} onClick={() => adjust(false)}>
            <Icon name="minus" size={15} />
          </Button>
          <Button variant="plain" aria-label={isEn ? `Increase ${name}` : `增大${name}`}
            aria-controls={fieldId} disabled={disabled || current >= max} onClick={() => adjust(true)}>
            <Icon name="plus" size={15} />
          </Button>
        </>}
      </span>
    </div>
  );
}

export const TextArea = React.forwardRef(function TextArea({
  label, labelSuffix, id, value, disabled, readOnly, code = false, ...props
}, ref) {
  const { isEn, locale } = useI18n();
  const generatedId = React.useId();
  const fieldId = id ?? generatedId;
  const [expanded, setExpanded] = React.useState(false);
  // Count Unicode code points without allocating an array for large benchmark uploads.
  const count = React.useMemo(() => {
    let length = 0;
    for (const _ of value ?? '') length += 1;
    return length;
  }, [value]);
  const amount = count.toLocaleString(locale);
  const action = isEn ? (expanded ? 'Collapse' : 'Expand') : (expanded ? '收起' : '展开');
  return (
    <div className="ev-text-field">
      {label && <label className="ev-label" htmlFor={fieldId}>{label}{labelSuffix}</label>}
      <div className="ev-editor" data-expanded={expanded}>
        <textarea {...props} ref={ref} id={fieldId} value={value} disabled={disabled} readOnly={readOnly}
          className={code ? 'ev-textarea ev-textarea-code' : 'ev-textarea'} />
        {!readOnly && (
          <div className="ev-editor-tools">
            <span>{isEn ? `${amount} ${count === 1 ? 'character' : 'characters'}` : `${amount} 个字符`}</span>
            <Button variant="plain" aria-expanded={expanded} aria-controls={fieldId}
              aria-label={label || props['aria-label'] ? `${action} ${label || props['aria-label']}` : action} disabled={disabled}
              onClick={() => setExpanded(open => !open)}>
              <Icon name={expanded ? 'minimize-2' : 'maximize-2'} size={13} />{action}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
});
