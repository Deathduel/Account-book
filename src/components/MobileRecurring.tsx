import { getCategoriesByType, getCategory } from '@/lib/categories';
import { fmtNum } from '@/lib/format';
import type { TxType } from '@/lib/types';
import type { RecurringForm } from './useRecurring';

export default function MobileRecurring({ form, onBack }: { form: RecurringForm; onBack: () => void }) {
  const {
    templates, removeTemplate, syncing, year, month, handleAddTemplate, handleApplyTemplates,
    recType, setRecType, recCatId, setRecCatId, recAmount, setRecAmount,
    recDay, setRecDay, recNote, setRecNote, recAddOpen, setRecAddOpen,
  } = form;

  return (
    <div className="min-h-screen bg-[#F7F8FA] pb-20 text-[#222222] flex flex-col">
      <header className="shark-yellow px-4 py-3 flex items-center justify-between sticky top-0 z-20">
        <button
          type="button"
          onClick={onBack}
          className="text-base font-semibold text-[#222222] w-10 text-left"
        >
          ←
        </button>
        <div className="text-sm font-bold">固定月账单</div>
        <button
          type="button"
          onClick={() => setRecAddOpen((v) => !v)}
          className="text-xs font-semibold text-[#222222] w-10 text-right"
        >
          {recAddOpen ? '收起' : '+ 新增'}
        </button>
      </header>

      <div className="p-3.5 space-y-3">
        {recAddOpen && (
          <form
            onSubmit={handleAddTemplate}
            className="bg-white rounded-2xl p-4 space-y-2.5 border border-[#FFDA44]"
          >
            <div className="text-xs font-bold">新增固定月账单模板</div>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={recType}
                onChange={(e) => {
                  const t = e.target.value as TxType;
                  setRecType(t);
                  setRecCatId(getCategoriesByType(t)[0].id);
                }}
                className="border border-[#E5E5E5] rounded-lg px-2.5 py-2 text-xs"
              >
                <option value="expense">支出</option>
                <option value="income">收入</option>
              </select>
              <select
                value={recCatId}
                onChange={(e) => setRecCatId(e.target.value)}
                className="border border-[#E5E5E5] rounded-lg px-2.5 py-2 text-xs"
              >
                {getCategoriesByType(recType).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.icon} {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                step="0.01"
                required
                value={recAmount}
                onChange={(e) => setRecAmount(e.target.value)}
                placeholder="金额（元）"
                className="border border-[#E5E5E5] rounded-lg px-2.5 py-2 text-xs tabular-nums"
              />
              <input
                type="number"
                min="1"
                max="28"
                value={recDay}
                onChange={(e) => setRecDay(e.target.value)}
                placeholder="每月几号 (1-28)"
                className="border border-[#E5E5E5] rounded-lg px-2.5 py-2 text-xs tabular-nums"
              />
            </div>
            <input
              type="text"
              value={recNote}
              onChange={(e) => setRecNote(e.target.value)}
              placeholder="备注（如：房租、话费月租、黄金定投）"
              className="w-full border border-[#E5E5E5] rounded-lg px-2.5 py-2 text-xs"
            />
            <button
              type="submit"
              disabled={syncing}
              className="w-full py-2.5 rounded-xl shark-yellow text-xs font-bold text-[#222222]"
            >
              保存模板
            </button>
          </form>
        )}

        <div className="bg-white rounded-2xl overflow-hidden border border-[#F0F0F0]">
          <div className="px-4 py-2.5 border-b border-[#F2F2F2] flex items-center justify-between text-xs">
            <span className="font-semibold text-[#333333]">已设模板（{templates.length} 项）</span>
            <span className="text-[#888888]">自动去重，不会重复入账</span>
          </div>
          {templates.length > 0 ? (
            <div className="divide-y divide-[#F5F5F5]">
              {templates.map((tpl) => {
                const cat = getCategory(tpl.categoryId);
                return (
                  <div key={tpl.id} className="px-4 py-3 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-8 h-8 rounded-full bg-[#F5F5F5] flex items-center justify-center text-base shrink-0">
                        {cat.icon}
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold truncate">
                          {tpl.note || cat.name}
                        </div>
                        <div className="text-[11px] text-[#999999]">
                          每月 {tpl.dayOfMonth} 日 · {cat.name}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="text-sm font-semibold tabular-nums">
                        {tpl.type === 'income' ? '+' : '-'}
                        {fmtNum(tpl.amountCents)}
                      </span>
                      <button
                        type="button"
                        disabled={syncing}
                        onClick={() => removeTemplate(tpl.id)}
                        className="text-xs text-[#E53935]"
                      >
                        删除
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="py-10 text-center text-xs text-[#AAAAAA] space-y-2">
              <div>还没有固定账单模板</div>
              <div>适合添加房租、话费、水电、黄金/基金定投</div>
            </div>
          )}
        </div>

        {templates.length > 0 && (
          <button
            type="button"
            disabled={syncing}
            onClick={handleApplyTemplates}
            className="w-full py-3 rounded-xl shark-yellow text-sm font-bold text-[#222222] shadow-sm disabled:opacity-50"
          >
            一键生成 {year}年{month}月 全部固定账单
          </button>
        )}
      </div>
    </div>
  );
}
