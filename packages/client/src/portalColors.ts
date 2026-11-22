// Portal colours (wiz-war-8ew.27). Each portal pair on a board has a colour name (engine `Portal.color`); a
// layout can use as many pairs as it needs. Names map to a palette kept clear of the five sector glow
// colours; any CSS hex colour also works, and unknown names fall back to violet.
export const PORTAL_COLORS: Record<string, string> = {
  purple: '#c77dff',
  orange: '#ffa94d',
  teal: '#3ee6c8',
  pink: '#ff6fae',
  white: '#e8f0ff',
};

export function portalColor(name: string): string {
  if (/^#[0-9a-f]{3,8}$/i.test(name)) return name;
  return PORTAL_COLORS[name] ?? PORTAL_COLORS.purple;
}
