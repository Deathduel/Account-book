import { getCategoriesByType, getCategory } from '@/lib/categories';
import { fmtNum } from '@/lib/format';
import type { TxType } from '@/lib/types';
import type { RecurringForm } from './useRecurring';

export default function DesktopRecurring({ form }: { form: RecurringForm }) {
  const {
    templates, removeTemplate, syncing, year, month, handleAddTemplate, handleApplyTemplates,
    recType, setRecType, recCatId, setRecCatId, recAmount, setRecAmount,
    recDay, setRecDay, recNote, setRecNote,
  } = form;

  return (
    <div className="grid grid-cols-12 gap-4">
      <form
        onSubmit={handleAddTemplate}
        className="col-span-5 bg-white border border-[#EAEAEA] rounded-2xl p-5 shadow-sm space-y-3 h-fit"
      >
        <h2 className="text-sm font-bold">新增固定月账单模板</h2>
        <p className="text-xs text-[#888888]">
          适合每月固定发生的房租、话费、水电、黄金/基金定投、固定工资等。
        </p>
        <div className="grid grid-cols-2 gap-2">
          <select
            value={recType}
            onChange={(e) => {
              const t = e.target.value as TxType;
              setRecType(t);
              setRecCatId(getCategoriesByType(t)[0].id);
            }}
            className="border border-[#E5E5E5] rounded-xl px-2.5 py-2 text-xs"
          >
            <option value="expense">支出</option>
            <option value="income">收入</option>
          </select>
          <select
            value={recCatId}
            onChange={(e) => setRecCatId(e.target.value)}
            className="border border-[#E5E5E5] rounded-xl px-2.5 py-2 text-xs"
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
            className="border border-[#E5E5E5] rounded-xl px-3 py-2 text-xs tabular-nums"
          />
          <input
            type="number"
            min="1"
            max="28"
            value={recDay}
            onChange={(e) => setRecDay(e.target.value)}
            placeholder="每月几号 (1-28)"
            className="border border-[#E5E5E5] rounded-xl px-3 py-2 text-xs tabular-nums"
          />
        </div>
        <input
          type="text"
          value={recNote}
          onChange={(e) => setRecNote(e.target.value)}
          placeholder="备注说明（如：房租、宽带月租、黄金定投）"
          className="w-full border border-[#E5E5E5] rounded-xl px-3 py-2 text-xs"
        />
        <button
          type="submit"
          disabled={syncing}
          className="w-full py-2.5 rounded-xl shark-yellow text-xs font-bold text-[#222222]"
        >
          保存模板
        </button>
      </form>

      <div className="col-span-7 bg-white border border-[#EAEAEA] rounded-2xl p-5 shadow-sm space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold">
              已设固定模板（{templates.length} 项）
            </h2>
            <div className="text-xs text-[#888888]">一键入账自带防重，重复点击不会多记</div>
          </div>
          {templates.length > 0 && (
            <button
              type="button"
              disabled={syncing}
              onClick={handleApplyTemplates}
              className="px-4 py-2 rounded-xl shark-yellow text-xs font-bold text-[#222222] disabled:opacity-50"
            >
              一键生成 {year}年{month}月 固定账单
            </button>
          )}
        </div>

        {templates.length > 0 ? (
          <div className="divide-y divide-[#F5F5F5] border border-[#F0F0F0] rounded-xl overflow-hidden">
            {templates.map((tpl) => {
              const cat = getCategory(tpl.categoryId);
              return (
                <div
                  key={tpl.id}
                  className="px-4 py-3 flex items-center justify-between text-xs hover:bg-[#FAFAFA]"
                >
                  <div className="flex items-center gap-3">
                    <span className="w-8 h-8 rounded-full bg-[#F5F5F5] flex items-center justify-center text-base">
                      {cat.icon}
                    </span>
                    <div>
                      <div className="font-semibold text-[#222222]">
                        {tpl.note || cat.name}
                      </div>
                      <div className="text-[#888888]">
                        每月 {tpl.dayOfMonth} 日 · {cat.name}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-4">
                    <span className="font-bold tabular-nums text-sm">
                      {tpl.type === 'income' ? '+' : '-'}
                      {fmtNum(tpl.amountCents)}
                    </span>
                    <button
                      type="button"
                      disabled={syncing}
                      onClick={() => removeTemplate(tpl.id)}
                      className="text-[#E53935] hover:underline"
                    >
                      删除
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="py-12 text-center text-xs text-[#AAAAAA]">
            暂未添加固定月账单模板，可在左侧快速创建
          </div>
        )}
      </div>
    </div>
  );
}
