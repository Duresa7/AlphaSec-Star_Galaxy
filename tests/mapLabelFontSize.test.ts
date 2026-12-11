import { describe, expect, it } from 'vitest';
import {
  MAP_LABEL_MAX_FONT_PX,
  MAP_LABEL_MIN_FONT_PX,
  TOPDOWN_MARKER_MAX_SIZE,
  TOPDOWN_MARKER_MIN_SIZE,
  TOPDOWN_SYSTEM_MARKER_SIZE_BY_IMPORTANCE,
  mapLabelFontPx,
} from '@/config/topDownMarkerConfig';

describe('mapLabelFontPx', () => {
  it('spans the font range across the marker size range', () => {
    expect(mapLabelFontPx(TOPDOWN_MARKER_MIN_SIZE)).toBe(MAP_LABEL_MIN_FONT_PX);
    expect(mapLabelFontPx(TOPDOWN_MARKER_MAX_SIZE)).toBe(MAP_LABEL_MAX_FONT_PX);
  });

  it('grows with marker size', () => {
    expect(mapLabelFontPx(1.3)).toBeGreaterThan(mapLabelFontPx(1.1));
    expect(mapLabelFontPx(1.1)).toBeGreaterThan(mapLabelFontPx(0.6));
  });

  it('keeps default system labels close to their previous sizes', () => {
    expect(mapLabelFontPx(TOPDOWN_SYSTEM_MARKER_SIZE_BY_IMPORTANCE.minor)).toBeCloseTo(13, 0);
    expect(mapLabelFontPx(TOPDOWN_SYSTEM_MARKER_SIZE_BY_IMPORTANCE.capital)).toBeCloseTo(16.5, 1);
  });

  it('clamps sizes outside the slider range', () => {
    expect(mapLabelFontPx(0)).toBe(MAP_LABEL_MIN_FONT_PX);
    expect(mapLabelFontPx(10)).toBe(MAP_LABEL_MAX_FONT_PX);
  });
});
