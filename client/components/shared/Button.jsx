import React from 'react';
import { Icon } from '../icons/Icon.js';

// Keep a native button as the root for form behavior, keyboard activation,
// focus restoration and positioning dropdowns. Plain controls own their layout.
export const Button = React.forwardRef(function Button({
  variant = 'secondary', size = 'md', icon, endIcon, iconOnly = false,
  loading = false, disabled = false, type = 'button', className = '',
  children, title, ...props
}, ref) {
  const compact = size === 'sm';
  const square = iconOnly || (children == null && !!(icon || endIcon));
  const classes = [
    'ev-button',
    variant === 'plain' ? '' : variant === 'chip' ? 'ev-chip' : 'ev-btn',
    !['plain', 'secondary', 'chip'].includes(variant) && variant,
    compact && 'sm',
    variant === 'chip' && props['aria-pressed'] === true && 'active',
    square && 'ev-icon-only',
    className,
  ].filter(Boolean).join(' ');
  const iconSize = compact || variant === 'chip' ? 15 : 16;

  return (
    <button {...props} ref={ref} type={type} className={classes}
      title={title ?? (square ? props['aria-label'] : undefined)}
      disabled={loading || disabled} aria-busy={loading || props['aria-busy']}>
      {loading ? <Icon name="loader-circle" size={iconSize} className="ev-button-spinner"/>
        : icon && <Icon name={icon} size={iconSize}/>}
      {children}
      {endIcon && !loading && <Icon name={endIcon} size={iconSize}/>}
    </button>
  );
});
