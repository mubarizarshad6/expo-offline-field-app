import { Feather } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import type { ComponentProps, ReactNode } from 'react';
import { ActivityIndicator, Platform, Pressable, Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';

import { useTheme, type Theme } from '@/theme';

export type IconName = ComponentProps<typeof Feather>['name'];

type Variant = keyof Theme['type'];
type Tone = 'text' | 'muted' | 'faint' | 'success' | 'danger' | 'onPrimary' | 'onPending' | 'info';

export function T({
  variant = 'body',
  tone = 'text',
  style,
  children,
  numberOfLines,
  selectable,
  accessibilityRole,
}: {
  accessibilityRole?: 'header' | 'text';
  variant?: Variant;
  tone?: Tone;
  style?: StyleProp<TextStyle>;
  children: ReactNode;
  numberOfLines?: number;
  selectable?: boolean;
}) {
  const theme = useTheme();
  const color = {
    text: theme.color.text,
    muted: theme.color.textMuted,
    faint: theme.color.textFaint,
    success: theme.color.success,
    danger: theme.color.danger,
    onPrimary: theme.color.onPrimary,
    onPending: theme.color.onPending,
    info: theme.color.info,
  }[tone];
  return (
    <Text
      accessibilityRole={accessibilityRole}
      numberOfLines={numberOfLines}
      selectable={selectable}
      style={[theme.type[variant], { color }, style]}
    >
      {children}
    </Text>
  );
}

export function Icon({ name, size = 18, color }: { name: IconName; size?: number; color?: string }) {
  const theme = useTheme();
  return <Feather name={name} size={size} color={color ?? theme.color.text} />;
}

export function tap() {
  if (Platform.OS !== 'web') void Haptics.selectionAsync();
}

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

export function Button({
  label,
  onPress,
  variant = 'primary',
  icon,
  loading,
  disabled,
  style,
  accessibilityHint,
}: {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityHint?: string;
}) {
  const theme = useTheme();
  const palette = {
    primary: { bg: theme.color.primary, fg: theme.color.onPrimary, border: theme.color.primary },
    secondary: { bg: theme.color.surface, fg: theme.color.text, border: theme.color.border },
    ghost: { bg: 'transparent', fg: theme.color.text, border: 'transparent' },
    danger: { bg: theme.color.surface, fg: theme.color.danger, border: theme.color.border },
  }[variant];
  const inactive = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!inactive, busy: !!loading }}
      disabled={inactive}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [
        {
          minHeight: 52,
          borderRadius: theme.radius.md,
          paddingHorizontal: theme.space(5),
          backgroundColor: palette.bg,
          borderWidth: 1.5,
          borderColor: palette.border,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: theme.space(2),
          opacity: disabled ? 0.45 : pressed ? 0.82 : 1,
        },
        style,
      ]}
    >
      {loading ? <ActivityIndicator color={palette.fg} /> : icon ? <Feather name={icon} size={19} color={palette.fg} /> : null}
      <Text style={[theme.type.bodyStrong, { color: palette.fg, fontSize: 16.5 }]}>{label}</Text>
    </Pressable>
  );
}

export function Card({ children, style, padded = true }: { children: ReactNode; style?: StyleProp<ViewStyle>; padded?: boolean }) {
  const theme = useTheme();
  return (
    <View
      style={[
        {
          backgroundColor: theme.color.surface,
          borderRadius: theme.radius.lg,
          borderWidth: 1,
          borderColor: theme.color.border,
          padding: padded ? theme.space(4) : 0,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

export type BannerTone = 'pending' | 'danger' | 'info' | 'success';

export function Banner({
  tone,
  icon,
  title,
  body,
  action,
}: {
  tone: BannerTone;
  icon: IconName;
  title: string;
  body?: string;
  action?: { label: string; onPress: () => void };
}) {
  const theme = useTheme();
  const c = {
    pending: { bg: theme.color.pendingSoft, fg: theme.color.onPending, bar: theme.color.pending },
    danger: { bg: theme.color.dangerSoft, fg: theme.color.danger, bar: theme.color.danger },
    info: { bg: theme.color.infoSoft, fg: theme.color.info, bar: theme.color.info },
    success: { bg: theme.color.successSoft, fg: theme.color.success, bar: theme.color.success },
  }[tone];
  return (
    <View
      accessibilityRole="summary"
      style={{
        flexDirection: 'row',
        gap: theme.space(3),
        backgroundColor: c.bg,
        borderRadius: theme.radius.md,
        borderLeftWidth: 4,
        borderLeftColor: c.bar,
        paddingVertical: theme.space(3),
        paddingHorizontal: theme.space(3.5),
        alignItems: 'flex-start',
      }}
    >
      <View style={{ paddingTop: 2 }}>
        <Feather name={icon} size={18} color={c.fg} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[theme.type.bodyStrong, { color: c.fg }]}>{title}</Text>
        {body ? <Text style={[theme.type.small, { color: theme.color.text }]}>{body}</Text> : null}
      </View>
      {action ? (
        <Pressable accessibilityRole="button" onPress={action.onPress} hitSlop={10} style={{ paddingTop: 1 }}>
          <Text style={[theme.type.bodyStrong, { color: c.fg, textDecorationLine: 'underline' }]}>{action.label}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function ProgressBar({ value, total }: { value: number; total: number }) {
  const theme = useTheme();
  const pct = total === 0 ? 0 : Math.min(1, value / total);
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: total, now: value }}
      style={{ height: 8, borderRadius: 4, backgroundColor: theme.color.surfaceSunken, overflow: 'hidden' }}
    >
      <View style={{ width: `${pct * 100}%`, height: '100%', backgroundColor: theme.color.pending, borderRadius: 4 }} />
    </View>
  );
}

export function SectionTitle({ children, right }: { children: string; right?: ReactNode }) {
  const theme = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: theme.space(2) }}>
      <T variant="heading">{children}</T>
      {right}
    </View>
  );
}

export function IconButton({ icon, label, onPress, badge }: { icon: IconName; label: string; onPress: () => void; badge?: boolean }) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={8}
      style={({ pressed }) => ({
        width: 44,
        height: 44,
        borderRadius: 22,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: pressed ? theme.color.surfaceSunken : theme.color.surface,
        borderWidth: 1,
        borderColor: theme.color.border,
      })}
    >
      <Feather name={icon} size={19} color={theme.color.text} />
      {badge ? (
        <View
          style={{ position: 'absolute', top: 9, right: 10, width: 9, height: 9, borderRadius: 5, backgroundColor: theme.color.danger }}
        />
      ) : null}
    </Pressable>
  );
}
