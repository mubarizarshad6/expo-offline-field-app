import type { ErrorBoundaryProps } from 'expo-router';
import { View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useTheme } from '@/theme';

import { Button, T } from './ui';

/**
 * Last line of defence for render errors. Work already saved on the phone is
 * in the local database, so it is safe; the screen says so.
 */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  const theme = useTheme();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.color.background }}>
      <View style={{ flex: 1, padding: theme.space(6), justifyContent: 'center', gap: theme.space(3) }}>
        <T variant="title">This screen stopped working</T>
        <T tone="muted">
          Your saved jobs, photos and signatures are still on this phone. Try again, and if it keeps happening, restart the app.
        </T>
        <T variant="small" tone="faint" selectable>
          {error.message}
        </T>
        <Button label="Try again" icon="refresh-cw" onPress={retry} style={{ marginTop: theme.space(3) }} />
      </View>
    </SafeAreaView>
  );
}
