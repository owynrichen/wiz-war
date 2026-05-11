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

export const sharedCardBinding: MeshBinding = {
  id: 'shared-card',
  modelPath: '/assets/models/card/card.obj',
  textures: {
    front: 'imagePath',
    back: '/assets/boards/blue back.png',
  },
  scale: [1, 1, 1],
  rotation: [0, 0, 0],
};
