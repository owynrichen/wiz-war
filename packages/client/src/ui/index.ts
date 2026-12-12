// Shared painted components (specs/007-ui-redesign FR-004), built on the tokens in tokens.css.
import './ui.css';
import { applyReduceMotion } from './motion';
import { applyDisplay } from './display';

applyReduceMotion();
applyDisplay();
// the animations: enhancement only, so they load after the first screen's styles
void import('./motion.css');
// the painted form controls (wiz-war-ntvt): native controls restyled, after the first screen too
void import('./controls.css');

export { Button, IconButton, type ButtonProps, type IconButtonProps } from './Button';
export { Dialog, type DialogProps } from './Dialog';
export { FloatingPanel, FloatingPanelGroup, loadPanelOpen, savePanelOpen, type FloatingPanelProps } from './FloatingPanel';
export { Loading, type LoadingProps } from './Loading';
export { Panel, ornamentFlags, type PanelProps } from './Panel';
export { PortraitStrip, portraitLabel, type PortraitWizard, type PortraitStripProps } from './PortraitStrip';
export { Tabs, nextTabIndex, type TabItem, type TabsProps } from './Tabs';
export { Screen } from './Screen';
export { ScrollRow } from './ScrollRow';
export { Title } from './Title';
export { Toast, ToastRegion, type ToastProps } from './Toast';
export { TurnBanner } from './TurnBanner';
export { Tooltip, type TooltipProps } from './Tooltip';
export { animate, applyReduceMotion, dur, motionScale, prefersReducedMotion, pulse, screenTransition, setReduceMotion, shake, useReducedMotion } from './motion';
