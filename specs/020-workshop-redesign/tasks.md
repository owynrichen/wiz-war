# Tasks: Card Workshop redesign

**Spec**: [spec.md](spec.md) · **Plan**: [plan.md](plan.md) · **Epic**: `wiz-war-yi6h`. Every task after WR-0 is
unblocked: Owyn approved direction A on 2026-12-18.

## Phase 0: design review (`wiz-war-yi6h.1`)

- [x] **WR-0** Owyn reviews the mockups and screenshots on the art share (`review/ui/workshop-redesign/index.html`),
  picks direction A or B and answers the questions in the spec; the spec is updated with his decisions.

## Phase 1: controls and shell

- [x] **WR-1** (`wiz-war-yi6h.2`) `ToggleChip`, `ChipRadio`, `Segmented`, `Switch`, `Section` in
  `workshop/controls/` with their CSS on the emerald kit and option A chips; keyboard, RTL, high contrast, forced
  colours; unit tests; lazy chunk. (M)
- [x] **WR-2** (`wiz-war-yi6h.3`) `WorkshopShell`: desktop columns, tablet sheet, phone mini card strip, dock and
  sheets; card list with the + menu (New, Clone, Import) and Share; ⋯ menu (Duplicate, Share this card, Delete with
  confirm). Replaces the phone tabs. (M)

## Phase 2: editor and preview

- [x] **WR-3** (`wiz-war-yi6h.4`) Sections: Basics, Target and range, What it does (step cards, add-step chips, field
  disclosures), Traits (chips + more, creature-attack switch), Rules text (Write it for me switch); field-level
  validation. Cloned built-in cards and energy cards. (L)
- [x] **WR-4** (`wiz-war-yi6h.5`) Painting: `ArtGrid` grouped by effect with the filter; In play: effect chips,
  `Swatches`, sounds and marker under a disclosure with ▶ icon buttons. (M)
- [ ] **WR-5** (`wiz-war-yi6h.6`) Preview: Card · 2D · 3D segment, Play icon button, status badges (problems link to
  their field), power and expansion notes. (S)

## Phase 3: Try it, sharing, polish

- [ ] **WR-6** (`wiz-war-yi6h.7`) Try it set-up dialog on Switch/Segmented; the sandbox bar as icon buttons and chips;
  Share and Import dialogs restyled to match. (S)
- [ ] **WR-7** (`wiz-war-yi6h.8`) a11y pass (focus order, announcements, axe), localization keys and pseudo soak,
  RTL, reduced motion, bundle split and `check-bundle` entries, e2e updates, `card-creator.md`, built screenshots
  for Owyn. (M)
