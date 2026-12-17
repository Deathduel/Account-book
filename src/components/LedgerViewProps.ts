import type { BudgetSettings, Transaction } from '@/lib/types';
import type { TxDraft } from './BookkeepingApp';

export interface LedgerViewProps {
  loadedMonth: string | null;
  onLoadHistory: () => void;
  transactions: Transaction[];
  budget: BudgetSettings;
  storageMode: 'supabase' | 'local';
  pinEnabled: boolean;
  syncing: boolean;
  initialLoading?: boolean;
  onCreateTx: (draft: TxDraft) => Promise<Transaction | null>;
  onUpdateTx: (id: number, patch: Partial<TxDraft>) => Promise<Transaction | null>;
  onDeleteTx: (id: number) => Promise<boolean>;
  onBatchDeleteTx: (ids: number[]) => Promise<boolean>;
  onImportTx: (
    items: TxDraft[],
    skipDuplicates?: boolean,
  ) => Promise<{ importedCount: number; skippedDuplicates: number } | null>;
  onSaveBudget: (next: BudgetSettings) => Promise<boolean>;
  onSeedSamples: () => Promise<void>;
  onLogout: () => Promise<void>;
  showToast: (msg: string) => void;
}
