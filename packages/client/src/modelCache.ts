// Which model files have finished loading this session (no three.js here: the 2D board imports Model3D). A
// model that is already loaded appears at once; one that replaces a visible stand-in crossfades (wiz-war-8ew.34).
export const loadedModels = new Set<string>();
