// The 3D camera controls live in the game's Camera panel (spec 007), which is folded (inert, outside the
// accessibility tree) unless opened. Helpers for scripts that press Top, Angled and the other views.

const TAB = '.ui-floating[data-panel=camera] .ui-edgetab';

/** Open (true) or fold (false) the Camera panel; returns whether it was open before. */
export async function setCameraPanel(page, open) {
  const tab = page.locator(TAB);
  await tab.waitFor({ state: 'attached', timeout: 30000 });
  const was = (await tab.getAttribute('aria-expanded')) === 'true';
  if (was !== open) await tab.evaluate((e) => e.click());
  return was;
}

/** A camera control by its exact name, found even while the panel is folded (for DOM clicks, which work on inert
 * elements; scripts that drag on the canvas keep the panel folded so it never covers the board). */
export function cameraButton(page, name) {
  return page.getByRole('button', { name, exact: true, includeHidden: true });
}

/** Press a camera control the way a player does: open the panel, press, and fold it again if it was folded. */
export async function pressCamera(page, name) {
  const was = await setCameraPanel(page, true);
  await page.getByRole('button', { name, exact: true }).dispatchEvent('click');
  if (!was) await setCameraPanel(page, false);
}
