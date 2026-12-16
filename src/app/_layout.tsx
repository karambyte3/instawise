import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { usePlannerStore } from '@/store/plannerStore';
import { AppText } from '@/theme/AppText';

import { fontFiles } from '@/theme/fonts';
import { ThemeProvider } from '@/theme/ThemeProvider';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts(fontFiles);
  const fontsReady = fontsLoaded || fontError !== null;
  const dataStatus = usePlannerStore((s) => s.status);
  const dataError = usePlannerStore((s) => s.error);
  const hydrate = usePlannerStore((s) => s.hydrate);
  const ready = fontsReady && dataStatus !== 'loading';

  useEffect(() => {
    hydrate();
  }, [hydrate]);

  useEffect(() => {
    if (ready) SplashScreen.hideAsync();
  }, [ready]);

  if (!ready) return null;

  return (
    <SafeAreaProvider>
      {/* If a font file fails to load, the system font is used (SPECS §10). */}
      <ThemeProvider customFontsLoaded={fontsLoaded && !fontError}>
        <StatusBar style="auto" />
        {dataStatus === 'error' ? (
          <View style={styles.error}>
            <AppText variant="title3">Could not open the local database</AppText>
            <AppText>{dataError}</AppText>
          </View>
        ) : (
          <Stack screenOptions={{ headerShown: false }}>
            <Stack.Screen name="index" />
            <Stack.Screen name="post/[id]" />
            <Stack.Screen name="post/edit" options={{ presentation: 'modal', gestureEnabled: false }} />
          </Stack>
        )}
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  error: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, padding: 24 },
});
