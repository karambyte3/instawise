import { Text, type TextProps } from 'react-native';

import { fontStyle } from './fonts';
import { useTheme } from './ThemeProvider';
import { typeScale, type Colors, type TypeVariant } from './tokens';

interface AppTextProps extends TextProps {
  variant?: TypeVariant;
  color?: keyof Colors;
}

export function AppText({ variant = 'body', color = 'text', style, ...rest }: AppTextProps) {
  const { colors, customFontsLoaded } = useTheme();
  const t = typeScale[variant];
  return (
    <Text
      {...rest}
      style={[
        { fontSize: t.size, lineHeight: Math.round(t.size * 1.25), color: colors[color] },
        fontStyle(t.weight, customFontsLoaded),
        style,
      ]}
    />
  );
}
