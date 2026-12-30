/*
 * Where the emblems among the faction icons come from. Every icon with a `source` in
 * factionEmblems.ts is named here, and the credits page shows this list. Icons without one were
 * drawn for this map.
 */

export const ICON_SOURCES = {
  font_awesome: {
    title: 'Font Awesome Free 6.7.2',
    author: 'Fonticons, Inc.',
    url: 'https://fontawesome.com',
    icons: [
      'Galactic Republic',
      'Jedi Order',
      'Sith Order',
      'Galactic Senate',
      'Trade Federation',
      'Galactic Empire',
      'Rebel Alliance',
    ],
  },
  today_in_tor: {
    title: 'Symbols of The Old Republic',
    author: 'TodayinTOR.com',
    url: 'https://todayintor.com/2025/03/08/symbols-of-the-old-republic/',
    icons: [
      'Sith Empire',
      'Hutt Cartel',
      'Mandalorians',
      'Chiss Ascendancy',
      'Black Sun',
      'Czerka Corporation',
      'Eternal Empire',
      'Order of Revan',
      'Dread Masters',
      'Havoc Squad',
      'Imperial Special Forces',
      "Hunter's Blade",
      'House Organa',
      'House Rist',
      'House Teral',
      'House Ulgo',
      'Kuat Drive Yards',
      'Selkath',
    ],
  },
} as const;
export type IconSource = keyof typeof ICON_SOURCES;
export const ICON_LICENSE = {
  name: 'Creative Commons Attribution 4.0 (CC BY 4.0)',
  url: 'https://creativecommons.org/licenses/by/4.0/',
};
export const ICON_CHANGES =
  'Traced as single shapes in one colour, evened out in size, with simpler versions for small sizes';
