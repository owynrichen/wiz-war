import { cloneElement, useId, useState, type ReactElement } from 'react';

export interface TooltipProps {
  text: string;
  /** one focusable element (a button or link) */
  children: ReactElement<Record<string, unknown>>;
}

/** A tooltip shown on hover and keyboard focus, hidden by Esc; linked to its trigger with aria-describedby. */
export function Tooltip({ text, children }: TooltipProps) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const show = () => setOpen(true);
  const hide = () => setOpen(false);
  return (
    <span className="ui-tip-wrap" onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide} onKeyDown={(e) => e.key === 'Escape' && hide()}>
      {cloneElement(children, { 'aria-describedby': id })}
      <span role="tooltip" id={id} className="ui-tip" data-open={open ? '' : undefined}>
        {text}
      </span>
    </span>
  );
}
