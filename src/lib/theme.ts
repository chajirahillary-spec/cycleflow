/**
 * Cycleflow Theme Engine
 * Generates controlled, accessible color variants from organization branding colors.
 */

export interface ThemePalette {
  primary: string;
  primaryHover: string;
  primaryActive: string;
  primarySoft: string;
  primaryBorder: string;
  primaryText: string;
  primaryContrastText: string; // text on primary background (white or dark)
  secondary: string;
  secondaryHover: string;
  secondarySoft: string;
  secondaryText: string;
  accent: string;
  accentHover: string;
  accentSoft: string;
  accentText: string;
  success: string;
  successSoft: string;
  successText: string;
  warning: string;
  warningSoft: string;
  warningText: string;
  danger: string;
  dangerSoft: string;
  dangerText: string;
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  let clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    clean = clean.split('').map((c) => c + c).join('');
  }
  if (clean.length !== 6) {
    return { r: 8, g: 127, b: 91 }; // fallback default emerald
  }
  const num = parseInt(clean, 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (val: number) => Math.max(0, Math.min(255, Math.round(val)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((x) => x.toString(16).padStart(2, '0'))
      .join('')
  );
}

function adjustBrightness(hex: string, percent: number): string {
  const { r, g, b } = hexToRgb(hex);
  const factor = 1 + percent / 100;
  return rgbToHex(r * factor, g * factor, b * factor);
}

function getLuminance(r: number, g: number, b: number): number {
  const a = [r, g, b].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return a[0] * 0.2126 + a[1] * 0.7152 + a[2] * 0.0722;
}

export function generateThemeVariants(
  primaryHex: string = '#087F5B',
  secondaryHex: string = '#174A3A',
  accentHex: string = '#10B981'
): ThemePalette {
  const pRgb = hexToRgb(primaryHex);
  const sRgb = hexToRgb(secondaryHex);
  const aRgb = hexToRgb(accentHex);

  const pLum = getLuminance(pRgb.r, pRgb.g, pRgb.b);
  const primaryContrastText = pLum > 0.4 ? '#1C1917' : '#FFFFFF';

  return {
    primary: primaryHex,
    primaryHover: adjustBrightness(primaryHex, -14),
    primaryActive: adjustBrightness(primaryHex, -24),
    primarySoft: `rgba(${pRgb.r}, ${pRgb.g}, ${pRgb.b}, 0.08)`,
    primaryBorder: `rgba(${pRgb.r}, ${pRgb.g}, ${pRgb.b}, 0.22)`,
    primaryText: primaryHex,
    primaryContrastText,

    secondary: secondaryHex,
    secondaryHover: adjustBrightness(secondaryHex, -10),
    secondarySoft: `rgba(${sRgb.r}, ${sRgb.g}, ${sRgb.b}, 0.08)`,
    secondaryText: secondaryHex,

    accent: accentHex,
    accentHover: adjustBrightness(accentHex, -12),
    accentSoft: `rgba(${aRgb.r}, ${aRgb.g}, ${aRgb.b}, 0.12)`,
    accentText: accentHex,

    // Controlled semantic status tokens
    success: '#10B981',
    successSoft: '#ECFDF5',
    successText: '#065F46',

    warning: '#F59E0B',
    warningSoft: '#FFFBEB',
    warningText: '#92400E',

    danger: '#EF4444',
    dangerSoft: '#FEF2F2',
    dangerText: '#991B1B',
  };
}
