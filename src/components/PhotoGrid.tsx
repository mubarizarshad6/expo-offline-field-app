import { Feather } from '@expo/vector-icons';
import { Image, Pressable, View } from 'react-native';

import type { PhotoRecord } from '@/domain/types';
import { useTheme } from '@/theme';

import { T } from './ui';

const SIZE = 96;

export function PhotoGrid({
  photos,
  limit,
  onAdd,
  onRemove,
  busy,
}: {
  photos: PhotoRecord[];
  limit: number;
  onAdd?: () => void;
  onRemove?: (photo: PhotoRecord) => void;
  busy?: boolean;
}) {
  const theme = useTheme();
  const full = photos.length >= limit;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.space(2) }}>
      {photos.map((photo, index) => (
        <View key={photo.id} style={{ width: SIZE, height: SIZE }}>
          <Image
            source={{ uri: photo.localUri }}
            accessibilityLabel={`Photo ${index + 1}`}
            style={{ width: SIZE, height: SIZE, borderRadius: theme.radius.sm, backgroundColor: theme.color.surfaceSunken }}
          />
          {onRemove ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Remove photo ${index + 1}`}
              onPress={() => onRemove(photo)}
              hitSlop={6}
              style={{
                position: 'absolute',
                top: 4,
                right: 4,
                width: 26,
                height: 26,
                borderRadius: 13,
                backgroundColor: 'rgba(20,33,43,0.78)',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Feather name="x" size={15} color="#fff" />
            </Pressable>
          ) : null}
        </View>
      ))}
      {onAdd && !full ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Add photo"
          disabled={busy}
          onPress={onAdd}
          style={({ pressed }) => ({
            width: SIZE,
            height: SIZE,
            borderRadius: theme.radius.sm,
            borderWidth: 1.5,
            borderStyle: 'dashed',
            borderColor: theme.color.textFaint,
            alignItems: 'center',
            justifyContent: 'center',
            gap: 4,
            backgroundColor: pressed ? theme.color.surfaceSunken : 'transparent',
          })}
        >
          <Feather name="camera" size={22} color={theme.color.textMuted} />
          <T variant="caption" tone="muted">
            {busy ? 'Saving' : 'Add photo'}
          </T>
        </Pressable>
      ) : null}
    </View>
  );
}
