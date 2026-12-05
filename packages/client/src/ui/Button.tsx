import { forwardRef, type ButtonHTMLAttributes, type PointerEvent, type ReactNode } from 'react';
import { sfx } from '../audio/sfx';

/** The click sound on press, and a soft tick when a mouse moves onto it. */
const clickSound = () => void sfx('ui-click');
const hoverSound = (e: PointerEvent) => e.pointerType === 'mouse' && void sfx('ui-hover');

export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  size?: ButtonSize;
  /** working: announced as busy and ignores presses */
  busy?: boolean;
  /** a toggle's state (aria-pressed) */
  pressed?: boolean;
  /** style preview for the gallery only: show a state without the pointer */
  preview?: 'hover' | 'pressed';
  children?: ReactNode;
}

/** The painted gem button (3-slice, KIT.md), with sprigs at both ends. */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button({ size = 'md', busy, pressed, preview, className, children, type = 'button', onClick, onPointerEnter, ...rest }, ref) {
  return (
    <button
      ref={ref}
      type={type}
      className={['ui-btn', className].filter(Boolean).join(' ')}
      data-size={size}
      data-preview={preview}
      aria-busy={busy || undefined}
      aria-pressed={pressed}
      aria-disabled={busy || undefined}
      onClick={
        busy
          ? (e) => e.preventDefault()
          : (e) => {
              clickSound();
              onClick?.(e);
            }
      }
      onPointerEnter={(e) => {
        if (!busy && !rest.disabled) hoverSound(e);
        onPointerEnter?.(e);
      }}
      {...rest}
    >
      <span className="ui-btn-glow" aria-hidden="true" hidden />
      <span className="ui-btn-label">{children}</span>
    </button>
  );
});

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'> {
  /** the accessible name (also the tooltip): required, the icon alone has none */
  label: string;
  icon: ReactNode;
  size?: 'md' | 'lg';
  pressed?: boolean;
}

/** A round gem in a gold ring, for icon-only actions. */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton({ label, icon, size = 'md', pressed, className, type = 'button', onClick, ...rest }, ref) {
  return (
    <button
      ref={ref}
      type={type}
      className={['ui-iconbtn', className].filter(Boolean).join(' ')}
      data-size={size}
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      onClick={(e) => {
        clickSound();
        onClick?.(e);
      }}
      {...rest}
    >
      <span aria-hidden="true">{icon}</span>
    </button>
  );
});
