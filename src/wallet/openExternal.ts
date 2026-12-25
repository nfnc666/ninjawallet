import { Alert, Linking } from 'react-native';

/** A missing or restricted browser should leave the wallet usable. */
export async function openExternal(url: string) {
  try {
    if (!/^https:\/\//i.test(url)) throw new Error();
    await Linking.openURL(url);
  } catch {
    Alert.alert('Cannot open this link', 'Check your browser settings and try again.');
  }
}
