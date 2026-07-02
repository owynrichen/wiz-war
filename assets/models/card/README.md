# Card Model

This directory stores the reusable 3D card mesh and its render catalog.

- `card.obj` is the shared card mesh used by the editor preview and the game renderer, with `card.mtl` providing the material bindings.
- `card.scene.json` maps asset types to mesh and texture slots.

The card mesh should remain a thin, single-purpose plane with separate front and back materials so the scene layer can swap textures without duplicating geometry.
