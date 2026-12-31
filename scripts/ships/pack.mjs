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
  KHRTextureTransform,
} from '@gltf-transform/extensions';
import { prune, quantize, reorder, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';

const [rawDir, atlasDir, outDir, ...only] = process.argv.slice(2);
const CLAY = process.env.CLAY === '1'; // plain grey shapes, no paint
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
const PAINT_SCALE = 4; // plating.py stores a quarter of the repeat, so it fits 0..1
// Paint for the large plates. It repeats, so it needs no space for tiles.
const PAINT = { base: 82, normal: 84, orm: 76 };
const maps = {};
function paint(scheme, detail, sheet, scale) {
  maps[`${scheme}/${sheet}/${detail}/${scale}`] ??= Promise.all(
    Object.entries(PAINT).map(async ([kind, quality]) => {
      // The accent coat covers less of the ship, so only its colour is kept at full size.
      const small = kind === 'orm' || (sheet === 'coat' && kind === 'normal');
      const size = (scale * (small ? 1024 : 2048)) / (detail === 'light' ? 4 : 1);
      const image = sharp(path.join(atlasDir, `${scheme}_${sheet}_${kind}.png`));
      return [
        kind,
        await image
          .resize(size, size, { kernel: 'lanczos3' })
          .webp({ quality, effort: 5, smartSubsample: true })
          .toBuffer(),
      ];
    }),
  ).then(Object.fromEntries);
  return maps[`${scheme}/${sheet}/${detail}/${scale}`];
}

function atlas(scheme, detail, scale) {
  const set = detail === 'full' ? `${scheme}_full` : scheme;
  maps[`${set}/${detail}/${scale}`] ??= Promise.all(
    Object.entries(WEBP).map(async ([kind, options]) => {
      let image = sharp(path.join(atlasDir, `${set}_${kind}.png`));
      const size = scale * (detail === 'light' ? LIGHT[kind] : 2048);
      if (size < 2048) image = image.resize(size, size, { kernel: 'lanczos3' });
      return [
        kind,
        await image.webp(detail === 'light' ? { ...options, quality: 76 } : options).toBuffer(),
      ];
    }),
  ).then(Object.fromEntries);
  return maps[`${set}/${detail}/${scale}`];
}

async function pack(name) {
  const io = new NodeIO()
    .registerExtensions([
      EXTMeshoptCompression,
      EXTTextureWebP,
      KHRMaterialsEmissiveStrength,
      KHRMaterialsUnlit,
      KHRMeshQuantization,
      KHRTextureTransform,
    ])
    .registerDependencies({
      'meshopt.encoder': MeshoptEncoder,
      'meshopt.decoder': MeshoptDecoder,
    });
  const info = JSON.parse(await readFile(path.join(rawDir, `${name}.json`), 'utf8'));
  const doc = await io.read(path.join(rawDir, `${name}.glb`));
  doc.setLogger(new Logger(Logger.Verbosity.WARN));
  if (CLAY) return clay(doc, io, info, name);
  const scale = info.textureScale ?? 1;
  const images = await atlas(info.scheme, info.detail, scale);
  const texture = (kind) =>
    doc.createTexture(`${info.scheme}_${kind}`).setImage(images[kind]).setMimeType('image/webp');

  const strength = doc.createExtension(KHRMaterialsEmissiveStrength);
  const unlit = doc.createExtension(KHRMaterialsUnlit);
  doc.createExtension(EXTTextureWebP).setRequired(true);
  const emissive = texture('emissive');
  const transform = doc.createExtension(KHRTextureTransform);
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
    } else if (['plates', 'accent'].includes(material.getName())) {
      const sheet = material.getName() === 'plates' ? 'paint' : 'coat';
      const set = await paint(info.scheme, info.detail, sheet, scale);
      const map = (kind) =>
        doc.createTexture(`${sheet}_${kind}`).setImage(set[kind]).setMimeType('image/webp');
      const [base, orm] = [map('base'), map('orm')];
      material
        .setBaseColorTexture(base)
        .setNormalTexture(map('normal'))
        .setMetallicRoughnessTexture(orm)
        .setOcclusionTexture(orm)
        .setEmissiveTexture(base)
        .setEmissiveFactor([0.05, 0.05, 0.05])
        .setMetallicFactor(1)
        .setRoughnessFactor(1);
      for (const slot of [
        material.getBaseColorTextureInfo(),
        material.getNormalTextureInfo(),
        material.getMetallicRoughnessTextureInfo(),
        material.getOcclusionTextureInfo(),
        material.getEmissiveTextureInfo(),
      ])
        slot.setExtension(
          'KHR_texture_transform',
          transform.createTransform().setScale([PAINT_SCALE, PAINT_SCALE]),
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
      quantizeTexcoord: info.detail === 'full' ? 16 : 14,
      quantizeColor: 8,
    }),
  );
  doc
    .createExtension(EXTMeshoptCompression)
    .setRequired(true)
    .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
  return save(doc, io, info, name);
}

/** Grey shapes keep their engines and lamps, so the live effects work on them too. */
async function clay(doc, io, info, name) {
  const { engine } = doc.getRoot().listNodes()[0].getExtras();
  const strength = doc.createExtension(KHRMaterialsEmissiveStrength);
  const grey = doc.createMaterial('plates').setBaseColorFactor([0.42, 0.44, 0.47, 1]);
  grey.setMetallicFactor(0).setRoughnessFactor(0.75).setEmissiveFactor([0.012, 0.012, 0.013]);
  for (const mesh of doc.getRoot().listMeshes())
    for (const part of mesh.listPrimitives()) {
      const material = part.getMaterial();
      part.setAttribute('TEXCOORD_0', null);
      if (material.getName() === 'hull') part.setMaterial(grey);
      else
        material
          .setBaseColorFactor([0, 0, 0, 1])
          .setEmissiveFactor(engine)
          .setAlphaMode(material.getName() === 'exhaust' ? 'BLEND' : 'OPAQUE')
          .setExtension(
            'KHR_materials_emissive_strength',
            strength.createEmissiveStrength().setEmissiveStrength(1.4),
          );
    }
  await doc.transform(
    prune({ keepLeaves: true }),
    weld(),
    reorder({ encoder: MeshoptEncoder, target: 'size' }),
    quantize({ quantizePosition: 14, quantizeNormal: 8, quantizeTexcoord: 12, quantizeColor: 8 }),
  );
  doc
    .createExtension(EXTMeshoptCompression)
    .setRequired(true)
    .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
  return save(doc, io, info, name);
}

async function save(doc, io, info, name) {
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
