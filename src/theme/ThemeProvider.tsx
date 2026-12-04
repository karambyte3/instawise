import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';

import { palette, type ColorScheme, type Colors } from './tokens';

interface Theme {
  scheme: ColorScheme;
  colors: Colors;
  customFontsLoaded: boolean;
}

const ThemeContext = createContext<Theme>({
  scheme: 'light',
  colors: palette.light,
  customFontsLoaded: false,
});

/** Follows the OS light/dark setting automatically; no manual switch in MVP (SPECS §9). */
export function ThemeProvider({
  customFontsLoaded,
  children,
}: {
  customFontsLoaded: boolean;
  children: ReactNode;
}) {
  const scheme: ColorScheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const value = useMemo(
    () => ({ scheme, colors: palette[scheme], customFontsLoaded }),
    [scheme, customFontsLoaded],
  );
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  return useContext(ThemeContext);
}
