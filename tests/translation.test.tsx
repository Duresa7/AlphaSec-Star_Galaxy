import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Translation } from '@/components/map/core/Translation';
import { AUREBESH } from '@/components/map/core/aurebesh';

const calm = vi.hoisted(() => ({ value: false }));
vi.mock('framer-motion', async (load) => ({
  ...(await load<typeof import('framer-motion')>()),
  useReducedMotion: () => calm.value,
}));

/** jsdom lays nothing out: every letter stands in the middle of a panel of 300 by 200. */
const box = (width: number, height: number, left = 0, top = 0) =>
  ({ left, top, right: left + width, bottom: top + height, width, height }) as DOMRect;
const pen = {
  measureText: () => ({ fontBoundingBoxAscent: 10, actualBoundingBoxAscent: 8 }),
  setTransform: vi.fn(),
  clearRect: vi.fn(),
  save: vi.fn(),
  restore: vi.fn(),
  translate: vi.fn(),
  scale: vi.fn(),
  fill: vi.fn(),
  fillText: vi.fn(),
};
let frames: FrameRequestCallback[] = [];
const run = (at: number) =>
  act(() => {
    const due = frames;
    frames = [];
    due.forEach((f) => f(at));
  });

beforeEach(() => {
  calm.value = false;
  frames = [];
  vi.stubGlobal('Path2D', class {});
  vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frames.push(f));
  vi.stubGlobal('cancelAnimationFrame', () => (frames = []));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(pen as never);
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(300);
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(200);
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(box(300, 200));
  Range.prototype.getBoundingClientRect = () => box(10, 14, 100, 50);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  Reflect.deleteProperty(Range.prototype, 'getBoundingClientRect');
});

const Panel = ({ name = 'Korriban' }: { name?: string }) => (
  <div>
    <button type="button">Galaxy</button>
    <h2 className="words">{name}</h2>
    <Translation of=".words" />
  </div>
);
const drawing = () => document.querySelector('canvas');
const hidden = () => document.querySelectorAll('[data-translating]').length;

describe('Translating what was opened', () => {
  it('knows every letter', () => {
    expect(Object.keys(AUREBESH).join('')).toBe('abcdefghijklmnopqrstuvwxyz');
  });

  it('starts in Aurebesh, ends in English and then takes itself away', () => {
    render(<Panel />);
    expect(pen.fill).toHaveBeenCalledTimes('Korriban'.length);
    expect(pen.fillText).not.toHaveBeenCalled();
    run(1000);
    run(1880);
    expect(pen.fillText).toHaveBeenCalled();
    expect(hidden()).toBe(1);
    run(1900);
    expect(drawing()).toBeNull();
    expect(hidden()).toBe(0);
  });

  it('leaves the words in place for whoever has them read out', () => {
    render(<Panel />);
    expect(screen.getByRole('heading', { name: 'Korriban' })).toBeTruthy();
    expect(drawing()?.getAttribute('aria-hidden')).toBe('true');
    expect(screen.getByText('Galaxy').closest('[data-translating]')).toBeNull();
  });

  it.each(['pointerdown', 'keydown', 'wheel', 'resize'])('is over at once on %s', (type) => {
    render(<Panel />);
    act(() => void window.dispatchEvent(new Event(type)));
    expect(drawing()).toBeNull();
    expect(hidden()).toBe(0);
  });

  it('is over when the words change under it', async () => {
    const { rerender } = render(<Panel />);
    rerender(<Panel name="Hoth" />);
    await act(async () => {});
    expect(drawing()).toBeNull();
    expect(hidden()).toBe(0);
  });

  it('hides nothing once the panel is closed halfway', () => {
    const { unmount } = render(<Panel />);
    const words = screen.getByRole('heading');
    unmount();
    expect(words.hasAttribute('data-translating')).toBe(false);
    expect(frames).toHaveLength(0);
  });

  it('does not happen for whoever asks for less motion', () => {
    calm.value = true;
    render(<Panel />);
    expect(drawing()).toBeNull();
    expect(hidden()).toBe(0);
  });

  it('does not happen where nothing can be drawn', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    render(<Panel />);
    expect(drawing()).toBeNull();
    expect(hidden()).toBe(0);
  });
});
