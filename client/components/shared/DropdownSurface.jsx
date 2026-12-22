import React from 'react';

const GAP = 5;
const EDGE = 8;

// Keep menus within Harness, including when the history drawer is modal.
// Use the top layer so scroll containers and chart cards cannot clip a menu.
function anchorMenu(trigger, menu, align, close) {
  const host = trigger.closest('dialog, .home-page-host') || document.documentElement;
  const viewport = window.visualViewport;
  const place = () => {
    const box = trigger.getBoundingClientRect();
    const area = host.getBoundingClientRect();
    const x = viewport?.offsetLeft || 0;
    const y = viewport?.offsetTop || 0;
    const left = Math.max(area.left, x) + EDGE;
    const right = Math.min(area.right, x + (viewport?.width ?? innerWidth)) - EDGE;
    const top = Math.max(area.top, y) + EDGE;
    const bottom = Math.min(area.bottom, y + (viewport?.height ?? innerHeight)) - EDGE;
    if (box.bottom < top || box.top > bottom || box.right < left || box.left > right) {
      close();
      return;
    }

    const room = Math.max(1, right - left);
    menu.style.maxWidth = room + 'px';
    menu.style.minWidth = Math.min(box.width, room) + 'px';
    const above = box.top - GAP - top;
    const below = bottom - box.bottom - GAP;
    const height = Math.min(menu.scrollHeight + 2, 360);
    const up = height > below && above > below;
    menu.style.maxHeight = Math.max(1, Math.min(360, up ? above : below)) + 'px';
    const width = menu.offsetWidth;
    // Prefer an exact edge match, even when a wide menu has to switch sides.
    const start = box.left;
    const end = box.right - width;
    const preferred = align === 'end' ? end : start;
    const alternate = align === 'end' ? start : end;
    const xPos = preferred >= left && preferred + width <= right ? preferred : alternate;
    menu.style.left = Math.round(Math.min(right - width, Math.max(left, xPos))) + 'px';
    menu.style.top = Math.round(up ? box.top - GAP - menu.offsetHeight : box.bottom + GAP) + 'px';
    menu.dataset.side = up ? 'above' : 'below';
  };

  const dismiss = event => {
    if (!trigger.contains(event.target) && !menu.contains(event.target)) close();
  };
  const onScroll = event => {
    if (!menu.contains(event.target)) place();
  };
  const observer = new ResizeObserver(place);
  observer.observe(trigger);
  observer.observe(menu);
  observer.observe(host);
  document.addEventListener('pointerdown', dismiss, true);
  document.addEventListener('focusin', dismiss, true);
  document.addEventListener('scroll', onScroll, true);
  window.addEventListener('resize', place);
  viewport?.addEventListener('resize', place);
  viewport?.addEventListener('scroll', place);
  place();
  return () => {
    observer.disconnect();
    document.removeEventListener('pointerdown', dismiss, true);
    document.removeEventListener('focusin', dismiss, true);
    document.removeEventListener('scroll', onScroll, true);
    window.removeEventListener('resize', place);
    viewport?.removeEventListener('resize', place);
    viewport?.removeEventListener('scroll', place);
  };
}

export function DropdownSurface({ trigger, align, onDismiss, focus, children, className, ...props }) {
  const surface = React.useRef(null);
  const dismiss = React.useRef(onDismiss);
  React.useLayoutEffect(() => { dismiss.current = onDismiss; });

  React.useLayoutEffect(() => {
    const menu = surface.current;
    const anchor = trigger.current;
    menu.showPopover?.();
    const cleanup = anchorMenu(anchor, menu, align, () => dismiss.current());
    if (focus) {
      const options = menu.querySelectorAll('button:enabled, input:enabled');
      const initial = focus === 'last' ? options[options.length - 1]
        : menu.querySelector('input[type=search]') || options[0];
      initial?.focus({ preventScroll: true });
    }
    return () => {
      cleanup();
      if (menu.isConnected) menu.hidePopover?.();
    };
  }, [trigger, align, focus]);

  return (
    <div ref={surface} popover="manual" className={'ev-dropdown-surface ' + className} {...props}>
      {children}
    </div>
  );
}
