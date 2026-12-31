// The raw U coordinate carries an exact 24-bit paint code. Combine it with
// the kit's baked occlusion here, so no textures or UVs reach the browser.
import console from 'node:console';
import process from 'node:process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Logger, NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression, KHRMeshQuantization } from '@gltf-transform/extensions';
import { prune, quantize, reorder, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

const [raw, out, ...ships] = process.argv.slice(2);
await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready, mkdir(out, { recursive: true })]);
const io = new NodeIO()
  .registerExtensions([EXTMeshoptCompression, KHRMeshQuantization])
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });

for (const name of ships) {
  const doc = await io.read(path.join(raw, name + '.glb'));
  doc.setLogger(new Logger(Logger.Verbosity.WARN));
  const root = doc.getRoot();
  root.listNodes()[0].setExtras({});
  const parts = root.listMeshes()[0].listPrimitives();
  for (const part of parts) {
    const mat = part
      .getMaterial()
      .setMetallicFactor(0.17)
      .setRoughnessFactor(0.68)
      .setEmissiveFactor([0.006, 0.007, 0.009]);
    const uv = part.getAttribute('TEXCOORD_0').getArray();
    const shade = part.getAttribute('COLOR_0')?.getArray();
    if (shade) {
      for (let i = 0; i < shade.length; i++) {
        const paint = uv[2 * Math.floor(i / 3)];
        const srgb = ((paint >> (16 - 8 * (i % 3))) & 255) / 255;
        shade[i] *= srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
      }
    } else {
      mat.setBaseColorFactor([0, 0, 0, 1]).setEmissiveFactor([0.22, 0.76, 1]);
    }
    part.setAttribute('TEXCOORD_0', null).setAttribute('TEXCOORD_1', null);
  }
  await doc.transform(
    prune(),
    weld(),
    reorder({ encoder: MeshoptEncoder, target: 'size' }),
    quantize({ quantizePosition: 14, quantizeNormal: 8, quantizeColor: 8 }),
  );
  doc
    .createExtension(EXTMeshoptCompression)
    .setRequired(true)
    .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
  const data = await io.writeBinary(doc);
  const triangles = parts.reduce((sum, p) => sum + p.getIndices().getCount() / 3, 0);
  const vertices = parts.reduce((sum, p) => sum + p.getAttribute('POSITION').getCount(), 0);
  console.log(
    name,
    data.length,
    'bytes',
    triangles,
    'tris',
    vertices,
    'verts',
    parts.length,
    'calls',
  );
  if (data.length > 120000 || parts.length > 3)
    throw new Error(name + ' exceeds the traffic budget');
  await writeFile(path.join(out, name + '.glb'), data);
}
