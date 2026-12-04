import type { ReactNode } from 'react';
import { Platform, Text, View, useWindowDimensions } from 'react-native';
import { isDesktopLayout, ledgerColors as C, ledgerTabularStyle, ledgerTypography as T } from '@/theme/ledger';

type LedgerMetricCardProps = {
  icon: ReactNode;
  label: string;
  value: number;
  color: string;
};

export function LedgerMetricCard({ icon, label, value, color }: LedgerMetricCardProps) {
  const { width: viewportWidth } = useWindowDimensions();
  const isDesktopWeb = isDesktopLayout(viewportWidth, Platform.OS);

  return (
    <View
      style={{
        width: isDesktopWeb ? '23.5%' : '48%',
        flexGrow: isDesktopWeb ? 0 : 1,
        flexShrink: 0,
        minHeight: 80,
        alignItems: 'flex-start',
        backgroundColor: 'rgba(8,9,15,0.42)',
        borderRadius: 12,
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.06)',
        paddingHorizontal: 12,
        paddingVertical: 12,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginBottom: 7, width: '100%' }}>
        {icon}
        <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.82} style={{ flexShrink: 1, color: C.text3, fontSize: T.caption, letterSpacing: 0.9, textTransform: 'uppercase', fontWeight: '700' }}>
          {label}
        </Text>
      </View>
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={{ color, fontSize: T.sectionTitle, fontWeight: '800', ...ledgerTabularStyle }}>
        ₱{value.toLocaleString('en-US', { maximumFractionDigits: 0 })}
      </Text>
    </View>
  );
}
