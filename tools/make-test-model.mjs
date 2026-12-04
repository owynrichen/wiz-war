// Writes a tiny test model (team-coloured body, hat, 'idle' clip) to check the glTF pipeline end to end.
// Usage: node tools/make-test-model.mjs assets/models/wizard.glb, then set that path as the wizard's
// `model` in data/art/manifest.json and rebuild. Not for release: test fixture only.
globalThis.FileReader = class {
  readAsArrayBuffer(b) {
    b.arrayBuffer().then((r) => {
      this.result = r;
      this.onloadend?.();
      this.onload?.();
    });
  }
  readAsDataURL(b) {
    b.arrayBuffer().then((r) => {
      this.result = 'data:' + (b.type || 'application/octet-stream') + ';base64,' + Buffer.from(r).toString('base64');
      this.onloadend?.();
      this.onload?.();
    });
  }
};
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { writeFileSync } from 'node:fs';
const g = new THREE.Group();
const team = new THREE.MeshStandardMaterial({ color: '#ffffff', name: 'team' });
const body = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.3, 0.6, 8), team);
body.position.y = 0.3;
body.name = 'body';
g.add(body);
const hat = new THREE.Mesh(new THREE.ConeGeometry(0.25, 0.5, 8), new THREE.MeshStandardMaterial({ color: '#ffd54f', name: 'hat' }));
hat.position.y = 0.85;
hat.name = 'hat';
g.add(hat);
const clip = new THREE.AnimationClip('idle', 2, [new THREE.VectorKeyframeTrack('hat.position', [0, 1, 2], [0, 0.85, 0, 0, 1.05, 0, 0, 0.85, 0])]);
const out = await new GLTFExporter().parseAsync(g, { binary: true, animations: [clip] });
writeFileSync(process.argv[2], Buffer.from(out));
console.log('bytes', out.byteLength);
