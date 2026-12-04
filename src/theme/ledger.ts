export const ledgerColors = {
  bg: '#08090f',
  surface: '#11141f',
  surface2: '#1b1f29',
  surface3: '#242628',
  border: '#2d3039',
  borderLight: '#41434a',
  accent: '#ffd166',
  accentDim: 'rgba(255,209,102,0.14)',
  accentHot: '#ffb020',
  accentCream: '#fff7e4',
  success: '#20c875',
  successDim: 'rgba(32,200,117,0.14)',
  danger: '#ef4444',
  dangerDim: 'rgba(239,68,68,0.14)',
  warning: '#ffb020',
  text1: '#f7f3e3',
  text2: '#c8c7c0',
  text3: '#999ba3',
  info: '#60a5fa',
  infoDim: 'rgba(96,165,250,0.14)',
} as const;

export const ledgerRadius = {
  control: 12,
  card: 18,
  sheet: 24,
  pill: 999,
} as const;

export const ledgerSpacing = {
  xxs: 4,
  xs: 8,
  sm: 12,
  md: 16,
  lg: 20,
  xl: 24,
  xxl: 32,
} as const;

export const ledgerTypography = {
  display: 34,
  pageTitle: 26,
  sectionTitle: 16,
  body: 14,
  secondary: 12,
  caption: 11,
} as const;

export const ledgerBreakpoints = {
  tablet: 768,
  desktop: 1024,
} as const;

export const ledgerTabularStyle = {
  fontVariant: ['tabular-nums'] as ('tabular-nums')[],
};

export function isDesktopLayout(width: number, platformOs: string): boolean {
  return platformOs === 'web' && width >= ledgerBreakpoints.desktop;
}

export function getResponsiveLayout(width: number, platformOs: string) {
  return {
    isDesktopWeb: isDesktopLayout(width, platformOs),
    isTablet: width >= ledgerBreakpoints.tablet && width < ledgerBreakpoints.desktop,
  };
}

export type LedgerTransactionType = 'CASH_IN' | 'CASH_OUT' | 'E_LOAD' | 'TV_LOAD' | 'DEBT_PAYMENT';

export function getTransactionTypeTheme(type: LedgerTransactionType) {
  switch (type) {
    case 'CASH_IN':
      return {
        label: 'Cash In',
        text: ledgerColors.info,
        bg: ledgerColors.infoDim,
        border: 'rgba(96,165,250,0.24)',
      };
    case 'CASH_OUT':
      return {
        label: 'Cash Out',
        text: ledgerColors.success,
        bg: ledgerColors.successDim,
        border: 'rgba(32,200,117,0.24)',
      };
    case 'E_LOAD':
      return {
        label: 'E-Load',
        text: ledgerColors.accent,
        bg: ledgerColors.accentDim,
        border: 'rgba(255,209,102,0.24)',
      };
    case 'TV_LOAD':
      return {
        label: 'TV Load',
        text: '#73b8c5',
        bg: 'rgba(115,184,197,0.14)',
        border: 'rgba(115,184,197,0.24)',
      };
    case 'DEBT_PAYMENT':
      return {
        label: 'Debt Pay',
        text: ledgerColors.warning,
        bg: 'rgba(255,176,32,0.14)',
        border: 'rgba(255,176,32,0.24)',
      };
  }
}

export const ledgerElevation = {
  card: { boxShadow: '0 8px 24px rgba(0,0,0,0.24)' },
  accent: { boxShadow: '0 8px 28px rgba(255,176,32,0.14)' },
} as const;
