export type TextureMap = {
  front: string;
  back: string;
};

export type MeshBinding = {
  id: string;
  modelPath: string;
  textures: TextureMap;
  scale: [number, number, number];
  rotation: [number, number, number];
};

import sharedCardScene from '../../../assets/models/card/card.scene.json';

function toRuntimePath(path: string) {
  return path.startsWith('/') ? path : `/${path}`;
}

export const sharedCardBinding: MeshBinding = {
  id: sharedCardScene.id,
  modelPath: toRuntimePath(sharedCardScene.modelPath),
  textures: {
    front: sharedCardScene.textures.front,
    back: toRuntimePath(sharedCardScene.textures.back),
  },
  scale: sharedCardScene.scale,
  rotation: sharedCardScene.rotation,
};
