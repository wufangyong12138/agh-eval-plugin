import { Button } from './Button.jsx';
import React from 'react';
import { Icon } from '../icons/Icon.js';
import { DropdownSurface } from './DropdownSurface.jsx';

// Controlled single selection. Each option has a unique string value, a
// short label, and optional detail and disabled fields. Empty strings are valid.
export function Dropdown({
  id, label, labelSuffix, align = 'start', fieldClassName = '', className = '', options, value,
  onValueChange, disabled = false, placeholder = '—', 'aria-label': ariaLabel,
}) {
  const key = React.useId();
  const buttonId = id || key;
  const listId = key + '-options';
  const trigger = React.useRef(null);
  const search = React.useRef({ text: '', at: 0 });
  const [highlight, setHighlight] = React.useState(null);
  const selected = options.find(item => item.value === value);
  const available = options.filter(item => !item.disabled);
  const inactive = disabled || !available.length;
  const open = !inactive && highlight !== null;
  const active = available.find(item => item.value === highlight) || available[0];
  const current = selected && !selected.disabled ? selected : available[0];

  const close = () => {
    setHighlight(null);
    search.current.text = '';
  };
  function choose(item) {
    if (!item || item.disabled) return;
    close();
    trigger.current?.focus({ preventScroll: true });
    if (value !== item.value) onValueChange(item.value);
  }

  React.useLayoutEffect(() => {
    if (!open) return;
    const list = document.getElementById(listId);
    const option = list?.querySelector('[data-highlighted=true]');
    if (!option) return;
    // Keep keyboard focus visible when the menu flips or shrinks without
    // scrolling the surrounding Harness pane.
    function reveal() {
      const start = option.offsetTop;
      const end = start + option.offsetHeight;
      if (start < list.scrollTop + 4 || option.offsetHeight >= list.clientHeight - 8) {
        list.scrollTop = start - 4;
      } else if (end > list.scrollTop + list.clientHeight - 4) {
        list.scrollTop = end - list.clientHeight + 4;
      }
    }
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(list);
    return () => observer.disconnect();
  }, [open, active?.value, listId, options.length]);

  React.useEffect(() => {
    if (inactive) setHighlight(null);
  }, [inactive]);

  function onKeyDown(event) {
    const k = event.key;
    if (event.isComposing || event.ctrlKey || event.metaKey) return;
    if (k === 'Tab') {
      close();
      return;
    }
    if (k === 'Escape' && !open) return;
    event.stopPropagation();
    const last = available.length - 1;
    const index = available.indexOf(open ? active : current);
    if (k === 'Escape' || (event.altKey && k === 'ArrowUp')) {
      close();
    } else if (k === 'Enter' || k === ' ') {
      if (!event.repeat) open ? choose(active) : setHighlight(current.value);
    } else if (k === 'Home' || k === 'End') {
      setHighlight(available[k === 'Home' ? 0 : last].value);
    } else if (k === 'ArrowDown' || k === 'ArrowUp') {
      const next = index + (k === 'ArrowDown' ? 1 : -1);
      setHighlight(open ? available[Math.max(0, Math.min(last, next))].value : current.value);
    } else if (k.length === 1 && !event.altKey) {
      const now = Date.now();
      const letter = k.toLocaleLowerCase();
      const prefix = now - search.current.at < 600 ? search.current.text : '';
      const text = prefix === letter ? letter : prefix + letter;
      search.current = { text, at: now };
      const offset = index + (text.length === 1 ? 1 : 0);
      for (let i = 0; i < available.length; i++) {
        const item = available[(offset + i) % available.length];
        if ([item.label, item.value].some(s => s.toLocaleLowerCase().startsWith(text))) {
          setHighlight(item.value);
          break;
        }
      }
    } else return;
    event.preventDefault();
  }

  const title = selected ? [selected.label, selected.detail].filter(Boolean).join(' · ') : placeholder;
  const name = ariaLabel || label;
  const control = <>
    <Button variant="plain" ref={trigger} id={buttonId} className={('ev-select ' + className).trim()}
      role="combobox" aria-label={ariaLabel} aria-haspopup="listbox" aria-expanded={open}
      aria-controls={open ? listId : undefined} data-value={value} title={title}
      aria-activedescendant={open ? listId + '-' + options.indexOf(active) : undefined}
      disabled={inactive} onKeyDown={onKeyDown}
      onClick={() => {
        trigger.current.focus({ preventScroll: true });
        if (open) close();
        else setHighlight(current.value);
      }}>
      <span className="ev-select-text">{selected?.label ?? placeholder}</span>
      <Icon name="chevron-down" size={16}/>
    </Button>
    {open && <DropdownSurface trigger={trigger} id={listId} align={align}
      className="ev-dropdown-list" role="listbox" aria-label={name}
      onMouseDown={event => event.preventDefault()} onDismiss={close}>
      {options.map((item, i) => (
        <div key={item.value} id={listId + '-' + i} className="ev-dropdown-option" role="option"
          data-value={item.value} aria-selected={selected === item} aria-disabled={item.disabled || undefined}
          data-highlighted={item === active} onClick={() => choose(item)}>
          <div><span>{item.label}</span>{item.detail && <small>{item.detail}</small>}</div>
          {selected === item && <Icon name="check" size={16}/>}
        </div>
      ))}
    </DropdownSurface>}
  </>;
  if (!label) return control;
  return (
    <div className={('ev-dropdown-field ' + fieldClassName).trim()}>
      <label className="ev-label" htmlFor={buttonId}>{label}{labelSuffix}</label>
      {control}
    </div>
  );
}
