import { useColorScheme } from 'react-native';

/**
 * Field-utility palette: cool, high-contrast surfaces readable in direct sun,
 * with hi-vis yellow reserved for one meaning: work that is saved on the phone
 * and still on its way to the office.
 */
const palette = {
  cloud: '#EEF1F4',
  white: '#FFFFFF',
  slate900: '#14212B',
  slate700: '#2E3D49',
  slate500: '#5E6B75',
  slate300: '#AEB8C1',
  slate200: '#D5DCE2',
  slate100: '#E4E9ED',
  night: '#0E161C',
  night800: '#16212A',
  night700: '#1F2C36',
  night600: '#2B3A46',
  hiVis: '#F5C400',
  hiVisSoft: '#FFF4C2',
  hiVisInk: '#5C4A00',
  green: '#1F8A5B',
  greenSoft: '#DDF2E7',
  red: '#C2412D',
  redSoft: '#FBE3DE',
  blue: '#2563A8',
  blueSoft: '#DFEAF6',
};

export const fonts = {
  regular: 'Barlow_400Regular',
  medium: 'Barlow_500Medium',
  semibold: 'Barlow_600SemiBold',
  bold: 'Barlow_700Bold',
};

export interface Theme {
  dark: boolean;
  color: {
    background: string;
    surface: string;
    surfaceSunken: string;
    border: string;
    text: string;
    textMuted: string;
    textFaint: string;
    primary: string;
    onPrimary: string;
    rail: string;
    pending: string;
    pendingSoft: string;
    onPending: string;
    success: string;
    successSoft: string;
    danger: string;
    dangerSoft: string;
    info: string;
    infoSoft: string;
  };
  space: (n: number) => number;
  radius: { sm: number; md: number; lg: number; pill: number };
  type: {
    display: TextStyleSpec;
    title: TextStyleSpec;
    heading: TextStyleSpec;
    body: TextStyleSpec;
    bodyStrong: TextStyleSpec;
    small: TextStyleSpec;
    caption: TextStyleSpec;
  };
}

interface TextStyleSpec {
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
  letterSpacing?: number;
}

// Modular scale (ratio ~1.2) on a 16px body.
const type: Theme['type'] = {
  display: { fontFamily: fonts.bold, fontSize: 34, lineHeight: 38, letterSpacing: -0.6 },
  title: { fontFamily: fonts.semibold, fontSize: 23, lineHeight: 28, letterSpacing: -0.2 },
  heading: { fontFamily: fonts.semibold, fontSize: 18, lineHeight: 23 },
  body: { fontFamily: fonts.regular, fontSize: 16, lineHeight: 23 },
  bodyStrong: { fontFamily: fonts.medium, fontSize: 16, lineHeight: 22 },
  small: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 19 },
  caption: { fontFamily: fonts.medium, fontSize: 12.5, lineHeight: 16 },
};

const shared = {
  space: (n: number) => n * 4,
  radius: { sm: 8, md: 12, lg: 16, pill: 999 },
  type,
};

export const lightTheme: Theme = {
  dark: false,
  ...shared,
  color: {
    background: palette.cloud,
    surface: palette.white,
    surfaceSunken: palette.slate100,
    border: palette.slate200,
    text: palette.slate900,
    textMuted: palette.slate500,
    textFaint: palette.slate300,
    primary: palette.slate900,
    onPrimary: palette.white,
    rail: palette.slate200,
    pending: palette.hiVis,
    pendingSoft: palette.hiVisSoft,
    onPending: palette.hiVisInk,
    success: palette.green,
    successSoft: palette.greenSoft,
    danger: palette.red,
    dangerSoft: palette.redSoft,
    info: palette.blue,
    infoSoft: palette.blueSoft,
  },
};

export const darkTheme: Theme = {
  dark: true,
  ...shared,
  color: {
    background: palette.night,
    surface: palette.night800,
    surfaceSunken: palette.night700,
    border: palette.night600,
    text: '#E8EEF2',
    textMuted: '#9AA8B3',
    textFaint: '#5B6B77',
    primary: '#E8EEF2',
    onPrimary: palette.night,
    rail: palette.night600,
    pending: palette.hiVis,
    pendingSoft: '#3A3210',
    onPending: '#FFE27A',
    success: '#4CC38A',
    successSoft: '#123526',
    danger: '#F07A66',
    dangerSoft: '#3D1A14',
    info: '#7DB2EC',
    infoSoft: '#16304D',
  },
};

export function useTheme(): Theme {
  return useColorScheme() === 'dark' ? darkTheme : lightTheme;
}
