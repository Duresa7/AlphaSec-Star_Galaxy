/** Suggested Fleet View lighting: warm key, cool rim from behind, soft fill. No download needed. */
export const PROPOSED_LIGHTING = {
  hemisphere: { sky: '#a9b6d0', ground: '#2f2b34', intensity: 0.6 },
  directional: [
    { name: 'key', position: [6, 8, 9], intensity: 1.6, color: '#fff1df' },
    { name: 'rim', position: [-9, 3, -7], intensity: 0.65, color: '#a9c4ff' },
    { name: 'fill', position: [-6, -5, 6], intensity: 0.45, color: '#cdd6ee' },
  ],
} satisfies {
  hemisphere: { sky: string; ground: string; intensity: number };
  directional: {
    name: string;
    position: [number, number, number];
    intensity: number;
    color: string;
  }[];
};
