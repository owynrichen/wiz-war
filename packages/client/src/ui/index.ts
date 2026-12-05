// Shared painted components (specs/007-ui-redesign FR-004), built on the tokens in tokens.css.
import './ui.css';
import { applyReduceMotion } from './motion';
import { applyDisplay } from './display';

applyReduceMotion();
applyDisplay();

export { Button, IconButton, type ButtonProps, type IconButtonProps } from './Button';
export { Dialog, type DialogProps } from './Dialog';
export { FloatingPanel, FloatingPanelGroup, loadPanelOpen, savePanelOpen, type FloatingPanelProps } from './FloatingPanel';
export { Panel, ornamentFlags, type PanelProps } from './Panel';
export { PortraitStrip, portraitLabel, type PortraitWizard, type PortraitStripProps } from './PortraitStrip';
export { Tabs, nextTabIndex, type TabItem, type TabsProps } from './Tabs';
export { Title } from './Title';
export { Toast, ToastRegion, type ToastProps } from './Toast';
export { Tooltip, type TooltipProps } from './Tooltip';
export { applyReduceMotion, prefersReducedMotion, setReduceMotion, useReducedMotion } from './motion';
