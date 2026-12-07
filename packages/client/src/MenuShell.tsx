// The menu screens' shell (spec 007 "Menu"; wiz-war-n7h): the chosen section in a glass sheet at the top, over the
// painted scene, and a bar at the bottom with the title in front of a row of gem buttons that scrolls when it doesn't fit.
import type { ReactNode } from 'react';
import { Panel, ScrollRow, Title } from './ui';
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
        <nav className="menu-nav" aria-label={label}>
          <ScrollRow id="menu" label={label} className="menu-scroll" trackClassName="menu-buttons">
            {buttons}
          </ScrollRow>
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
