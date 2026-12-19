import { Alert, Platform } from 'react-native';

/**
 * Confirmation before a change (SPECS §4, §7). Native uses the system alert; the web build
 * uses the browser's dialog, because react-native-web's Alert has no buttons.
 */
export function confirmAction(
  title: string,
  message: string,
  action: string,
  onConfirm: () => void,
  options: { destructive?: boolean } = {},
) {
  if (Platform.OS === 'web') {
    if (globalThis.confirm?.(`${title}\n\n${message}`) ?? true) onConfirm();
    return;
  }
  Alert.alert(title, message, [
    { text: 'Cancel', style: 'cancel' },
    { text: action, style: options.destructive === false ? 'default' : 'destructive', onPress: onConfirm },
  ]);
}

/** Information with a single OK button. */
export function notify(title: string, message: string) {
  if (Platform.OS === 'web') {
    globalThis.alert?.(`${title}\n\n${message}`);
    return;
  }
  Alert.alert(title, message);
}
