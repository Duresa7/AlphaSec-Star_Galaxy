// Adds the shared atlas to the raw geometry from Blender and compresses it.
//
//   node pack.mjs <rawDir> <atlasDir> <outDir> [ship...]
//
// Output uses meshopt geometry and WebP textures. three.js decodes both without
// fetching anything: the meshopt decoder is bundled with the site's GLTF loader.
import console from 'node:console';
import process from 'node:process';
import { readdir, readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { Logger, NodeIO, TextureInfo } from '@gltf-transform/core';
import {
  EXTMeshoptCompression,
  EXTTextureWebP,
  KHRMaterialsEmissiveStrength,
  KHRMaterialsUnlit,
  KHRMeshQuantization,
} from '@gltf-transform/extensions';
import { quantize, reorder, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';

const [rawDir, atlasDir, outDir, ...only] = process.argv.slice(2);
const WEBP = {
  base: { quality: 84, effort: 5, smartSubsample: true },
  normal: { quality: 86, effort: 5, smartSubsample: true },
  orm: { quality: 78, effort: 5 },
  emissive: { quality: 88, effort: 5, smartSubsample: true },
};

await MeshoptEncoder.ready;
await MeshoptDecoder.ready;
await mkdir(outDir, { recursive: true });

// The light version is drawn small, so half size textures are enough.
const LIGHT = { base: 1024, normal: 1024, orm: 512, emissive: 512 };
const maps = {};
function atlas(scheme, detail) {
  const set = detail === 'full' ? `${scheme}_full` : scheme;
  maps[`${set}/${detail}`] ??= Promise.all(
    Object.entries(WEBP).map(async ([kind, options]) => {
      let image = sharp(path.join(atlasDir, `${set}_${kind}.png`));
      if (detail === 'light')
        image = image.resize(LIGHT[kind], LIGHT[kind], { kernel: 'lanczos3' });
      return [
        kind,
        await image.webp(detail === 'light' ? { ...options, quality: 76 } : options).toBuffer(),
      ];
    }),
  ).then(Object.fromEntries);
  return maps[`${set}/${detail}`];
}

async function pack(name) {
  const io = new NodeIO()
    .registerExtensions([
      EXTMeshoptCompression,
      EXTTextureWebP,
      KHRMaterialsEmissiveStrength,
      KHRMaterialsUnlit,
      KHRMeshQuantization,
    ])
    .registerDependencies({
      'meshopt.encoder': MeshoptEncoder,
      'meshopt.decoder': MeshoptDecoder,
    });
  const info = JSON.parse(await readFile(path.join(rawDir, `${name}.json`), 'utf8'));
  const doc = await io.read(path.join(rawDir, `${name}.glb`));
  doc.setLogger(new Logger(Logger.Verbosity.WARN));
  const images = await atlas(info.scheme, info.detail);
  const texture = (kind) =>
    doc.createTexture(`${info.scheme}_${kind}`).setImage(images[kind]).setMimeType('image/webp');

  const strength = doc.createExtension(KHRMaterialsEmissiveStrength);
  const unlit = doc.createExtension(KHRMaterialsUnlit);
  doc.createExtension(EXTTextureWebP).setRequired(true);
  const emissive = texture('emissive');
  const { engine } = doc.getRoot().listNodes()[0].getExtras();

  for (const material of doc.getRoot().listMaterials()) {
    material.setBaseColorFactor([1, 1, 1, 1]);
    if (material.getName() === 'hull') {
      const orm = texture('orm');
      material
        .setBaseColorTexture(texture('base'))
        .setNormalTexture(texture('normal'))
        .setMetallicRoughnessTexture(orm)
        .setOcclusionTexture(orm)
        .setEmissiveTexture(emissive)
        .setEmissiveFactor([1, 1, 1])
        .setMetallicFactor(1)
        .setRoughnessFactor(1)
        .setExtension(
          'KHR_materials_emissive_strength',
          strength.createEmissiveStrength().setEmissiveStrength(1.6),
        );
    } else if (material.getName() === 'engine_glow') {
      material
        .setBaseColorFactor([0, 0, 0, 1])
        .setMetallicFactor(0)
        .setRoughnessFactor(1)
        .setEmissiveTexture(emissive)
        .setEmissiveFactor(engine)
        .setExtension(
          'KHR_materials_emissive_strength',
          strength.createEmissiveStrength().setEmissiveStrength(7),
        );
    } else if (material.getName() === 'windows') {
      material.setExtension('KHR_materials_unlit', unlit.createUnlit());
    } else {
      material
        .setBaseColorFactor([0, 0, 0, 1])
        .setMetallicFactor(0)
        .setRoughnessFactor(1)
        .setAlphaMode('BLEND')
        .setEmissiveFactor(engine)
        .setExtension(
          'KHR_materials_emissive_strength',
          strength.createEmissiveStrength().setEmissiveStrength(1.15),
        );
    }
    for (const slot of [
      material.getBaseColorTextureInfo(),
      material.getNormalTextureInfo(),
      material.getEmissiveTextureInfo(),
      material.getMetallicRoughnessTextureInfo(),
      material.getOcclusionTextureInfo(),
    ]) {
      slot?.setMagFilter(TextureInfo.MagFilter.LINEAR);
      slot?.setMinFilter(TextureInfo.MinFilter.LINEAR_MIPMAP_LINEAR);
    }
  }

  await doc.transform(
    weld(),
    reorder({ encoder: MeshoptEncoder, target: 'size' }),
    quantize({
      quantizePosition: info.detail === 'full' ? 16 : 14,
      quantizeNormal: 8,
      quantizeTexcoord: info.detail === 'full' ? 14 : 12,
      quantizeColor: 8,
    }),
  );
  doc
    .createExtension(EXTMeshoptCompression)
    .setRequired(true)
    .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
  const out = await io.writeBinary(doc);
  await writeFile(path.join(outDir, `${name}.glb`), out);
  let vertices = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const p of mesh.listPrimitives()) vertices += p.getAttribute('POSITION').getCount();
  }
  const row = { ...info, vertices, bytes: out.length };
  console.log(
    `${info.detail.padEnd(6)} ${name.padEnd(22)} ${String(info.triangles).padStart(6)} tris ${String(vertices).padStart(6)} verts ${(out.length / 1048576).toFixed(2)} MB`,
  );
  return row;
}

const names = (await readdir(rawDir))
  .filter((f) => f.endsWith('.glb'))
  .map((f) => f.slice(0, -4))
  .filter((n) => !only.length || only.includes(n));
const rows = await Promise.all(names.map(pack));
if (!only.length) {
  const stats = Object.fromEntries(
    rows.map(({ name, triangles, bytes }) => [name, { triangles, bytes }]),
  );
  await writeFile(path.join(outDir, 'stats.json'), `${JSON.stringify(stats, null, 2)}\n`);
}
