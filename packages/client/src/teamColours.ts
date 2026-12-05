// The players' team colours on the board and in the scene, and the colour-blind friendly set (Okabe-Ito, told apart
// with the common colour-vision deficiencies) chosen in Settings → Accessibility "team colours".
const STANDARD: Record<string, string> = {
  red: '#d33b2c',
  blue: '#2f6fd6',
  green: '#2fa043',
  yellow: '#e2b922',
  purple: '#8a43c9',
};
const COLOUR_BLIND: Record<string, string> = {
  red: '#d55e00',
  blue: '#0072b2',
  green: '#009e73',
  yellow: '#f0e442',
  purple: '#cc79a7',
};

export function teamColour(c: string, palette: 'standard' | 'colourBlind' = 'standard'): string {
  return (palette === 'colourBlind' ? COLOUR_BLIND : STANDARD)[c] ?? '#999';
}
