import {
  getResponsiveLayout,
  getTransactionTypeTheme,
  isDesktopLayout,
  ledgerBreakpoints,
  ledgerColors,
  ledgerElevation,
  ledgerRadius,
  ledgerSpacing,
  ledgerTypography,
} from '../src/theme/ledger';

describe('TrackApp premium design tokens', () => {
  it('keeps the dark obsidian and high-contrast gold palette available', () => {
    expect(ledgerColors.bg).toBe('#08090f');
    expect(ledgerColors.surface).toBe('#11141f');
    expect(ledgerColors.accent).toBe('#ffd166');
    expect(ledgerColors.text1).toBe('#f7f3e3');
    expect(ledgerColors.danger).toBe('#ef4444');
    expect(ledgerColors.success).toBe('#20c875');
  });

  it('provides a consistent, ascending spacing scale', () => {
    const values = Object.values(ledgerSpacing);
    expect(values.every((value) => Number.isFinite(value) && value > 0)).toBe(true);
    expect(values).toEqual([...values].sort((a, b) => a - b));
  });

  it('defines reusable radius, typography, and elevation tokens with readable mobile floor', () => {
    expect(ledgerRadius.control).toBeGreaterThan(0);
    expect(ledgerRadius.card).toBeGreaterThanOrEqual(ledgerRadius.control);
    expect(ledgerTypography.display).toBeGreaterThan(ledgerTypography.body);
    expect(ledgerTypography.caption).toBeGreaterThanOrEqual(11);
    expect(ledgerElevation.accent.boxShadow).toContain('rgba(255,176,32');
  });

  it('computes consistent responsive breakpoints across platforms', () => {
    expect(isDesktopLayout(ledgerBreakpoints.desktop, 'web')).toBe(true);
    expect(isDesktopLayout(ledgerBreakpoints.desktop - 1, 'web')).toBe(false);
    expect(isDesktopLayout(1440, 'ios')).toBe(false);
    expect(getResponsiveLayout(800, 'android')).toEqual({
      isDesktopWeb: false,
      isTablet: true,
    });
  });

  it('provides unified semantic transaction type themes', () => {
    const cashOut = getTransactionTypeTheme('CASH_OUT');
    const cashIn = getTransactionTypeTheme('CASH_IN');
    expect(cashOut.label).toBe('Cash Out');
    expect(cashOut.text).toBe(ledgerColors.success);
    expect(cashIn.text).toBe(ledgerColors.info);
  });
});
