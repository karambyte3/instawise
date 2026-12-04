/**
 * Design tokens extracted from the Instagram UI Kit 4.0 working copy
 * (My Profile screen, light + dark). See SPECS §10.
 */

export const palette = {
  light: {
    background: '#ffffff',
    backgroundSubtler: '#f3f4f6',
    text: '#0c1014',
    textSubtle: '#6f7680',
    textTag: '#00386e',
    icon: '#0c1014',
    iconSubtle: '#6f7680',
    notification: '#ff0034',
    borderSubtler: '#dbdfe4',
    borderHighlight: '#dbdfe4',
    gridPlaceholder: '#efefef',
    overlayScrim: 'rgba(0,0,0,0.45)',
    onMedia: '#ffffff',
  },
  dark: {
    background: '#0c1014',
    backgroundSubtler: '#25292e',
    text: '#f7f9f9',
    textSubtle: '#a2aab4',
    textTag: '#a7dcff',
    icon: '#f7f9f9',
    iconSubtle: '#a2aab4',
    notification: '#ff0034',
    borderSubtler: '#25292e',
    borderHighlight: '#5e646d',
    gridPlaceholder: '#1c1f23',
    overlayScrim: 'rgba(0,0,0,0.45)',
    onMedia: '#ffffff',
  },
} as const;

export type ColorScheme = keyof typeof palette;
export type Colors = { [K in keyof (typeof palette)['light']]: string };

export const spacing = {
  none: 0,
  xxs: 2,
  xs: 4,
  s6: 6,
  sm: 8,
  s10: 10,
  md: 12,
  lg: 16,
  xl: 32,
} as const;

export const radius = {
  none: 0,
  sm: 6,
  md: 16,
  full: 100,
} as const;

export const borderWidth = {
  hairline: 0.5,
  thick: 2,
} as const;

export type FontWeightName = 'regular' | 'medium' | 'semibold' | 'bold';

/** Type scale from the kit. Kit font is SF Pro; the app uses Instagram Sans (SPECS §10). */
export const typeScale = {
  title1: { size: 21, weight: 'bold' },
  title3: { size: 14, weight: 'bold' },
  headline: { size: 13, weight: 'semibold' },
  body: { size: 13, weight: 'regular' },
  bodyStrong: { size: 13, weight: 'semibold' },
  callout: { size: 12, weight: 'regular' },
  footnote: { size: 11, weight: 'regular' },
  caption1: { size: 10, weight: 'semibold' },
} as const satisfies Record<string, { size: number; weight: FontWeightName }>;

export type TypeVariant = keyof typeof typeScale;

/** Profile grid layout (SPECS §3): 3 columns, 3:4 cells. */
export const grid = {
  columns: 3,
  gap: 2,
  cellAspectRatio: 3 / 4,
} as const;
