# Spec: Main menu tour (bead `wiz-war-hmf`)

On a first visit the player's chosen tutor (the Star sage or the Moon aunt, Settings > Gameplay "Tutorial guide")
appears on the main menu and gives a short, skippable tour: Play (quick match, AI), Join a game (the lobby, invite
links), Tutorials, Library, Rules, Settings (the 3D/2D board and Accessibility), Report a problem (Settings >
Privacy), About & Credits.

## Requirements

- Shown once per device (`localStorage wizwar.menuTour=seen`, set when it opens); "Skip tour" and Esc end it;
  Settings > Gameplay "Replay menu tour" shows it again. Not shown over a deep link (`?join`, `?replay`), nor to browser
  automation unless the URL has `?menuTour` (keeps the other e2e suites unchanged).
- Waits until the menu has settled: connected, document loaded, fonts ready, no dialog open and nothing busy. It
  lives on the main menu only, so it never stacks with the "Try the 2D board?" dialog (shown on entering play).
- Highlights find menu controls by `data-tour` names only (never layout or classes), so the portrait menu rework
  (wiz-war-n7h: tabs or an icon row) keeps the tour working as long as each control keeps its name.
- Reuses the tutorial pieces: `GuideWizard` (3D tutor, clips, lip sync), the `.guide` bubble and `Highlights`
  (moved to `GuideHighlights.tsx`), `useGuideVoice`. Low-tier devices (`viewHint.ts` check, `?deviceTier=low`) get a
  still portrait (`assets/ui/tutor-<guide>.webp`) instead of three.js.
- Lazy: only `menuTourState.ts` and a lazy import are on the first screen (`MenuTour.tsx`, `menuTour.css`).
- Localized (`tutorial.menuTour.*` in `en.tutorial.json`), RTL, a11y (non-modal dialog, focus on Next, live region),
  reduced motion (still pose, no ring pulse), phone/tablet/desktop layouts.
- Voice: lines generated with the guides' voices (Star sage yearsley@0.8, Moon aunt golding@0.5) by
  `tools/voice-gen.mjs run|stage --set menu-tour [--guide moon]`; listed in `data/audio/voice-pending.json` and the art
  manifest as in review, copies in `review/audio/menu-tour/` on the share. Silent (captions) until Owyn approves and
  `voice-gen import --set menu-tour [--guide moon]` adds them to `voice-lines.json`.
