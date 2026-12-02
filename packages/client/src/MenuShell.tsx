// The menu screens' shell (spec 007 "Menu", phase 3): a tall emerald panel to one side with the title, a greeting and
// gem buttons, and the painted scene filling the rest, where the chosen section opens in a glass sheet.
import type { ReactNode } from 'react';
import { Panel, Title } from './ui';
import './menuScreen.css';

export function MenuShell({
  label,
  greeting,
  buttons,
  footer,
  sheetLabel,
  children,
}: {
  /** names the menu panel */
  label: string;
  greeting?: ReactNode;
  /** the gem buttons */
  buttons: ReactNode;
  /** small print at the panel's foot (board view, version) */
  footer?: ReactNode;
  /** names the sheet (the open section) */
  sheetLabel: string;
  children: ReactNode;
}) {
  return (
    <main className="lobby menu-screen">
      <Panel as="section" clasp className="menu-panel" aria-label={label}>
        <Title />
        {greeting && <p className="menu-greeting">{greeting}</p>}
        <nav className="menu-buttons" aria-label={label}>
          {buttons}
        </nav>
        {footer && <div className="menu-footer">{footer}</div>}
      </Panel>
      <section className="menu-stage" aria-label={sheetLabel}>
        <Panel glass corners={false} className="menu-sheet">
          {children}
        </Panel>
      </section>
    </main>
  );
}
