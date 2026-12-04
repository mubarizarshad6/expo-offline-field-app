import { TextInput, View, type TextInputProps } from 'react-native';

import { T } from '@/components/ui';
import { fonts, useTheme } from '@/theme';

export function Field({ label, error, hint, style, ...props }: TextInputProps & { label: string; error?: string; hint?: string }) {
  const theme = useTheme();
  return (
    <View style={{ gap: theme.space(1.5) }}>
      <T variant="bodyStrong">{label}</T>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={theme.color.textFaint}
        style={[
          {
            minHeight: 50,
            borderRadius: theme.radius.md,
            borderWidth: 1.5,
            borderColor: error ? theme.color.danger : theme.color.border,
            backgroundColor: theme.color.surface,
            paddingHorizontal: theme.space(3.5),
            paddingVertical: theme.space(3),
            fontFamily: fonts.regular,
            fontSize: 16,
            color: theme.color.text,
          },
          props.multiline ? { minHeight: 96, textAlignVertical: 'top' } : null,
          style,
        ]}
        {...props}
      />
      {error ? (
        <T variant="small" tone="danger">
          {error}
        </T>
      ) : hint ? (
        <T variant="small" tone="muted">
          {hint}
        </T>
      ) : null}
    </View>
  );
}

export function FormSection({
  title,
  detail,
  children,
  error,
}: {
  title: string;
  detail?: string;
  children: React.ReactNode;
  error?: string;
}) {
  const theme = useTheme();
  return (
    <View style={{ gap: theme.space(2) }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <T variant="heading">{title}</T>
        {detail ? (
          <T variant="small" tone="muted">
            {detail}
          </T>
        ) : null}
      </View>
      {children}
      {error ? (
        <T variant="small" tone="danger">
          {error}
        </T>
      ) : null}
    </View>
  );
}
