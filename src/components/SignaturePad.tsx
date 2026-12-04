import { useRef, useState } from 'react';
import { Pressable, View, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { useTheme } from '@/theme';

import { T } from './ui';

export const SIGNATURE_BOX = { width: 300, height: 120 };

/** Scales raw strokes into the fixed 300x120 box the server stores, at one decimal. */
export function normalizeStrokes(strokes: { x: number; y: number }[][], width: number, height: number): string {
  if (width <= 0 || height <= 0) return '';
  const sx = SIGNATURE_BOX.width / width;
  const sy = SIGNATURE_BOX.height / height;
  const r = (n: number) => Math.round(n * 10) / 10;
  return strokes
    .filter((s) => s.length > 0)
    .map((s) => s.map((p, i) => `${i === 0 ? 'M' : 'L'}${r(p.x * sx)} ${r(p.y * sy)}`).join(' '))
    .join(' ');
}

export function SignaturePad({ value, onChange, error }: { value: string; onChange: (path: string) => void; error?: string }) {
  const theme = useTheme();
  const size = useRef({ width: 0, height: 0 });
  const strokes = useRef<{ x: number; y: number }[][]>([]);
  const [live, setLive] = useState('');

  const commit = () => onChange(normalizeStrokes(strokes.current, size.current.width, size.current.height));

  const point = (e: GestureResponderEvent) => ({ x: e.nativeEvent.locationX, y: e.nativeEvent.locationY });
  const redraw = () => setLive(normalizeStrokes(strokes.current, size.current.width, size.current.height));

  const clear = () => {
    strokes.current = [];
    setLive('');
    onChange('');
  };

  const shown = live || value;
  return (
    <View style={{ gap: theme.space(2) }}>
      <View
        accessibilityLabel="Signature area. Ask the customer to sign with a finger."
        onLayout={(e: LayoutChangeEvent) => {
          size.current = e.nativeEvent.layout;
        }}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        // Keep the gesture: a scroll view must not steal a signature halfway through.
        onResponderTerminationRequest={() => false}
        onResponderGrant={(e) => {
          strokes.current.push([point(e)]);
          redraw();
        }}
        onResponderMove={(e) => {
          strokes.current.at(-1)?.push(point(e));
          redraw();
        }}
        onResponderRelease={commit}
        style={{
          height: 150,
          borderRadius: theme.radius.md,
          borderWidth: 1.5,
          borderStyle: shown ? 'solid' : 'dashed',
          borderColor: error ? theme.color.danger : theme.color.border,
          backgroundColor: theme.color.surface,
          overflow: 'hidden',
        }}
      >
        <Svg
          width="100%"
          height="100%"
          viewBox={`0 0 ${SIGNATURE_BOX.width} ${SIGNATURE_BOX.height}`}
          preserveAspectRatio="none"
          pointerEvents="none"
        >
          <Path d={shown} stroke={theme.color.text} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </Svg>
        {!shown ? (
          <View
            pointerEvents="none"
            style={{
              position: 'absolute',
              left: 16,
              right: 16,
              bottom: 18,
              borderTopWidth: 1,
              borderColor: theme.color.border,
              paddingTop: 6,
            }}
          >
            <T variant="small" tone="muted">
              Customer signs here
            </T>
          </View>
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        {error ? (
          <T variant="small" tone="danger">
            {error}
          </T>
        ) : (
          <View />
        )}
        {shown ? (
          <Pressable accessibilityRole="button" onPress={clear} hitSlop={10}>
            <T variant="bodyStrong" tone="muted" style={{ textDecorationLine: 'underline' }}>
              Clear signature
            </T>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}
