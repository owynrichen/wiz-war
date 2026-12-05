// Shared painted components (specs/007-ui-redesign FR-004): roles, labels, states and keyboard logic.
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Button, Dialog, FloatingPanel, FloatingPanelGroup, IconButton, nextTabIndex, ornamentFlags, Panel, portraitLabel, PortraitStrip, Tabs, Title, Toast, ToastRegion, Tooltip } from '../src/ui';
import { joinSide, loadPanelOpen, savePanelOpen } from '../src/ui/FloatingPanel';
import { scrollEdges } from '../src/ui/Tabs';
import { prefersReducedMotion, setReduceMotion } from '../src/ui/motion';

const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el);

function fakeStorage() {
  const m = new Map<string, string>();
  const s = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
  Object.assign(globalThis, { localStorage: s });
  return m;
}

describe('Panel', () => {
  it('draws the frame with ornaments hidden from screen readers', () => {
    const out = html(h(Panel, { as: 'section', clasp: true, 'aria-label': 'x' }, 'Body'));
    expect(out).toMatch(/^<section class="ui-panel"/);
    expect(out.match(/ui-orn-corner/g)).toHaveLength(4);
    expect(out).toContain('ui-orn-clasp');
    expect(out.match(/aria-hidden="true"/g)).toHaveLength(5);
    expect(html(h(Panel, { corners: false }, 'x'))).not.toContain('ui-orn');
    expect(html(h(Panel, { glass: true, corners: false }, 'x'))).toBe('<div class="ui-panel ui-panel-glass">x</div>');
  });

  it('drops ornaments on small panels (KIT.md)', () => {
    expect(ornamentFlags(140, 90)).toEqual({ small: true, narrow: true });
    expect(ornamentFlags(200, 170)).toEqual({ small: false, narrow: true });
    expect(ornamentFlags(420, 240)).toEqual({ small: false, narrow: false });
  });
});

describe('Button and IconButton', () => {
  it('has every state', () => {
    expect(html(h(Button, null, 'Play'))).toBe(
      '<button type="button" class="ui-btn" data-size="md"><span class="ui-btn-glow" aria-hidden="true" hidden=""></span><span class="ui-btn-label">Play</span></button>',
    );
    expect(html(h(Button, { disabled: true }, 'x'))).toContain('disabled=""');
    const busy = html(h(Button, { busy: true }, 'x'));
    expect(busy).toContain('aria-busy="true"');
    expect(busy).toContain('aria-disabled="true"');
    expect(html(h(Button, { pressed: true }, 'x'))).toContain('aria-pressed="true"');
    expect(html(h(Button, { size: 'lg', preview: 'hover' }, 'x'))).toContain('data-size="lg" data-preview="hover"');
  });

  it('icon buttons are named by their label, the icon is decorative', () => {
    const out = html(h(IconButton, { label: 'Settings', icon: '⚙' }));
    expect(out).toContain('aria-label="Settings"');
    expect(out).toContain('<span aria-hidden="true">⚙</span>');
  });
});

describe('Tabs', () => {
  const items = [{ id: 'a' }, { id: 'b', disabled: true }, { id: 'c' }];
  it('arrow keys follow the reading direction and skip disabled tabs', () => {
    expect(nextTabIndex(items, 0, 'ArrowRight')).toBe(2);
    expect(nextTabIndex(items, 2, 'ArrowRight')).toBe(0);
    expect(nextTabIndex(items, 0, 'ArrowLeft')).toBe(2);
    expect(nextTabIndex(items, 0, 'ArrowRight', true)).toBe(2);
    expect(nextTabIndex(items, 0, 'ArrowLeft', true)).toBe(2);
    expect(nextTabIndex(items, 2, 'ArrowLeft', true)).toBe(0);
    expect(nextTabIndex(items, 2, 'Home')).toBe(0);
    expect(nextTabIndex(items, 0, 'End')).toBe(2);
    expect(nextTabIndex(items, 0, 'x')).toBe(-1);
  });

  it('a row too long to fit scrolls, in either direction (never wraps)', () => {
    expect(scrollEdges(0, 300, 300)).toEqual({ start: false, end: false });
    expect(scrollEdges(0, 500, 300)).toEqual({ start: false, end: true });
    expect(scrollEdges(200, 500, 300)).toEqual({ start: true, end: false });
    // RTL: scrollLeft runs from 0 to negative
    expect(scrollEdges(-100, 500, 300)).toEqual({ start: true, end: true });
    expect(scrollEdges(-200, 500, 300)).toEqual({ start: true, end: false });
  });

  it('marks up a tab list with one tab stop', () => {
    const out = html(
      h(Tabs, {
        label: 'Hand',
        selected: 'b',
        onSelect: () => {},
        items: [
          { id: 'a', label: 'A', content: 'one' },
          { id: 'b', label: 'B', content: 'two' },
        ],
      }),
    );
    expect(out).toContain('role="tablist" aria-label="Hand"');
    expect(out.match(/role="tab"/g)).toHaveLength(2);
    expect(out.match(/tabindex="0"/g)).toHaveLength(2); // the selected tab and the panel
    expect(out).toMatch(/aria-selected="true"[^>]*aria-controls="([^"]+)"[\s\S]*role="tabpanel" id="\1"/);
    expect(out).toContain('two');
    // the selected tab's panel is a framed Panel the tab joins
    expect(out).toMatch(/<div class="ui-panel ui-tabpanel" role="tabpanel"/);
    expect(out).not.toContain('one');
  });
});

describe('FloatingPanel', () => {
  it('is a disclosure: an edge tab that controls a labelled region', () => {
    fakeStorage();
    const out = html(h(FloatingPanel, { id: 'log', title: 'Chronicle', edge: 'end' }, 'Body'));
    expect(out).toContain('data-edge="end"');
    expect(out).not.toContain('data-open');
    expect(out).toMatch(/class="ui-edgetab" aria-expanded="false" aria-controls="([^"]+)"[\s\S]*id="\1" class="ui-floating-body" role="region" aria-label="Chronicle"/);
    expect(html(h(FloatingPanel, { id: 'p', title: 'P', defaultOpen: true }, 'x'))).toContain('aria-expanded="true"');
    // closed: the body is inert (no focus, no hits), and the wrapper never takes pointer events (ui.css)
    expect(out).toMatch(/class="ui-floating-body"[^>]*inert=""/);
    expect(html(h(FloatingPanel, { id: 'q', title: 'Q', defaultOpen: true }, 'x'))).not.toContain('inert');
    const css = readFileSync(join(__dirname, '../src/ui/ui.css'), 'utf8');
    expect(css).toMatch(/\.ui-floating \{[^}]*pointer-events: none;/);
    expect(css).toMatch(/\.ui-edgetab,\s*\.ui-floating\[data-open\] \.ui-floating-body \{\s*pointer-events: auto;/);
    // floats over the board on the glass frame
    expect(out).toContain('class="ui-panel ui-panel-glass"');
  });

  it('joins the panel on the side facing its tab, in either direction', () => {
    expect(joinSide('start', false)).toBe('left');
    expect(joinSide('end', false)).toBe('right');
    expect(joinSide('start', true)).toBe('right');
    expect(joinSide('end', true)).toBe('left');
  });

  it('remembers its state', () => {
    const store = fakeStorage();
    expect(loadPanelOpen('cam', false)).toBe(false);
    savePanelOpen('cam', true);
    expect(store.get('wizwar.ui.panel.cam')).toBe('1');
    expect(loadPanelOpen('cam', false)).toBe(true);
    expect(html(h(FloatingPanel, { id: 'cam', title: 'Camera' }, 'x'))).toContain('aria-expanded="true"');
  });

  it('opens at most one panel in a group', () => {
    const store = fakeStorage();
    store.set('wizwar.ui.panel.game', 'b');
    const out = html(h(FloatingPanelGroup, { storageKey: 'game' }, h(FloatingPanel, { id: 'a', title: 'A', defaultOpen: true }, 'x'), h(FloatingPanel, { id: 'b', title: 'B' }, 'y')));
    expect(out.match(/aria-expanded="true"/g)).toHaveLength(1);
    expect(out.indexOf('aria-expanded="true"')).toBeGreaterThan(out.indexOf('aria-label="A"'));
  });
});

describe('Dialog, Toast, Tooltip, PortraitStrip, Title', () => {
  it('dialog is labelled by its title', () => {
    expect(html(h(Dialog, { open: false, onClose: () => {}, title: 'Leave?' }))).toMatch(/^<dialog class="ui-dialog" aria-labelledby="[^"]+"><\/dialog>$/);
  });

  it('toasts are announced; errors as alerts', () => {
    const out = html(h(ToastRegion, null, h(Toast, null, 'Hi'), h(Toast, { tone: 'error', onDismiss: () => {} }, 'Oops')));
    expect(out).toContain('role="status" aria-live="polite"');
    expect(out).toContain('role="alert"');
    expect(out.match(/aria-label="Dismiss"/g)).toHaveLength(1);
  });

  it('tooltip describes its trigger', () => {
    const out = html(h(Tooltip, { text: 'More' }, h('button', null, 'i')));
    const id = out.match(/aria-describedby="([^"]+)"/)![1];
    expect(out).toContain(`role="tooltip" id="${id}"`);
  });

  it('portraits name the wizard and their life', () => {
    const w = { id: 'a', name: 'Mordrax', life: 7, active: true };
    expect(portraitLabel(w)).toBe('Mordrax, 7 life, their turn');
    const out = html(h(PortraitStrip, { label: 'Wizards', wizards: [w, { id: 'b', name: 'Ostara', life: 0, out: true }], onSelect: () => {} }));
    expect(out).toContain('<ul class="ui-portraits" aria-label="Wizards"');
    expect(out).toContain('aria-label="Ostara, 0 life, out of the game"');
    expect(out).toContain('aria-current="true"');
    expect(html(h(PortraitStrip, { label: 'W', wizards: [w] }))).toContain('role="img"');
  });

  it('the title shows the painted logo with a localized alt text', () => {
    const out = html(h(Title));
    expect(out).toMatch(/<h1 class="ui-title"><img class="ui-title-img" src="[^"]*title\.webp[^"]*" alt="[^"]+"\/?><\/h1>$/);
  });
});

describe('reduced motion setting', () => {
  it('is saved and wins over the system', () => {
    fakeStorage();
    const events: string[] = [];
    Object.assign(globalThis, { window: { dispatchEvent: (e: Event) => events.push(e.type) } });
    expect(prefersReducedMotion()).toBe(false);
    setReduceMotion(true);
    expect(prefersReducedMotion()).toBe(true);
    expect(events).toEqual(['wizwar-reduce-motion']);
    setReduceMotion(false);
    expect(prefersReducedMotion()).toBe(false);
  });
});
