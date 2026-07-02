# Rendering Assets

Shared 3D render assets live here so both the editor preview and the future game UI can load the same model catalog.

- `assets/models/card/card.scene.json` describes the shared card mesh and texture slots.
- `assets/models/card/card.obj` should contain the reusable card mesh, with `card.mtl` alongside it.
- Additional board, piece, and prop models should follow the same pattern with a scene catalog JSON plus the binary mesh file.
