import { Stack } from 'expo-router';
import { ActivityIndicator, View } from 'react-native';

import { ServicesProvider } from '@/services/ServicesProvider';
import { useSession } from '@/services/SessionProvider';
import { fonts, useTheme } from '@/theme';

export default function AppLayout() {
  const theme = useTheme();
  const { user } = useSession();
  if (!user) return null;

  const loading = (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.color.background }}>
      <ActivityIndicator color={theme.color.text} />
    </View>
  );

  return (
    <ServicesProvider user={user} fallback={loading}>
      <Stack
        screenOptions={{
          headerShadowVisible: false,
          headerStyle: { backgroundColor: theme.color.background },
          headerTintColor: theme.color.text,
          headerTitleStyle: { fontFamily: fonts.semibold, fontSize: 17 },
          headerBackButtonDisplayMode: 'minimal',
          contentStyle: { backgroundColor: theme.color.background },
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="job/[id]/index" options={{ title: '' }} />
        <Stack.Screen name="job/[id]/complete" options={{ title: 'Complete job' }} />
        <Stack.Screen name="job/[id]/fail" options={{ title: "Can't complete" }} />
        <Stack.Screen name="sync" options={{ title: 'Sync' }} />
        <Stack.Screen name="settings" options={{ title: 'Settings' }} />
        <Stack.Screen name="paywall" options={{ presentation: 'modal', headerShown: false }} />
      </Stack>
    </ServicesProvider>
  );
}
