import { Pressable, View } from 'react-native';

import { T, tap } from '@/components/ui';
import { useTheme } from '@/theme';

export function YesNo({ label, value, onChange }: { label: string; value: boolean | null | undefined; onChange: (v: boolean) => void }) {
  const theme = useTheme();
  const option = (answer: boolean) => {
    const selected = value === answer;
    const color = answer ? theme.color.success : theme.color.danger;
    return (
      <Pressable
        accessibilityRole="radio"
        accessibilityState={{ checked: selected }}
        accessibilityLabel={`${label}: ${answer ? 'Yes' : 'No'}`}
        onPress={() => {
          tap();
          onChange(answer);
        }}
        style={{
          minWidth: 64,
          height: 42,
          borderRadius: theme.radius.sm,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: selected ? color : theme.color.surface,
          borderWidth: 1.5,
          borderColor: selected ? color : theme.color.border,
        }}
      >
        <T variant="bodyStrong" style={{ color: selected ? theme.color.onPrimary : theme.color.text }}>
          {answer ? 'Yes' : 'No'}
        </T>
      </Pressable>
    );
  };
  return (
    <View
      accessibilityRole="radiogroup"
      style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space(3), paddingVertical: theme.space(2.5) }}
    >
      <T style={{ flex: 1 }}>{label}</T>
      <View style={{ flexDirection: 'row', gap: theme.space(2) }}>
        {option(true)}
        {option(false)}
      </View>
    </View>
  );
}
