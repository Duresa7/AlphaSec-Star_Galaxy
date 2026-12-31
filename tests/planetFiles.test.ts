import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const folder = 'public/models/planets';

/** The most each planet may weigh, in bytes, and the types of its pictures. A new one needs a line. */
const PLANETS: Record<string, { limit: number; types: string[] }> = {
  'alderaan.glb': { limit: 1_800_000, types: ['image/jpeg', 'image/png'] },
  'coruscant.glb': { limit: 5_100_000, types: ['image/webp'] },
  'hoth.glb': { limit: 850_000, types: ['image/jpeg'] },
  'korriban.glb': { limit: 3_000_000, types: ['image/webp'] },
  'mirial.glb': { limit: 5_300_000, types: ['image/webp'] },
  'quesh.glb': { limit: 4_600_000, types: ['image/webp'] },
  'tatooine.glb': { limit: 2_950_000, types: ['image/webp'] },
  'tython.glb': { limit: 2_200_000, types: ['image/webp'] },
};

interface Gltf {
  images: { mimeType: string; bufferView: number }[];
  textures: { source?: number; extensions?: { EXT_texture_webp?: { source: number } } }[];
  bufferViews: { byteOffset?: number; byteLength: number }[];
}

/** What a picture is by its own bytes, or null when it is cut off or something else. */
function typeOf(bytes: Buffer) {
  const starts = (hex: string, at = 0) => bytes.toString('hex', at, at + hex.length / 2) === hex;
  const last = (count: number) => bytes.toString('hex', bytes.length - count);
  if (starts('89504e470d0a1a0a') && last(8) === '49454e44ae426082') return 'image/png';
  if (starts('ffd8ff') && last(2) === 'ffd9') return 'image/jpeg';
  const webp = bytes.toString('latin1', 0, 4) + bytes.toString('latin1', 8, 15);
  if (/^RIFFWEBPVP8/.test(webp) && bytes.readUInt32LE(4) + 8 === bytes.length) return 'image/webp';
  return null;
}

describe('the planet files', () => {
  it('are all listed here', () => {
    const there = readdirSync(folder).filter((name) => name.endsWith('.glb'));
    expect(there.sort()).toEqual(Object.keys(PLANETS));
  });

  it.each(Object.entries(PLANETS))('%s is small and its pictures are whole', (name, planet) => {
    const file = readFileSync(`${folder}/${name}`);
    expect(file.length).toBeLessThanOrEqual(planet.limit);
    expect(file.readUInt32LE(8)).toBe(file.length);

    const start = 20 + file.readUInt32LE(12);
    const gltf = JSON.parse(file.toString('utf8', 20, start)) as Gltf;
    const types = gltf.images.map(({ mimeType, bufferView }) => {
      const { byteOffset = 0, byteLength } = gltf.bufferViews[bufferView];
      const from = start + 8 + byteOffset;
      expect(typeOf(file.subarray(from, from + byteLength))).toBe(mimeType);
      return mimeType;
    });
    expect([...new Set(types)].sort()).toEqual(planet.types);

    // The loader only finds a WebP picture through the extension.
    for (const { source, extensions } of gltf.textures) {
      const webp = extensions?.EXT_texture_webp?.source;
      const type = types[(webp ?? source)!];
      expect(type).toBeDefined();
      expect(type === 'image/webp').toBe(webp !== undefined);
    }
  });
});
