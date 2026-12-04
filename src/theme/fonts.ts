import type { FontWeightName } from './tokens';

/**
 * Instagram Sans (SPECS §10). The font files are NOT in git (public repo, licence):
 * put them in assets/fonts/ and uncomment the lines below. Until then, and if a file
 * fails to load, the system font (SF Pro / Roboto) is used.
 *
 * Instagram Sans has no Semibold; Medium is used for the kit's Semibold styles.
 */
export const fontFiles: Record<string, number> = {
  // 'InstagramSans-Regular': require('../../assets/fonts/InstagramSans-Regular.ttf'),
  // 'InstagramSans-Medium': require('../../assets/fonts/InstagramSans-Medium.ttf'),
  // 'InstagramSans-Bold': require('../../assets/fonts/InstagramSans-Bold.ttf'),
};

const familyByWeight: Record<FontWeightName, string> = {
  regular: 'InstagramSans-Regular',
  medium: 'InstagramSans-Medium',
  semibold: 'InstagramSans-Medium',
  bold: 'InstagramSans-Bold',
};

const systemWeight: Record<FontWeightName, '400' | '500' | '600' | '700'> = {
  regular: '400',
  medium: '500',
  semibold: '600',
  bold: '700',
};

export function fontStyle(weight: FontWeightName, customFontsLoaded: boolean) {
  const family = familyByWeight[weight];
  if (customFontsLoaded && family in fontFiles) {
    return { fontFamily: family };
  }
  return { fontWeight: systemWeight[weight] };
}
