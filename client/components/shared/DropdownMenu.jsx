import { Button } from './Button.jsx';
import React from 'react';
import { DropdownSurface } from './DropdownSurface.jsx';

// Action lists use menu semantics. Filter panels keep their native controls
// and tab order, sharing placement, dismissal and trigger focus with menus.
export function DropdownMenu({
  label, trigger, className, buttonClassName, buttonVariant, iconOnly, panelClassName, children,
  disabled, actions = false, onOpenChange, align = 'end',
}) {
  const anchor = React.useRef(null);
  const panelId = React.useId();
  const [focus, setFocus] = React.useState(null);
  const open = !!focus && !disabled;
  const change = next => {
    setFocus(next);
    onOpenChange?.(!!next);
  };
  const close = () => {
    change(null);
    anchor.current?.focus({ preventScroll: true });
  };
  function navigate(event) {
    const key = event.key;
    if (key === 'Escape' && open) {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    if (event.target === anchor.current && !open) {
      if (key === 'ArrowDown' || key === 'ArrowUp') {
        event.preventDefault();
        change(key === 'ArrowDown' ? 'first' : 'last');
      }
      return;
    }
    if (!open) return;
    event.stopPropagation();
    if (!actions || !['ArrowUp','ArrowDown','Home','End'].includes(key)) return;
    event.preventDefault();
    const items = Array.from(event.currentTarget.querySelectorAll('[role=menuitem]:enabled'));
    if (!items.length) return;
    const index = items.indexOf(event.target);
    const next = key === 'Home' ? 0 : key === 'End' ? items.length - 1
      : (index + (key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
    items[next].focus();
  }

  React.useEffect(() => {
    if (disabled) setFocus(null);
  }, [disabled]);

  return (
    <div className={className} onKeyDown={navigate}>
      <Button ref={anchor} variant={buttonVariant} size="sm" iconOnly={iconOnly} className={buttonClassName}
        disabled={disabled} aria-label={label} title={label}
        aria-haspopup={actions ? 'menu' : undefined} aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => change(open ? null : 'first')}>
        {trigger}
      </Button>
      {open && <DropdownSurface trigger={anchor} id={panelId} align={align}
        className={panelClassName} role={actions ? 'menu' : 'group'}
        aria-label={label} onDismiss={() => change(null)} focus={focus}>
        {children(close)}
      </DropdownSurface>}
    </div>
  );
}
