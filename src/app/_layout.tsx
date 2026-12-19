import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { LoginScreen, takeLoginResult } from '@/components/auth/LoginScreen';
import { notify } from '@/components/common/dialogs';
import { Button } from '@/components/common/Button';
import { ConnectionBanner } from '@/components/common/ConnectionBanner';
import { registerServiceWorker } from '@/pwa/registerServiceWorker';
import { usePlannerStore } from '@/store/plannerStore';
import { AppText } from '@/theme/AppText';
import { fontFiles } from '@/theme/fonts';
import { ThemeProvider } from '@/theme/ThemeProvider';

SplashScreen.preventAutoHideAsync();
registerServiceWorker();

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts(fontFiles);
  const fontsReady = fontsLoaded || fontError !== null;
  const auth = usePlannerStore((s) => s.auth);
  const status = usePlannerStore((s) => s.status);
  const error = usePlannerStore((s) => s.error);
  const init = usePlannerStore((s) => s.init);
  const refresh = usePlannerStore((s) => s.refresh);
  const ready = fontsReady && auth !== 'checking' && !(auth === 'signedIn' && (status === 'loading' || status === 'idle'));

  useEffect(() => {
    init();
  }, [init]);

  // Cross-device sync (SPECS §14): re-fetch when the app comes back to the foreground.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && usePlannerStore.getState().auth === 'signedIn') refresh();
    });
    return () => sub.remove();
  }, [refresh]);

  useEffect(() => {
    if (ready) SplashScreen.hideAsync();
  }, [ready]);

  // A failed reconnect while signed in comes back as ?login=… (signed-out users see it on the login screen).
  useEffect(() => {
    if (ready && auth === 'signedIn') {
      const result = takeLoginResult();
      if (result) notify('Instagram', result);
    }
  }, [ready, auth]);

  if (!ready) return null;

  return (
    <SafeAreaProvider>
      <ThemeProvider customFontsLoaded={fontsLoaded && !fontError}>
        <StatusBar style="auto" />
        {auth !== 'signedIn' && status === 'error' ? (
          // The session could not be checked (no connection or server down): not the same as signed out.
          <View style={styles.error}>
            <AppText variant="title3">Could not reach the server</AppText>
            <AppText>{error}</AppText>
            <Button label="Try again" onPress={init} />
          </View>
        ) : auth !== 'signedIn' ? (
          <LoginScreen />
        ) : status === 'error' ? (
          <View style={styles.error}>
            <AppText variant="title3">Could not load your plan</AppText>
            <AppText>{error}</AppText>
            <Button label="Try again" onPress={refresh} />
          </View>
        ) : (
          <View style={styles.flex}>
            <ConnectionBanner />
            <Stack screenOptions={{ headerShown: false }}>
              <Stack.Screen name="index" />
              <Stack.Screen name="post/[id]" />
              <Stack.Screen name="post/edit" options={{ presentation: 'modal', gestureEnabled: false }} />
              <Stack.Screen name="settings" />
              <Stack.Screen name="reorder" options={{ presentation: 'modal', gestureEnabled: false }} />
              <Stack.Screen name="calendar" />
              <Stack.Screen name="highlights" />
              <Stack.Screen name="archive" />
              <Stack.Screen name="notifications" />
            </Stack>
          </View>
        )}
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  error: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
});
