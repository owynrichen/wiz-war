import { useState, type ReactNode } from 'react';
import { renderingInViewTransition } from './motion';

/**
 * One app screen (menu, lobby, waiting room, game, Library, rules). Re-key it per screen: a new screen plays its
 * entrance (ui.css .ui-screen), unless it arrived inside a view transition, which animates it instead.
 */
export function Screen({ name, children }: { name: string; children: ReactNode }) {
  const [vt] = useState(renderingInViewTransition);
  return (
    <div className="ui-screen" data-screen={name} data-vt={vt ? '' : undefined}>
      {children}
    </div>
  );
}
