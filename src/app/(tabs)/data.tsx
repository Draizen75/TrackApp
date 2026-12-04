import { useToast } from '@/components/toast';
import { GoldButton } from '@/components/gold-button';
import { BackupData, cleanErrorMessage, useDbQueries } from '@/hooks/useDbQueries';
import * as FileSystem from 'expo-file-system/legacy';
import * as DocumentPicker from 'expo-document-picker';
import * as Haptics from 'expo-haptics';
import * as Sharing from 'expo-sharing';
import {
  Check,
  ChevronRight,
  Coins,
  Database,
  FolderOpen,
  Settings,
  Share2,
  Trash2,
  TrendingUp,
  Upload,
  X
} from 'lucide-react-native';
import React, { useState, useMemo, useEffect } from 'react';
import { Alert, Keyboard, KeyboardAvoidingView, Modal, ScrollView, Text, TextInput, TouchableOpacity, View, Platform, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { isDesktopLayout, ledgerColors as C, ledgerTypography as T } from '@/theme/ledger';
import { useScreenFocus } from '@/hooks/useScreenFocus';

// ─── Obsidian & Gold Design ────────────────────────────────────────────────────
const clearZeroIfNeeded = (value: string, setter: (value: string) => void) => {
  if (/^0(\.0+)?$/.test(value.trim())) {
    setter('');
  }
};

/**
 * BOM (Byte Order Mark) for UTF-8 — tells Excel the file is UTF-8.
 */
const UTF8_BOM = '\uFEFF';

/**
 * Delimiter — using comma for broad Excel compatibility.
 * Excel auto-detects commas in most locales.
 */
const DELIM = ',';

/**
 * Safely wrap a CSV value in double-quotes, escaping any internal quotes.
 * Also trims whitespace to avoid leading/trailing space issues in Excel.
 */
function csvCell(value: string | number | null | undefined): string {
  if (value == null) return '';
  const normalized = String(value).trim();
  // Prevent spreadsheet applications from interpreting exported user content as a formula.
  const str = /^[=+\-@]/.test(normalized) ? `'${normalized}` : normalized;
  if (str === '') return '';
  // Excel requires quoting if the value contains delimiter, quotes, or newlines
  if (str.includes(DELIM) || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Format an ISO date string to an Excel-friendly format: YYYY-MM-DD HH:MM:SS
 * Excel recognizes this format natively.
 */
function formatCSVDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hours = String(d.getHours()).padStart(2, '0');
  const mins = String(d.getMinutes()).padStart(2, '0');
  const secs = String(d.getSeconds()).padStart(2, '0');
  return `${year}-${month}-${day} ${hours}:${mins}:${secs}`;
}

/**
 * Format a number with 2 decimal places for CSV (Excel-friendly).
 */
function csvNum(value: number): string {
  return value.toFixed(2);
}

/**
 * Build a CSV row from an array of values.
 */
function csvRow(...values: (string | number | null | undefined)[]): string {
  return values.map(v => csvCell(v)).join(DELIM);
}

export default function DataScreen() {
  const { showToast } = useToast();
  const isScreenFocused = useScreenFocus();
  const { width: viewportWidth } = useWindowDimensions();
  const isDesktopWeb = isDesktopLayout(viewportWidth, Platform.OS);
  const {
    useDashboardData,
    useUpdateWalletBalance,
    useResetDatabase,
    useSettings,
    useUpdateSettings,
    useExportData,
    useBackupData,
    useRestoreBackup,
    useAddWallet,
    useDeleteWallet,
    useWallets,
  } = useDbQueries();
  const { data: dashboardDataResult, isError: isDashboardError, refetch: refetchDashboard } = useDashboardData(30, isScreenFocused);
  const { data: wallets = [] } = useWallets(isScreenFocused);
  // Keep settings and wallet management available when dashboard aggregation fails.
  const { data: settings, isError: isSettingsError, refetch: refetchSettings } = useSettings(isScreenFocused);
  const { refetch: refetchExportData } = useExportData();
  const { refetch: refetchBackupData } = useBackupData();
  const updateWalletMutation = useUpdateWalletBalance();
  const addWalletMutation = useAddWallet();
  const deleteWalletMutation = useDeleteWallet();
  const resetDbMutation = useResetDatabase();
  const restoreBackupMutation = useRestoreBackup();
  const updateSettingsMutation = useUpdateSettings();

  const handleDeleteWallet = (channel: string) => {
    const label = getWalletLabel(channel);
    Alert.alert(
      "Delete Custom Wallet",
      `Are you sure you want to permanently delete the custom wallet "${label}"? This action cannot be undone.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete Wallet",
          style: "destructive",
          onPress: async () => {
            if (process.env.EXPO_OS !== 'web') {
              await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
            }
            try {
              await deleteWalletMutation.mutateAsync(channel);
              refetchDashboard();
              showToast(`Custom wallet "${label}" was successfully removed.`, 'info');
            } catch (err: any) {
              Alert.alert("Error", cleanErrorMessage(err));
            }
          }
        }
      ]
    );
  };

  const [selectedWallet, setSelectedWallet] = useState<{ channel: string; balance: number } | null>(null);
  const [newBalance, setNewBalance] = useState('');
  const [editModalVisible, setEditModalVisible] = useState(false);
  const [isEditKeyboardVisible, setIsEditKeyboardVisible] = useState(false);

  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setIsEditKeyboardVisible(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setIsEditKeyboardVisible(false));
    return () => { show.remove(); hide.remove(); };
  }, []);
  const [isExporting, setIsExporting] = useState(false);
  const [isBackupExporting, setIsBackupExporting] = useState(false);
  const [restoreModalVisible, setRestoreModalVisible] = useState(false);
  const [backupJson, setBackupJson] = useState('');

  // Backup file picker helper
  const handlePickBackupFile = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: 'application/json',
        copyToCacheDirectory: true,
      });

      if (result.canceled || !result.assets || result.assets.length === 0) {
        return;
      }

      let fileContent = '';
      const asset = result.assets[0];
      if (process.env.EXPO_OS === 'web') {
        const file = asset.file;
        if (file) {
          fileContent = await file.text();
        }
      } else {
        // Use standard fetch to read local file contents (handles file:// and content:// streams)
        const response = await fetch(asset.uri);
        fileContent = await response.text();
      }

      if (!fileContent.trim()) {
        Alert.alert("Empty File", "The selected file is empty.");
        return;
      }

      setBackupJson(fileContent);
      showToast("Backup file loaded successfully. Verify summary below and tap Restore.", "info");
    } catch (err: any) {
      Alert.alert("File Error", "Could not read the selected backup file: " + err.message);
    }
  };

  const backupPreview = useMemo(() => {
    if (!backupJson.trim()) return null;
    try {
      const parsed = JSON.parse(backupJson.trim()) as BackupData;
      if (parsed.schema !== 'trackapp.backup' || parsed.version !== 1) {
        return { valid: false, error: 'Not a supported TrackApp backup format.' };
      }
      return {
        valid: true,
        transactionsCount: parsed.transactions?.length ?? 0,
        customersCount: parsed.customers?.length ?? 0,
        walletsCount: parsed.wallets?.length ?? 0,
        settingsCount: parsed.settings ? Object.keys(parsed.settings).length : 0,
        exportedAt: parsed.exported_at ? new Date(parsed.exported_at).toLocaleDateString('en-US', {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        }) : 'Unknown date',
      };
    } catch {
      return { valid: false, error: 'Invalid JSON syntax.' };
    }
  }, [backupJson]);

  // New wallet creations states
  const [addWalletModalVisible, setAddWalletModalVisible] = useState(false);
  const [newWalletName, setNewWalletName] = useState('');
  const [newWalletBalance, setNewWalletBalance] = useState('');

  const [cashStep, setCashStep] = useState('500');
  const [cashFee, setCashFee] = useState('10');
  const [eloadThreshold, setEloadThreshold] = useState('99');
  const [eloadFeeLow, setEloadFeeLow] = useState('5');
  const [eloadFeeHigh, setEloadFeeHigh] = useState('10');
  const [tvloadFee, setTvloadFee] = useState('15');
  const [isSavingSettings, setIsSavingSettings] = useState(false);

  const handleAddWallet = async () => {
    const name = newWalletName.trim();
    const balance = parseFloat(newWalletBalance) || 0;
    if (!name) {
      Alert.alert("Input Error", "Please enter a valid wallet or bank name.");
      return;
    }
    if (isNaN(balance) || balance < 0) {
      Alert.alert("Input Error", "Please enter a valid initial balance.");
      return;
    }

    try {
      if (process.env.EXPO_OS !== 'web') {
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      }
      await addWalletMutation.mutateAsync({ channel: name, balance });
      setAddWalletModalVisible(false);
      setNewWalletName('');
      setNewWalletBalance('');
      refetchDashboard();
      showToast(`Wallet "${name}" was successfully registered.`, 'success');
    } catch (e: any) {
      Alert.alert("Error", cleanErrorMessage(e));
    }
  };

  /* eslint-disable react-hooks/set-state-in-effect */
  React.useEffect(() => {
    if (settings) {
      setCashStep(settings.cash_step_amount || '500');
      setCashFee(settings.cash_fee_per_step || '10');
      setEloadThreshold(settings.eload_threshold || '99');
      setEloadFeeLow(settings.eload_fee_low || '5');
      setEloadFeeHigh(settings.eload_fee_high || '10');
      setTvloadFee(settings.tvload_fee || '15');
    }
  }, [settings]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const handleSaveSettings = async () => {
    if (isSavingSettings) return;
    const cStep = parseFloat(cashStep);
    const cFee = parseFloat(cashFee);
    const eThresh = parseFloat(eloadThreshold);
    const eLow = parseFloat(eloadFeeLow);
    const eHigh = parseFloat(eloadFeeHigh);
    const tFee = parseFloat(tvloadFee);

    if (
      isNaN(cStep) || cStep <= 0 ||
      isNaN(cFee) || cFee < 0 ||
      isNaN(eThresh) || eThresh <= 0 ||
      isNaN(eLow) || eLow < 0 ||
      isNaN(eHigh) || eHigh < 0 ||
      isNaN(tFee) || tFee < 0
    ) {
      Alert.alert("Invalid Input", "All configuration values must be valid non-negative numbers, and threshold/step sizes must be greater than zero.");
      return;
    }

    try {
      setIsSavingSettings(true);
      if (process.env.EXPO_OS !== 'web') {
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      }
      await updateSettingsMutation.mutateAsync({
        cash_step_amount: cashStep,
        cash_fee_per_step: cashFee,
        eload_threshold: eloadThreshold,
        eload_fee_low: eloadFeeLow,
        eload_fee_high: eloadFeeHigh,
        tvload_fee: tvloadFee,
      });
      showToast("Fee rules updated successfully!", "success");
    } catch (err: any) {
      Alert.alert("Error", cleanErrorMessage(err));
    } finally {
      setIsSavingSettings(false);
    }
  };

  const getWalletLabel = (channel: string) => {
    const upper = channel.toUpperCase();
    const defaultNames: Record<string, string> = {
      GCASH: 'GCash Float',
      MAYA: 'Maya Float',
      MAYA_BUSINESS: 'Maya Business Float',
      MARIBANK: 'MariBank Float',
      PHYSICAL_CASH: 'Physical Cash Box',
    };
    if (defaultNames[upper]) return defaultNames[upper];
    return (channel.length <= 4 ? channel.toUpperCase() : (channel.charAt(0).toUpperCase() + channel.slice(1))) + ' Float';
  };

  const getWalletAccentColor = (channel: string) => {
    const upper = channel.toUpperCase();
    const defaultAccents: Record<string, string> = {
      GCASH: '#2b5cbf',
      MAYA: '#22c55e',
      MAYA_BUSINESS: '#eab308',
      MARIBANK: '#06b6d4',
      PHYSICAL_CASH: '#d97706',
    };
    if (defaultAccents[upper]) return defaultAccents[upper];

    const customPalette = [
      '#a855f7', // Violet
      '#ef4444', // Crimson/Red
      '#06b6d4', // Cyan
      '#ec4899', // Pink
      '#6366f1', // Indigo
      '#f97316', // Orange-Red
      '#14b8a6', // Teal-Mint
      '#10b981', // Emerald
      '#84cc16', // Lime
      '#c026d3', // Magenta
    ];

    let hash = 0;
    for (let i = 0; i < upper.length; i++) {
      hash = upper.charCodeAt(i) + ((hash << 5) - hash);
    }
    const idx = Math.abs(hash) % customPalette.length;
    return customPalette[idx];
  };

  const handleOpenEditModal = (wallet: { channel: string; balance: number }) => {
    setSelectedWallet(wallet);
    setNewBalance(wallet.balance.toString());
    setEditModalVisible(true);
  };

  const handleSaveBalance = async () => {
    if (!selectedWallet || updateWalletMutation.isPending) return;
    const val = parseFloat(newBalance);
    if (isNaN(val) || val < 0) {
      Alert.alert("Input Error", "Please enter a valid non-negative float balance.");
      return;
    }

    try {
      if (process.env.EXPO_OS !== 'web') {
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      }
      await updateWalletMutation.mutateAsync({
        channel: selectedWallet.channel,
        balance: val,
      });
      const lbl = getWalletLabel(selectedWallet.channel);
      setEditModalVisible(false);
      setSelectedWallet(null);
      refetchDashboard();
      showToast(`Float balance for "${lbl}" overridden.`, 'success');
    } catch (e: any) {
      Alert.alert("Error", cleanErrorMessage(e));
    }
  };

  const handleExportCSV = async () => {
    if (isExporting) return;
    try {
      setIsExporting(true);
      if (process.env.EXPO_OS !== 'web') {
        await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      }

      const result = await refetchExportData();
      const exportData = result.data;
      if (!exportData) {
        Alert.alert("Export Failed", "Could not retrieve data for export.");
        return;
      }

      const { transactions, debtors } = exportData;

      // ── Build an Excel-optimized CSV with BOM, sections, and grand totals ──

      const lines: string[] = [];

      // ── UTF-8 BOM so Excel detects encoding ──
      lines.push(UTF8_BOM);

      // ═══════════════════════════════════════════════════════════════════════
      //  REPORT HEADER
      // ═══════════════════════════════════════════════════════════════════════
      const exportDate = new Date().toISOString().split('T')[0];
      lines.push(csvRow('SHOP LEDGER REPORT', exportDate));
      lines.push(csvRow('Generated by', 'TrackApp'));
      lines.push('');

      // ═══════════════════════════════════════════════════════════════════════
      //  SECTION 1 — ACTIVE DEBTORS SUMMARY
      // ═══════════════════════════════════════════════════════════════════════
      lines.push(csvRow('SECTION 1: ACTIVE DEBTORS SUMMARY'));
      lines.push(csvRow(
        '#',
        'Customer Name',
        'Phone',
        'Outstanding Balance',
        'Oldest Debt Date',
        'Days Overdue',
        'Status',
      ));

      if (debtors.length === 0) {
        lines.push(csvRow('(No active outstanding debts)'));
      } else {
        const totalBalance = debtors.reduce((sum, d) => sum + d.balance, 0);
        debtors.forEach((d, i) => {
          const daysOverdue = d.oldest_debt_date
            ? Math.floor(Math.abs(new Date().getTime() - new Date(d.oldest_debt_date).getTime()) / (1000 * 60 * 60 * 24))
            : 0;
          const status = daysOverdue >= 14 ? 'CRITICAL' : daysOverdue >= 7 ? 'WARNING' : 'OK';
          lines.push(csvRow(
            i + 1,
            d.name,
            d.phone || '',
            csvNum(d.balance),
            formatCSVDate(d.oldest_debt_date),
            daysOverdue,
            status,
          ));
        });
        // Grand total row
        lines.push(csvRow('', '', 'TOTAL OUTSTANDING', csvNum(totalBalance), '', '', ''));
      }
      lines.push('');

      // ═══════════════════════════════════════════════════════════════════════
      //  SECTION 2 — TRANSACTION LEDGER
      // ═══════════════════════════════════════════════════════════════════════
      lines.push(csvRow('SECTION 2: TRANSACTION LEDGER'));
      lines.push(csvRow(
        '#',
        'Date/Time',
        'Type',
        'Category',
        'Principal (₱)',
        'Fee (₱)',
        'Total (₱)',
        'Wallet Channel',
        'Customer',
        'Is Debt',
        'Deduct Fee',
      ));

      if (transactions.length === 0) {
        lines.push(csvRow('(No transactions recorded)'));
      } else {
        let grandPrincipal = 0;
        let grandFees = 0;
        let grandTotal = 0;

        transactions.forEach((tx, i) => {
          const total = tx.amount + tx.fee;
          grandPrincipal += tx.amount;
          grandFees += tx.fee;
          grandTotal += total;

          const category = tx.type === 'DEBT_PAYMENT'
            ? 'Debt Payment'
            : tx.is_debt
              ? 'On Credit (Debt)'
              : 'Cash Transaction';

          lines.push(csvRow(
            i + 1,
            formatCSVDate(tx.created_at),
            tx.type,
            category,
            csvNum(tx.amount),
            csvNum(tx.fee),
            csvNum(total),
            tx.channel,
            tx.customer_name || '',
            tx.is_debt ? 'Yes' : 'No',
            tx.deduct_fee ? 'Yes' : 'No',
          ));
        });

        // Grand totals row
        lines.push(csvRow(
          '',
          '',
          'GRAND TOTALS',
          '',
          csvNum(grandPrincipal),
          csvNum(grandFees),
          csvNum(grandTotal),
          '',
          '',
          '',
          '',
        ));
      }
      lines.push('');

      // ═══════════════════════════════════════════════════════════════════════
      //  SECTION 3 — FINANCIAL SUMMARY (computed from data)
      // ═══════════════════════════════════════════════════════════════════════
      const totalFees = transactions.reduce((s, t) => s + t.fee, 0);
      const totalDebtOutstanding = debtors.reduce((s, d) => s + d.balance, 0);

      lines.push(csvRow('SECTION 3: FINANCIAL SUMMARY'));
      lines.push(csvRow('Metric', 'Value'));
      lines.push(csvRow('Total Earnings (Fees)', csvNum(totalFees)));
      lines.push(csvRow('Total Outstanding Debt', csvNum(totalDebtOutstanding)));
      lines.push(csvRow('Total Transactions', transactions.length));
      lines.push(csvRow('Active Debtors', debtors.length));
      lines.push('');

      // ── Footer ──
      lines.push(csvRow('--- End of Report ---'));

      const csvString = lines.join('\n');
      const filename = `shop_ledger_export_${new Date().toISOString().split('T')[0]}.csv`;

      if (process.env.EXPO_OS === 'web') {
        const blob = new Blob([csvString], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.setAttribute('download', filename);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
        showToast("CSV exported successfully!", "success");
      } else {
        if (process.env.EXPO_OS === 'android') {
          try {
            const permissions = await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync();
            if (permissions.granted) {
              const fileUri = await FileSystem.StorageAccessFramework.createFileAsync(
                permissions.directoryUri,
                filename,
                'text/csv'
              );
              await FileSystem.writeAsStringAsync(fileUri, csvString, {
                encoding: FileSystem.EncodingType.UTF8,
              });
              await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
              showToast("CSV saved to selected folder successfully!", "success");
              return;
            }
          } catch {
            // fallback to sharing sheet below
          }
        }

        const fileUri = FileSystem.documentDirectory + filename;
        await FileSystem.writeAsStringAsync(fileUri, csvString, {
          encoding: FileSystem.EncodingType.UTF8,
        });
        if (await Sharing.isAvailableAsync()) {
          await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          await Sharing.shareAsync(fileUri, {
            mimeType: 'text/csv',
            dialogTitle: 'Save CSV Ledger',
            UTI: 'public.comma-separated-values-text'
          });
        } else {
          Alert.alert("Saved Locally", `CSV exported to:\n${fileUri}`);
        }
      }
    } catch (e: any) {
      Alert.alert("Export Failed", e.message || "An error occurred during CSV export.");
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportBackup = async () => {
    if (isBackupExporting) return;
    try {
      setIsBackupExporting(true);
      if (process.env.EXPO_OS !== 'web') {
        await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      }

      const result = await refetchBackupData();
      const backupData = result.data;
      if (!backupData) {
        Alert.alert("Backup Failed", "Could not retrieve data for backup.");
        return;
      }

      const jsonString = JSON.stringify(backupData, null, 2);
      const filename = `trackapp_backup_${new Date().toISOString().split('T')[0]}.json`;

      if (process.env.EXPO_OS === 'web') {
        const blob = new Blob([jsonString], { type: 'application/json;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.setAttribute('download', filename);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
        showToast("JSON backup exported successfully!", "success");
      } else {
        if (process.env.EXPO_OS === 'android') {
          try {
            const permissions = await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync();
            if (permissions.granted) {
              const fileUri = await FileSystem.StorageAccessFramework.createFileAsync(
                permissions.directoryUri,
                filename,
                'application/json'
              );
              await FileSystem.writeAsStringAsync(fileUri, jsonString, {
                encoding: FileSystem.EncodingType.UTF8,
              });
              await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
              showToast("JSON backup saved to selected folder successfully!", "success");
              return;
            }
          } catch {
            // fallback to sharing sheet below
          }
        }

        const fileUri = FileSystem.documentDirectory + filename;
        await FileSystem.writeAsStringAsync(fileUri, jsonString, {
          encoding: FileSystem.EncodingType.UTF8,
        });
        if (await Sharing.isAvailableAsync()) {
          await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          await Sharing.shareAsync(fileUri, {
            mimeType: 'application/json',
            dialogTitle: 'Save JSON Backup',
            UTI: 'public.json'
          });
        } else {
          Alert.alert("Saved Locally", `JSON backup exported to:\n${fileUri}`);
        }
      }
    } catch (e: any) {
      Alert.alert("Backup Failed", e.message || "An error occurred during JSON backup export.");
    } finally {
      setIsBackupExporting(false);
    }
  };

  const handleRestoreBackup = () => {
    let parsed: BackupData;
    try {
      parsed = JSON.parse(backupJson.trim()) as BackupData;
    } catch {
      Alert.alert("Invalid Backup", "Paste the full JSON backup content before restoring.");
      return;
    }

    Alert.alert(
      "Restore Backup?",
      "This will replace all current customers, transactions, wallets, and settings with the pasted backup.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Restore",
          style: "destructive",
          onPress: async () => {
            try {
              if (process.env.EXPO_OS !== 'web') {
                await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
              }
              await restoreBackupMutation.mutateAsync(parsed);
              setBackupJson('');
              setRestoreModalVisible(false);
              refetchDashboard();
              showToast("Backup restored successfully.", "success");
            } catch (err: any) {
              Alert.alert("Restore Failed", cleanErrorMessage(err));
            }
          },
        },
      ]
    );
  };

  const handleResetDatabase = () => {
    Alert.alert(
      "☢️ SYSTEM DATABASE RESET",
      "WARNING: This will permanently delete ALL transactions and customer debt records. Wallet floats will be reset to ₱0.00. This CANNOT be undone.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Yes, Reset Everything",
          style: "destructive",
          onPress: () => {
            Alert.alert(
              "CONFIRM ACTION",
              "Are you ABSOLUTELY sure? This action cannot be undone and will permanently wipe all database data.",
              [
                { text: "Cancel", style: "cancel" },
                {
                  text: "Reset DB",
                  style: "destructive",
                  onPress: async () => {
                    if (process.env.EXPO_OS !== 'web') {
                      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
                    }
                    try {
                      await resetDbMutation.mutateAsync();
                      refetchDashboard();
                      showToast("Database ledger has been reset successfully.", "info");
                    } catch (err: any) {
                      Alert.alert("Error", cleanErrorMessage(err));
                    }
                  }
                }
              ]
            );
          }
        }
      ]
    );
  };



  const CARD_STYLE = {
    backgroundColor: C.surface,
    borderRadius: 24,
    padding: 20,
    borderWidth: 1,
    borderColor: C.border,
    marginBottom: 20,
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={['top']}>
      <ScrollView
        style={{ flex: 1 }}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ width: '100%', maxWidth: isDesktopWeb ? 1120 : undefined, alignSelf: 'center', paddingHorizontal: isDesktopWeb ? 32 : 16, paddingTop: isDesktopWeb ? 28 : 16, paddingBottom: isDesktopWeb ? 48 : 88 }}
      >
        {isSettingsError && (
          <TouchableOpacity onPress={() => refetchSettings()} accessibilityRole="button" accessibilityLabel="Retry loading fee settings" style={{ backgroundColor: C.dangerDim, borderRadius: 12, padding: 12, marginBottom: 12 }}>
            <Text style={{ color: C.danger, fontSize: 12, textAlign: 'center', fontWeight: '700' }}>Could not refresh fee settings. Showing the last available values. Tap to retry.</Text>
          </TouchableOpacity>
        )}
        {isDashboardError && (
          <TouchableOpacity onPress={() => refetchDashboard()} accessibilityRole="button" accessibilityLabel="Retry refreshing ledger status" style={{ backgroundColor: C.dangerDim, borderRadius: 12, padding: 12, marginBottom: 12 }}>
            <Text style={{ color: C.danger, fontSize: 12, textAlign: 'center', fontWeight: '700' }}>Could not refresh ledger status. Showing the last available results. Tap to retry.</Text>
          </TouchableOpacity>
        )}

        {/* Database Stats Card */}
        <View style={CARD_STYLE}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, borderBottomWidth: 1, borderColor: C.border, paddingBottom: 14 }}>
            <Database size={18} color={C.accent} />
            <Text style={{ color: C.text1, fontSize: 14, fontWeight: '700' }}>Ledger Status</Text>
          </View>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingTop: 16 }}>
            <View style={{ alignItems: 'center', flex: 1 }}>
              <Text style={{ color: C.text3, fontSize: T.caption, fontWeight: '700', letterSpacing: 0.8, textTransform: 'uppercase', marginBottom: 6 }}>Transactions</Text>
              <Text style={{ color: C.text1, fontSize: 16, fontWeight: '900' }}>{dashboardDataResult ? dashboardDataResult.transactionCount : '—'}</Text>
            </View>
            <View style={{ alignItems: 'center', flex: 1, borderLeftWidth: 1, borderRightWidth: 1, borderColor: C.border }}>
              <Text style={{ color: C.text3, fontSize: T.caption, fontWeight: '700', letterSpacing: 0.8, textTransform: 'uppercase', marginBottom: 6 }}>Wallets</Text>
              <Text style={{ color: C.text1, fontSize: 16, fontWeight: '900' }}>{wallets.length} accounts</Text>
            </View>
            <View style={{ alignItems: 'center', flex: 1 }}>
              <Text style={{ color: C.text3, fontSize: T.caption, fontWeight: '700', letterSpacing: 0.8, textTransform: 'uppercase', marginBottom: 6 }}>Data Storage</Text>
              <Text style={{ color: C.success, fontSize: 11, fontWeight: '900', textTransform: 'uppercase' }}>On Device</Text>
            </View>
          </View>
        </View>

        {/* Float Control Panel */}
        <View style={CARD_STYLE}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Coins size={18} color={C.accent} />
              <Text style={{ color: C.text1, fontSize: 14, fontWeight: '700' }}>Float Balances</Text>
            </View>
            <TouchableOpacity
              onPress={() => setAddWalletModalVisible(true)}
              style={{
                backgroundColor: C.accentDim,
                borderWidth: 1,
                borderColor: C.accent,
                paddingHorizontal: 12,
                paddingVertical: 6,
                borderRadius: 12,
              }}
            >
              <Text style={{ color: C.accent, fontSize: 10, fontWeight: '800', letterSpacing: 0.5, textTransform: 'uppercase' }}>
                + Add Wallet
              </Text>
            </TouchableOpacity>
          </View>
          <Text style={{ color: C.text2, fontSize: 12, marginBottom: 16, lineHeight: 17 }}>
            Override balances to sync digital floats or your cash drawer, or register a new wallet/bank channel.
          </Text>

          <View style={{ gap: 10 }}>
            {wallets.map((wallet) => (
              <TouchableOpacity
                key={wallet.channel}
                testID={`wallet-balance-${wallet.channel.trim().toUpperCase().replace(/\s+/g, '-')}`}
                onPress={() => handleOpenEditModal(wallet)}
                style={{
                  backgroundColor: C.surface2,
                  borderWidth: 1,
                  borderColor: C.border,
                  borderLeftWidth: 5,
                  borderLeftColor: getWalletAccentColor(wallet.channel),
                  paddingHorizontal: 16,
                  paddingVertical: 14,
                  borderRadius: 16,
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
              >
                <View style={{ flex: 1, marginRight: 12 }}>
                  <Text style={{ color: C.text1, fontWeight: '700', fontSize: 13 }}>
                    {getWalletLabel(wallet.channel)}
                  </Text>
                  <Text style={{ color: C.text3, fontSize: 10, marginTop: 2 }}>Tap to override balance</Text>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Text style={{ color: C.text1, fontWeight: '800', fontSize: 14 }}>
                    ₱{wallet.balance.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                  </Text>

                  {!['GCASH', 'MAYA', 'MAYA_BUSINESS', 'MARIBANK', 'PHYSICAL_CASH'].includes(wallet.channel.toUpperCase()) && (
                    <TouchableOpacity
                      onPress={() => handleDeleteWallet(wallet.channel)}
                      disabled={deleteWalletMutation.isPending}
                      accessibilityRole="button"
                      accessibilityLabel={`Delete ${wallet.channel} wallet`}
                      hitSlop={10}
                      style={{ padding: 6, marginLeft: 4, backgroundColor: C.dangerDim, borderRadius: 8, borderWidth: 1, borderColor: 'rgba(220,107,90,0.15)' }}
                    >
                      <Trash2 size={13} color={C.danger} />
                    </TouchableOpacity>
                  )}

                  <ChevronRight size={14} color={C.text3} style={{ marginLeft: 4 }} />
                </View>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* Configurable Fee Rules Panel */}
        <View style={CARD_STYLE}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 }}>
            <Settings size={18} color={C.accent} />
            <Text style={{ color: C.text1, fontSize: 14, fontWeight: '700' }}>Configure Fee Rules</Text>
          </View>
          <Text style={{ color: C.text2, fontSize: 12, marginBottom: 18, lineHeight: 17 }}>
            Adjust the default transaction service fees and rule thresholds calculated on counter ledger entries.
          </Text>

          <View style={{ gap: 20 }}>
            {/* Cash-In & Cash-Out Config */}
            <View style={{ borderBottomWidth: 1, borderColor: C.border, paddingBottom: 16 }}>
              <Text style={{ color: C.text2, fontSize: 12, fontWeight: '700', marginBottom: 12 }}>Cash-In & Cash-Out Fee Rules</Text>
              <View style={{ flexDirection: 'row', gap: 12 }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: C.text3, fontSize: 9, fontWeight: '700', letterSpacing: 0.5, textTransform: 'uppercase', marginBottom: 6 }}>Step Size</Text>
                  <View style={{ position: 'relative', justifyContent: 'center' }}>
                    <Text style={{ position: 'absolute', left: 12, color: C.text2, fontSize: 12, fontWeight: '700', zIndex: 10 }}>₱</Text>
                    <TextInput
                      keyboardType="numeric"
                      value={cashStep}
                      onChangeText={setCashStep}
                      style={{
                        backgroundColor: C.bg,
                        borderWidth: 1,
                        borderColor: C.border,
                        color: C.text1,
                        borderRadius: 14,
                        paddingLeft: 24,
                        paddingRight: 12,
                        paddingVertical: 10,
                        fontSize: 12,
                        fontWeight: '700',
                      }}
                    />
                  </View>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: C.text3, fontSize: 9, fontWeight: '700', letterSpacing: 0.5, textTransform: 'uppercase', marginBottom: 6 }}>Fee per Step</Text>
                  <View style={{ position: 'relative', justifyContent: 'center' }}>
                    <Text style={{ position: 'absolute', left: 12, color: C.text2, fontSize: 12, fontWeight: '700', zIndex: 10 }}>₱</Text>
                    <TextInput
                      keyboardType="numeric"
                      value={cashFee}
                      onChangeText={setCashFee}
                      style={{
                        backgroundColor: C.bg,
                        borderWidth: 1,
                        borderColor: C.border,
                        color: C.text1,
                        borderRadius: 14,
                        paddingLeft: 24,
                        paddingRight: 12,
                        paddingVertical: 10,
                        fontSize: 12,
                        fontWeight: '700',
                      }}
                    />
                  </View>
                </View>
              </View>
            </View>

            {/* E-Load Config */}
            <View style={{ borderBottomWidth: 1, borderColor: C.border, paddingBottom: 16 }}>
              <Text style={{ color: C.text2, fontSize: 12, fontWeight: '700', marginBottom: 12 }}>E-Load Fee Rules</Text>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: C.text3, fontSize: 9, fontWeight: '700', letterSpacing: 0.5, textTransform: 'uppercase', marginBottom: 6 }}>Threshold</Text>
                  <View style={{ position: 'relative', justifyContent: 'center' }}>
                    <Text style={{ position: 'absolute', left: 10, color: C.text2, fontSize: 12, fontWeight: '700', zIndex: 10 }}>₱</Text>
                    <TextInput
                      keyboardType="numeric"
                      value={eloadThreshold}
                      onChangeText={setEloadThreshold}
                      style={{
                        backgroundColor: C.bg,
                        borderWidth: 1,
                        borderColor: C.border,
                        color: C.text1,
                        borderRadius: 14,
                        paddingLeft: 22,
                        paddingRight: 10,
                        paddingVertical: 10,
                        fontSize: 12,
                        fontWeight: '700',
                      }}
                    />
                  </View>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: C.text3, fontSize: 9, fontWeight: '700', letterSpacing: 0.5, textTransform: 'uppercase', marginBottom: 6 }}>Fee Below</Text>
                  <View style={{ position: 'relative', justifyContent: 'center' }}>
                    <Text style={{ position: 'absolute', left: 10, color: C.text2, fontSize: 12, fontWeight: '700', zIndex: 10 }}>₱</Text>
                    <TextInput
                      keyboardType="numeric"
                      value={eloadFeeLow}
                      onChangeText={setEloadFeeLow}
                      style={{
                        backgroundColor: C.bg,
                        borderWidth: 1,
                        borderColor: C.border,
                        color: C.text1,
                        borderRadius: 14,
                        paddingLeft: 22,
                        paddingRight: 10,
                        paddingVertical: 10,
                        fontSize: 12,
                        fontWeight: '700',
                      }}
                    />
                  </View>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: C.text3, fontSize: 9, fontWeight: '700', letterSpacing: 0.5, textTransform: 'uppercase', marginBottom: 6 }}>Fee Above/Eq</Text>
                  <View style={{ position: 'relative', justifyContent: 'center' }}>
                    <Text style={{ position: 'absolute', left: 10, color: C.text2, fontSize: 12, fontWeight: '700', zIndex: 10 }}>₱</Text>
                    <TextInput
                      keyboardType="numeric"
                      value={eloadFeeHigh}
                      onChangeText={setEloadFeeHigh}
                      style={{
                        backgroundColor: C.bg,
                        borderWidth: 1,
                        borderColor: C.border,
                        color: C.text1,
                        borderRadius: 14,
                        paddingLeft: 22,
                        paddingRight: 10,
                        paddingVertical: 10,
                        fontSize: 12,
                        fontWeight: '700',
                      }}
                    />
                  </View>
                </View>
              </View>
            </View>

            {/* TV Load Config */}
            <View>
              <Text style={{ color: C.text2, fontSize: 12, fontWeight: '700', marginBottom: 12 }}>TV Load Fee Rules</Text>
              <View style={{ width: '50%' }}>
                <Text style={{ color: C.text3, fontSize: 9, fontWeight: '700', letterSpacing: 0.5, textTransform: 'uppercase', marginBottom: 6 }}>Flat Fee</Text>
                <View style={{ position: 'relative', justifyContent: 'center' }}>
                  <Text style={{ position: 'absolute', left: 12, color: C.text2, fontSize: 12, fontWeight: '700', zIndex: 10 }}>₱</Text>
                  <TextInput
                    keyboardType="numeric"
                    value={tvloadFee}
                    onChangeText={setTvloadFee}
                    style={{
                      backgroundColor: C.bg,
                      borderWidth: 1,
                      borderColor: C.border,
                      color: C.text1,
                      borderRadius: 14,
                      paddingLeft: 24,
                      paddingRight: 12,
                      paddingVertical: 10,
                      fontSize: 12,
                      fontWeight: '700',
                    }}
                  />
                </View>
              </View>
            </View>

            {/* Save Settings Button */}
            <GoldButton
              onPress={handleSaveSettings}
              disabled={isSavingSettings}
              label={isSavingSettings ? 'Saving Settings...' : 'Save Configured Fees'}
              style={{ width: '100%', marginTop: 10 }}
            />
          </View>
        </View>

        {/* Back up & Actions Panel */}
        <View style={CARD_STYLE}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 }}>
            <TrendingUp size={18} color={C.success} />
            <Text style={{ color: C.text1, fontSize: 14, fontWeight: '700' }}>Data & Backup</Text>
          </View>
          <Text style={{ color: C.text2, fontSize: 12, marginBottom: 18, lineHeight: 17 }}>
            Secure your store accounts with CSV reports, JSON backups, and restore tools.
          </Text>

          {/* Export CSV */}
          <TouchableOpacity
            onPress={handleExportCSV}
            disabled={isExporting}
            style={{
              width: '100%',
              paddingVertical: 14,
              backgroundColor: C.success,
              borderRadius: 16,
              flexDirection: 'row',
              justifyContent: 'center',
              alignItems: 'center',
              marginBottom: 12,
              opacity: isExporting ? 0.6 : 1,
            }}
          >
            <Share2 size={16} color={C.bg} style={{ marginRight: 6 }} />
            <Text style={{ color: C.bg, fontWeight: '800', fontSize: 12, letterSpacing: 1.5, textTransform: 'uppercase' }}>
              {isExporting ? 'Exporting...' : 'Export & Share CSV Ledger'}
            </Text>
          </TouchableOpacity>

          {/* Export JSON Backup */}
          <TouchableOpacity
            onPress={handleExportBackup}
            disabled={isBackupExporting}
            style={{
              width: '100%',
              paddingVertical: 14,
              backgroundColor: C.accent,
              borderRadius: 16,
              flexDirection: 'row',
              justifyContent: 'center',
              alignItems: 'center',
              marginBottom: 12,
              opacity: isBackupExporting ? 0.6 : 1,
            }}
          >
            <Database size={16} color={C.bg} style={{ marginRight: 6 }} />
            <Text style={{ color: C.bg, fontWeight: '800', fontSize: 12, letterSpacing: 1.5, textTransform: 'uppercase' }}>
              {isBackupExporting ? 'Backing Up...' : 'Export JSON Backup'}
            </Text>
          </TouchableOpacity>

          {/* Restore JSON Backup */}
          <TouchableOpacity
            onPress={() => setRestoreModalVisible(true)}
            disabled={restoreBackupMutation.isPending}
            style={{
              width: '100%',
              paddingVertical: 14,
              backgroundColor: C.bg,
              borderWidth: 1,
              borderColor: 'rgba(255,209,102,0.35)',
              borderRadius: 16,
              flexDirection: 'row',
              justifyContent: 'center',
              alignItems: 'center',
              marginBottom: 12,
              opacity: restoreBackupMutation.isPending ? 0.6 : 1,
            }}
          >
            <Upload size={16} color={C.accent} style={{ marginRight: 6 }} />
            <Text style={{ color: C.accent, fontWeight: '700', fontSize: 12, letterSpacing: 1, textTransform: 'uppercase' }}>
              Restore JSON Backup
            </Text>
          </TouchableOpacity>

          {/* Wipe Database */}
          <TouchableOpacity
            onPress={handleResetDatabase}
            style={{
              width: '100%',
              paddingVertical: 14,
              backgroundColor: C.bg,
              borderWidth: 1,
              borderColor: 'rgba(220,107,90,0.3)',
              borderRadius: 16,
              flexDirection: 'row',
              justifyContent: 'center',
              alignItems: 'center',
            }}
          >
            <Trash2 size={16} color={C.danger} style={{ marginRight: 6 }} />
            <Text style={{ color: C.danger, fontWeight: '700', fontSize: 12, letterSpacing: 1, textTransform: 'uppercase' }}>
              Wipe Database Ledger
            </Text>
          </TouchableOpacity>
        </View>

        {/* Restore JSON Backup Modal */}
        <Modal
          animationType="slide"
          transparent={true}
          visible={restoreModalVisible}
          onRequestClose={() => setRestoreModalVisible(false)}
        >
          <KeyboardAvoidingView
            behavior='padding'
            style={{ flex: 1, justifyContent: 'center', paddingHorizontal: 20, backgroundColor: 'rgba(8, 9, 15, 0.88)' }}
          >
            <View style={{ backgroundColor: C.surface, borderRadius: 28, borderWidth: 1, borderColor: C.border, padding: 24, paddingBottom: 28, maxHeight: '82%' }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18 }}>
                <View style={{ flex: 1, paddingRight: 12 }}>
                  <Text style={{ color: C.text3, fontSize: 10, fontWeight: '700', letterSpacing: 1.5, textTransform: 'uppercase' }}>Restore Backup</Text>
                  <Text style={{ color: C.text1, fontSize: 18, fontWeight: '800', marginTop: 2 }}>Load JSON Backup</Text>
                </View>
                <TouchableOpacity
                  onPress={() => setRestoreModalVisible(false)}
                  disabled={restoreBackupMutation.isPending}
                    accessibilityRole="button"
                    accessibilityLabel="Close backup restore"
                    hitSlop={10}
                  style={{ padding: 8, backgroundColor: C.surface2, borderRadius: 20, borderWidth: 1, borderColor: C.border, opacity: restoreBackupMutation.isPending ? 0.5 : 1 }}
                >
                  <X size={18} color={C.text2} />
                </TouchableOpacity>
              </View>

              <Text style={{ color: C.text3, fontSize: 11, lineHeight: 16, marginBottom: 12 }}>
                Load a TrackApp backup `.json` file from storage or paste the raw string to restore the database.
              </Text>

              {/* Picker Button */}
              <TouchableOpacity
                onPress={handlePickBackupFile}
                disabled={restoreBackupMutation.isPending}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: C.surface2,
                  borderWidth: 1.5,
                  borderColor: C.accent,
                  paddingVertical: 12,
                  borderRadius: 16,
                  marginBottom: 16,
                  gap: 8,
                  opacity: restoreBackupMutation.isPending ? 0.5 : 1,
                }}
              >
                <FolderOpen size={16} color={C.accent} />
                <Text style={{ color: C.accent, fontWeight: '800', fontSize: 11, letterSpacing: 1.5, textTransform: 'uppercase' }}>
                  Choose Backup File
                </Text>
              </TouchableOpacity>

              {/* Preview Box */}
              {backupPreview && (
                <View style={{
                  backgroundColor: backupPreview.valid ? 'rgba(90,155,110,0.08)' : 'rgba(220,107,90,0.08)',
                  borderWidth: 1,
                  borderColor: backupPreview.valid ? C.success : C.danger,
                  padding: 12,
                  borderRadius: 16,
                  marginBottom: 16
                }}>
                  <Text style={{ color: backupPreview.valid ? C.success : C.danger, fontSize: 10, fontWeight: '900', letterSpacing: 1, textTransform: 'uppercase', marginBottom: 6 }}>
                    {backupPreview.valid ? '✓ Valid Backup Loaded' : '✗ Verification Failed'}
                  </Text>
                  {backupPreview.valid ? (
                    <>
                      <Text style={{ color: C.text2, fontSize: 11 }}>
                        Exported: <Text style={{ color: C.text1, fontWeight: '700' }}>{backupPreview.exportedAt}</Text>
                      </Text>
                      <View style={{ height: 1, backgroundColor: C.border, marginVertical: 8 }} />
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                        <Text style={{ color: C.text3, fontSize: 10 }}>Txs: <Text style={{ color: C.text2, fontWeight: '700' }}>{backupPreview.transactionsCount}</Text></Text>
                        <Text style={{ color: C.text3, fontSize: 10 }}>Customers: <Text style={{ color: C.text2, fontWeight: '700' }}>{backupPreview.customersCount}</Text></Text>
                        <Text style={{ color: C.text3, fontSize: 10 }}>Wallets: <Text style={{ color: C.text2, fontWeight: '700' }}>{backupPreview.walletsCount}</Text></Text>
                      </View>
                    </>
                  ) : (
                    <Text style={{ color: C.text2, fontSize: 11 }}>{backupPreview.error}</Text>
                  )}
                </View>
              )}

              <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 12 }}>
                <View style={{ flex: 1, height: 1, backgroundColor: C.border }} />
                <Text style={{ color: C.text3, fontSize: T.caption, fontWeight: '800', textTransform: 'uppercase', paddingHorizontal: 10 }}>Or Paste JSON Raw String</Text>
                <View style={{ flex: 1, height: 1, backgroundColor: C.border }} />
              </View>

              <TextInput
                style={{
                  minHeight: 120,
                  maxHeight: 160,
                  backgroundColor: C.bg,
                  borderWidth: 1,
                  borderColor: C.border,
                  color: C.text1,
                  borderRadius: 16,
                  paddingHorizontal: 14,
                  paddingVertical: 12,
                  fontSize: 11,
                  marginBottom: 18,
                  textAlignVertical: 'top',
                }}
                multiline
                value={backupJson}
                onChangeText={setBackupJson}
                placeholder='{"schema":"trackapp.backup", ...}'
                placeholderTextColor={C.text3}
                editable={!restoreBackupMutation.isPending}
                autoCapitalize="none"
                autoCorrect={false}
              />

              <TouchableOpacity
                onPress={handleRestoreBackup}
                disabled={restoreBackupMutation.isPending}
                style={{
                  width: '100%',
                  paddingVertical: 16,
                  backgroundColor: C.accent,
                  borderRadius: 16,
                  flexDirection: 'row',
                  justifyContent: 'center',
                  alignItems: 'center',
                  opacity: restoreBackupMutation.isPending ? 0.6 : 1,
                }}
              >
                <Upload size={18} color={C.bg} style={{ marginRight: 8 }} />
                <Text style={{ color: C.bg, fontWeight: '800', fontSize: 13, letterSpacing: 1.5, textTransform: 'uppercase' }}>
                  {restoreBackupMutation.isPending ? 'Restoring...' : 'Restore Backup'}
                </Text>
              </TouchableOpacity>
            </View>
          </KeyboardAvoidingView>
        </Modal>

        {/* Custom Edit Float Modal */}
        <Modal
          animationType="slide"
          transparent={true}
          visible={editModalVisible}
          onRequestClose={() => {
            // Android back first dismisses the IME; only a second back closes the modal.
            if (isEditKeyboardVisible) {
              Keyboard.dismiss();
              return;
            }
            setEditModalVisible(false);
          }}
        >
          <KeyboardAvoidingView
            behavior='padding'
            style={{ flex: 1, justifyContent: 'center', paddingHorizontal: 20, backgroundColor: 'rgba(8, 9, 15, 0.88)' }}
          >
            <View style={{ backgroundColor: C.surface, borderRadius: 28, borderWidth: 1, borderColor: C.border, padding: 24, paddingBottom: 28 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
                <View>
                  <Text style={{ color: C.text3, fontSize: 10, fontWeight: '700', letterSpacing: 1.5, textTransform: 'uppercase' }}>Float Editor</Text>
                  <Text style={{ color: C.text1, fontSize: 18, fontWeight: '800', marginTop: 2 }}>Adjust: {selectedWallet ? getWalletLabel(selectedWallet.channel) : ''}</Text>
                </View>
                <TouchableOpacity
                  onPress={() => setEditModalVisible(false)}
                  accessibilityRole="button"
                  accessibilityLabel="Close wallet balance editor"
                  hitSlop={10}
                  style={{ padding: 8, backgroundColor: C.surface2, borderRadius: 20, borderWidth: 1, borderColor: C.border }}
                >
                  <X size={18} color={C.text2} />
                </TouchableOpacity>
              </View>

              <Text style={{ color: C.text3, fontSize: 9, fontWeight: '700', letterSpacing: 1.5, textTransform: 'uppercase', marginBottom: 8 }}>New Balance (₱)</Text>
              <TextInput
                testID="wallet-balance-input"
                accessibilityLabel="Wallet balance"
                style={{
                  backgroundColor: C.bg,
                  borderWidth: 1,
                  borderColor: C.border,
                  color: C.text1,
                  borderRadius: 16,
                  paddingHorizontal: 16,
                  paddingVertical: 14,
                  fontWeight: '700',
                  fontSize: 18,
                  marginBottom: 24,
                }}
                keyboardType="decimal-pad"
                value={newBalance}
                onFocus={() => clearZeroIfNeeded(newBalance, setNewBalance)}
                onChangeText={setNewBalance}
              />

              <TouchableOpacity
                onPress={handleSaveBalance}
                testID="confirm-wallet-balance"
                accessibilityRole="button"
                accessibilityLabel="Confirm Balance Override"
                style={{
                  width: '100%',
                  paddingVertical: 16,
                  backgroundColor: C.accent,
                  borderRadius: 16,
                  flexDirection: 'row',
                  justifyContent: 'center',
                  alignItems: 'center',
                }}
              >
                <Check size={18} color={C.bg} style={{ marginRight: 8 }} />
                <Text style={{ color: C.bg, fontWeight: '800', fontSize: 13, letterSpacing: 1.5, textTransform: 'uppercase' }}>
                  Confirm Balance Override
                </Text>
              </TouchableOpacity>
            </View>
          </KeyboardAvoidingView>
        </Modal>

        {/* Custom Add Wallet Modal */}
        <Modal
          animationType="slide"
          transparent={true}
          visible={addWalletModalVisible}
          onRequestClose={() => setAddWalletModalVisible(false)}
        >
          <KeyboardAvoidingView
            behavior='padding'
            style={{ flex: 1, justifyContent: 'center', paddingHorizontal: 20, backgroundColor: 'rgba(8, 9, 15, 0.88)' }}
          >
            <View style={{ backgroundColor: C.surface, borderRadius: 28, borderWidth: 1, borderColor: C.border, padding: 24, paddingBottom: 28 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
                <View>
                  <Text style={{ color: C.text3, fontSize: 10, fontWeight: '700', letterSpacing: 1.5, textTransform: 'uppercase' }}>Wallet Creator</Text>
                  <Text style={{ color: C.text1, fontSize: 18, fontWeight: '800', marginTop: 2 }}>Register Custom Float Account</Text>
                </View>
                <TouchableOpacity
                  onPress={() => setAddWalletModalVisible(false)}
                  accessibilityRole="button"
                  accessibilityLabel="Close add wallet form"
                  hitSlop={10}
                  style={{ padding: 8, backgroundColor: C.surface2, borderRadius: 20, borderWidth: 1, borderColor: C.border }}
                >
                  <X size={18} color={C.text2} />
                </TouchableOpacity>
              </View>

              <Text style={{ color: C.text3, fontSize: 9, fontWeight: '700', letterSpacing: 1.5, textTransform: 'uppercase', marginBottom: 8 }}>Wallet/Bank Name (e.g. BDO, ShopeePay)</Text>
              <TextInput
                style={{
                  backgroundColor: C.bg,
                  borderWidth: 1,
                  borderColor: C.border,
                  color: C.text1,
                  borderRadius: 16,
                  paddingHorizontal: 16,
                  paddingVertical: 14,
                  fontWeight: '700',
                  fontSize: 16,
                  marginBottom: 16,
                }}
                placeholder="Enter custom wallet or bank name..."
                placeholderTextColor={C.text3}
                autoCapitalize="characters"
                value={newWalletName}
                onChangeText={setNewWalletName}
              />

              <Text style={{ color: C.text3, fontSize: 9, fontWeight: '700', letterSpacing: 1.5, textTransform: 'uppercase', marginBottom: 8 }}>Initial Balance (₱)</Text>
              <TextInput
                style={{
                  backgroundColor: C.bg,
                  borderWidth: 1,
                  borderColor: C.border,
                  color: C.text1,
                  borderRadius: 16,
                  paddingHorizontal: 16,
                  paddingVertical: 14,
                  fontWeight: '700',
                  fontSize: 18,
                  marginBottom: 24,
                }}
                keyboardType="decimal-pad"
                value={newWalletBalance}
                onFocus={() => clearZeroIfNeeded(newWalletBalance, setNewWalletBalance)}
                onChangeText={setNewWalletBalance}
                placeholder="0.00"
                placeholderTextColor={C.text3}
              />

              <TouchableOpacity
                onPress={handleAddWallet}
                style={{
                  width: '100%',
                  paddingVertical: 16,
                  backgroundColor: C.accent,
                  borderRadius: 16,
                  flexDirection: 'row',
                  justifyContent: 'center',
                  alignItems: 'center',
                }}
              >
                <Check size={18} color={C.bg} style={{ marginRight: 8 }} />
                <Text style={{ color: C.bg, fontWeight: '800', fontSize: 13, letterSpacing: 1.5, textTransform: 'uppercase' }}>
                  Create Account Float
                </Text>
              </TouchableOpacity>
            </View>
          </KeyboardAvoidingView>
        </Modal>

      </ScrollView>
    </SafeAreaView>
  );
}
