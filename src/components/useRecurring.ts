import { useState } from 'react';
import { getCategory } from '@/lib/categories';
import { pad2 } from '@/lib/format';
import type { RecurringTemplate, TxType } from '@/lib/types';
import type { LedgerViewProps } from './LedgerViewProps';

type Options = Pick<LedgerViewProps, 'budget' | 'onImportTx' | 'onSaveBudget' | 'syncing' | 'showToast'> & {
  year: number;
  month: number;
};

export function useRecurring({ budget, onImportTx, onSaveBudget, syncing, showToast, year, month }: Options) {
  const [recAddOpen, setRecAddOpen] = useState(false);
  const [recType, setRecType] = useState<TxType>('expense');
  const [recCatId, setRecCatId] = useState('c_zhufang');
  const [recAmount, setRecAmount] = useState('');
  const [recDay, setRecDay] = useState('5');
  const [recNote, setRecNote] = useState('');
  const templates = budget.recurringTemplates;

  const handleAddTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountCents = Math.round(Number(recAmount) * 100);
    if (!Number.isSafeInteger(amountCents) || amountCents <= 0) {
      showToast('请输入有效金额');
      return;
    }
    const nextItem: RecurringTemplate = {
      id: `tpl_${Date.now()}`,
      type: recType,
      categoryId: recCatId,
      amountCents,
      note: recNote.trim(),
      dayOfMonth: Math.min(28, Math.max(1, Number(recDay) || 1)),
    };
    const saved = await onSaveBudget({
      ...budget,
      recurringTemplates: [...templates, nextItem],
    });
    if (!saved) return;
    setRecAddOpen(false);
    setRecAmount('');
    setRecNote('');
  };

  const removeTemplate = (id: string) => onSaveBudget({
    ...budget,
    recurringTemplates: templates.filter(template => template.id !== id),
  });

  const handleApplyTemplates = async () => {
    if (templates.length === 0) return;
    const drafts = templates.map((tpl) => ({
      type: tpl.type,
      categoryId: tpl.categoryId,
      amountCents: tpl.amountCents,
      date: `${year}-${pad2(month)}-${pad2(tpl.dayOfMonth)}`,
      note: tpl.note || getCategory(tpl.categoryId).name,
    }));
    await onImportTx(drafts, true);
  };

  return {
    templates, removeTemplate, syncing, year, month, handleAddTemplate, handleApplyTemplates,
    recType, setRecType, recCatId, setRecCatId, recAmount, setRecAmount,
    recDay, setRecDay, recNote, setRecNote, recAddOpen, setRecAddOpen,
  };
}

export type RecurringForm = ReturnType<typeof useRecurring>;
