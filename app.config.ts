import type { ExpoConfig } from 'expo/config';

import brand from './src/config/brand.json';

// Brand name lives only in src/config/brand.json (SPECS §18).
// Bundle IDs, slug, scheme and data names are neutral and must never change.
const config: ExpoConfig = {
  name: brand.displayName,
  slug: 'feedplanner',
  version: '0.1.0',
  orientation: 'portrait',
  icon: './assets/images/icon.png',
  scheme: 'feedplanner',
  userInterfaceStyle: 'automatic',
  ios: {
    bundleIdentifier: 'com.kalenderov.feedplanner',
    supportsTablet: false,
  },
  android: {
    package: 'com.kalenderov.feedplanner',
    adaptiveIcon: {
      backgroundColor: '#ffffff',
      foregroundImage: './assets/images/android-icon-foreground.png',
      backgroundImage: './assets/images/android-icon-background.png',
      monochromeImage: './assets/images/android-icon-monochrome.png',
    },
  },
  web: {
    output: 'single',
    favicon: './assets/images/favicon.png',
  },
  plugins: [
    'expo-router',
    'expo-sqlite',
    [
      'expo-image-picker',
      {
        // The system picker shares only the selected items; no camera in MVP.
        photosPermission: 'Allow access to choose photos and videos for your planned posts.',
        cameraPermission: false,
        microphonePermission: false,
      },
    ],
    'expo-video',
    '@react-native-community/datetimepicker',
    [
      'expo-splash-screen',
      {
        backgroundColor: '#ffffff',
        image: './assets/images/splash-icon.png',
        imageWidth: 76,
        dark: { backgroundColor: '#0c1014' },
      },
    ],
  ],
  experiments: {
    typedRoutes: true,
  },
};

export default config;
