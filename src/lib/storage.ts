import fs from 'node:fs/promises';
import path from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  BudgetSettings,
  RecurringTemplate,
  StorageSnapshot,
  Transaction,
  TxType,
} from './types';

interface LocalStoreFile {
  nextId: number;
  transactions: Transaction[];
  budget: BudgetSettings;
}

const DEFAULT_BUDGET: BudgetSettings = {
  monthlyCents: 200000,
  monthlyOverrides: {},
  categories: {},
  recurringTemplates: [],
};

const DATA_DIR = path.join(process.cwd(), 'data');
const DATA_FILE = path.join(DATA_DIR, 'ledger.json');

let cachedSbKey = '';
let cachedSbClient: SupabaseClient | null = null;

function getSupabaseClient(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) return null;
  const sig = `${url}|${key}`;
  if (cachedSbClient && cachedSbKey === sig) return cachedSbClient;
  cachedSbKey = sig;
  cachedSbClient = createClient(url, key, { auth: { persistSession: false } });
  return cachedSbClient;
}

export function getStorageMode(): 'supabase' | 'local' {
  return getSupabaseClient() ? 'supabase' : 'local';
}

function unpackBudgetRow(
  monthlyCentsRaw: unknown,
  rawJson: unknown,
  directOverrides?: unknown,
  directTemplates?: unknown,
): BudgetSettings {
  const monthlyCents = Math.max(0, Math.round(Number(monthlyCentsRaw ?? 200000)));
  const obj =
    rawJson && typeof rawJson === 'object' && !Array.isArray(rawJson)
      ? (rawJson as Record<string, unknown>)
      : {};

  const categories: Record<string, number> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (k.startsWith('__')) continue;
    const n = Math.round(Number(v));
    if (Number.isFinite(n) && n > 0) categories[k] = n;
  }

  const rawOverrides =
    directOverrides && typeof directOverrides === 'object'
      ? directOverrides
      : obj.__monthlyOverrides;
  const monthlyOverrides: Record<string, number> = {};
  if (rawOverrides && typeof rawOverrides === 'object' && !Array.isArray(rawOverrides)) {
    for (const [k, v] of Object.entries(rawOverrides as Record<string, unknown>)) {
      if (/^\d{4}-\d{2}$/.test(k)) {
        const n = Math.round(Number(v));
        if (Number.isFinite(n) && n >= 0) monthlyOverrides[k] = n;
      }
    }
  }

  const rawTemplates = Array.isArray(directTemplates)
    ? directTemplates
    : Array.isArray(obj.__recurringTemplates)
    ? obj.__recurringTemplates
    : [];
  const recurringTemplates: RecurringTemplate[] = [];
  for (const item of rawTemplates) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Partial<RecurringTemplate>;
    const amt = Math.round(Number(r.amountCents ?? 0));
    const day = Math.min(28, Math.max(1, Math.round(Number(r.dayOfMonth ?? 1))));
    if (
      r.id &&
      (r.type === 'expense' || r.type === 'income') &&
      r.categoryId &&
      Number.isFinite(amt) &&
      amt > 0
    ) {
      recurringTemplates.push({
        id: String(r.id),
        type: r.type,
        categoryId: String(r.categoryId),
        amountCents: amt,
        note: String(r.note || '').trim().slice(0, 100),
        dayOfMonth: day,
      });
    }
  }

  return { monthlyCents, monthlyOverrides, categories, recurringTemplates };
}

function packBudgetJson(budget: BudgetSettings): Record<string, unknown> {
  return {
    ...budget.categories,
    __monthlyOverrides: budget.monthlyOverrides,
    __recurringTemplates: budget.recurringTemplates,
  };
}

const BACKUP_FILE = DATA_FILE + '.bak';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseLocalStore(raw: string): LocalStoreFile {
  const parsed = JSON.parse(raw);
  if (!isRecord(parsed) || !Array.isArray(parsed.transactions)) throw new Error();
  const ids = new Set<number>();
  let nextId = 1;
  for (const tx of parsed.transactions) {
    if (!tx || !Number.isSafeInteger(tx.id) || tx.id <= 0 || ids.has(tx.id) ||
        !['income', 'expense'].includes(tx.type) || !Number.isSafeInteger(tx.amountCents) ||
        tx.amountCents <= 0 || typeof tx.categoryId !== 'string' ||
        typeof tx.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(tx.date) ||
        typeof tx.note !== 'string') throw new Error();
    ids.add(tx.id);
    nextId = Math.max(nextId, tx.id + 1);
  }
  const b = parsed.budget;
  if (b !== undefined && (!isRecord(b) || !Number.isSafeInteger(b.monthlyCents) ||
      !isRecord(b.categories) ||
      (b.monthlyOverrides !== undefined && !isRecord(b.monthlyOverrides)) ||
      (b.recurringTemplates !== undefined && !Array.isArray(b.recurringTemplates)))) {
    throw new Error();
  }
  const budget = b
    ? unpackBudgetRow(b.monthlyCents, b.categories, b.monthlyOverrides, b.recurringTemplates)
    : { ...DEFAULT_BUDGET };
  if (b) {
    const categories = b.categories as Record<string, unknown>;
    const overrides = b.monthlyOverrides ?? categories.__monthlyOverrides ?? {};
    const templates = b.recurringTemplates ?? categories.__recurringTemplates ?? [];
    if (!Array.isArray(templates) || budget.recurringTemplates.length !== templates.length ||
        !isRecord(overrides) || Object.keys(overrides).length !== Object.keys(budget.monthlyOverrides).length ||
        Object.keys(categories).filter(key => !key.startsWith('__')).length !== Object.keys(budget.categories).length ||
        Number(b.monthlyCents) < 0) throw new Error();
  }
  return {
    nextId: Math.max(Number.isSafeInteger(parsed.nextId) ? Number(parsed.nextId) : 1, nextId),
    transactions: parsed.transactions,
    budget,
  };
}

async function readLocalStore(): Promise<{ store: LocalStoreFile; raw?: string }> {
  let raw: string;
  try {
    raw = await fs.readFile(DATA_FILE, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw new Error('无法读取本地账本，请检查文件权限');
    }
    try {
      await fs.access(BACKUP_FILE);
    } catch (backupErr) {
      if ((backupErr as NodeJS.ErrnoException).code === 'ENOENT') {
        return { store: { nextId: 1, transactions: [], budget: { ...DEFAULT_BUDGET } } };
      }
      throw new Error('无法检查本地账本备份');
    }
    throw new Error('本地账本缺失，请先检查 ledger.json.bak');
  }
  try {
    return { store: parseLocalStore(raw), raw };
  } catch {
    throw new Error('本地账本格式异常，已停止写入，请检查 ledger.json 和备份');
  }
}

async function replaceFile(file: string, contents: string) {
  const tmp = file + '.tmp';
  await fs.writeFile(tmp, contents, { encoding: 'utf8', flush: true });
  await fs.rename(tmp, file);
}

// Serialize the entire read-modify-write cycle, including import deduplication.
// The exclusive file also protects against separate Next.js workers.
async function mutateLocal<T>(change: (store: LocalStoreFile) => T): Promise<T> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const lockPath = DATA_FILE + '.lock';
  const deadline = Date.now() + 10000;
  let lock: fs.FileHandle | undefined;
  while (!lock) {
    try {
      lock = await fs.open(lockPath, 'wx');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
      if (Date.now() >= deadline) throw new Error('账本忙，请稍后重试或检查 ledger.json.lock');
      await new Promise(resolve => setTimeout(resolve, 25));
    }
  }
  try {
    const { store, raw } = await readLocalStore();
    const result = change(store);
    const next = JSON.stringify(store, null, 2);
    if (raw !== next) {
      parseLocalStore(next);
      if (raw !== undefined) await replaceFile(BACKUP_FILE, raw);
      await replaceFile(DATA_FILE, next);
    }
    return result;
  } finally {
    await lock.close();
    await fs.unlink(lockPath);
  }
}

export async function pingStorage(): Promise<{ storageMode: 'supabase' | 'local'; dbOk: boolean }> {
  const sb = getSupabaseClient();
  if (sb) {
    const { error } = await sb.from('budgets').select('id').limit(1);
    if (error) throw new Error(`Supabase ping error: ${error.message}`);
    return { storageMode: 'supabase', dbOk: true };
  }
  await readLocalStore();
  return { storageMode: 'local', dbOk: true };
}

const SUPABASE_PAGE_SIZE = 1000;

interface DateRange { start: string; end: string }

async function fetchTransactions(sb: SupabaseClient, range?: DateRange): Promise<Transaction[]> {
  const all: Transaction[] = [];
  for (;;) {
    let query = sb
      .from('transactions')
      .select('id, type, amount_cents, category_id, occurred_on, note, created_at')
      .order('occurred_on', { ascending: false })
      .order('id', { ascending: false });
    if (range) query = query.gte('occurred_on', range.start).lte('occurred_on', range.end);
    const { data, error } = await query.range(all.length, all.length + SUPABASE_PAGE_SIZE - 1);

    if (error) throw new Error(`Supabase transactions error: ${error.message}`);
    const rows = data || [];
    for (const row of rows) {
      all.push({
        id: Number(row.id),
        type: row.type as TxType,
        amountCents: Number(row.amount_cents),
        categoryId: String(row.category_id),
        date: String(row.occurred_on).slice(0, 10),
        note: String(row.note || ''),
        createdAt: row.created_at ? String(row.created_at) : undefined,
      });
    }
    if (rows.length < SUPABASE_PAGE_SIZE) break;
  }
  return all;
}

export async function getBudget(): Promise<BudgetSettings> {
  const sb = getSupabaseClient();
  if (!sb) return (await readLocalStore()).store.budget;
  const { data, error } = await sb.from('budgets').select('monthly_cents, categories')
    .eq('id', 'default').maybeSingle();
  if (error) throw new Error(`Supabase budgets error: ${error.message}`);
  return data ? unpackBudgetRow(data.monthly_cents, data.categories) : { ...DEFAULT_BUDGET };
}

export async function getSnapshot(range?: DateRange): Promise<StorageSnapshot> {
  const sb = getSupabaseClient();
  if (sb) {
    const [transactions, budget] = await Promise.all([fetchTransactions(sb, range), getBudget()]);
    return { transactions, budget, storageMode: 'supabase' };
  }

  const { store: local } = await readLocalStore();
  const rows = range
    ? local.transactions.filter(t => t.date >= range.start && t.date <= range.end)
    : local.transactions;
  const sorted = rows.sort((a, b) =>
    a.date === b.date ? b.id - a.id : b.date.localeCompare(a.date),
  );
  return { transactions: sorted, budget: local.budget, storageMode: 'local' };
}

export interface CreateTxInput {
  type: TxType;
  amountCents: number;
  categoryId: string;
  date: string;
  note: string;
}

export async function createTransaction(input: CreateTxInput): Promise<Transaction> {
  const sb = getSupabaseClient();
  if (sb) {
    const { data, error } = await sb
      .from('transactions')
      .insert({
        type: input.type,
        amount_cents: input.amountCents,
        category_id: input.categoryId,
        occurred_on: input.date,
        note: input.note,
      })
      .select('id, type, amount_cents, category_id, occurred_on, note, created_at')
      .single();

    if (error) throw new Error(`Supabase insert error: ${error.message}`);
    return {
      id: Number(data.id),
      type: data.type as TxType,
      amountCents: Number(data.amount_cents),
      categoryId: String(data.category_id),
      date: String(data.occurred_on).slice(0, 10),
      note: String(data.note || ''),
      createdAt: data.created_at ? String(data.created_at) : undefined,
    };
  }

  return mutateLocal(local => {
    const created: Transaction = {
      id: local.nextId++,
      type: input.type,
      amountCents: input.amountCents,
      categoryId: input.categoryId,
      date: input.date,
      note: input.note,
      createdAt: new Date().toISOString(),
    };
    local.transactions.unshift(created);
    return created;
  });
}

export async function updateTransaction(
  id: number,
  patch: Partial<CreateTxInput>,
): Promise<Transaction | null> {
  const sb = getSupabaseClient();
  if (sb) {
    const updatePayload: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (patch.type !== undefined) updatePayload.type = patch.type;
    if (patch.amountCents !== undefined) updatePayload.amount_cents = patch.amountCents;
    if (patch.categoryId !== undefined) updatePayload.category_id = patch.categoryId;
    if (patch.date !== undefined) updatePayload.occurred_on = patch.date;
    if (patch.note !== undefined) updatePayload.note = patch.note;

    const { data, error } = await sb
      .from('transactions')
      .update(updatePayload)
      .eq('id', id)
      .select('id, type, amount_cents, category_id, occurred_on, note, created_at')
      .maybeSingle();

    if (error) throw new Error(`Supabase update error: ${error.message}`);
    if (!data) return null;
    return {
      id: Number(data.id),
      type: data.type as TxType,
      amountCents: Number(data.amount_cents),
      categoryId: String(data.category_id),
      date: String(data.occurred_on).slice(0, 10),
      note: String(data.note || ''),
      createdAt: data.created_at ? String(data.created_at) : undefined,
    };
  }

  return mutateLocal(local => {
    const idx = local.transactions.findIndex((t) => t.id === id);
    if (idx < 0) return null;
    local.transactions[idx] = { ...local.transactions[idx], ...patch };
    return local.transactions[idx];
  });
}

export async function deleteTransaction(id: number): Promise<boolean> {
  const sb = getSupabaseClient();
  if (sb) {
    const { error } = await sb.from('transactions').delete().eq('id', id);
    if (error) throw new Error(`Supabase delete error: ${error.message}`);
    return true;
  }

  return mutateLocal(local => {
    const before = local.transactions.length;
    local.transactions = local.transactions.filter((t) => t.id !== id);
    return local.transactions.length !== before;
  });
}

export async function deleteTransactionsBatch(ids: number[]): Promise<number> {
  const uniqueIds = Array.from(new Set(ids.filter((id) => Number.isInteger(id) && id > 0)));
  if (uniqueIds.length === 0) return 0;

  const sb = getSupabaseClient();
  if (sb) {
    const CHUNK_SIZE = 500;
    for (let i = 0; i < uniqueIds.length; i += CHUNK_SIZE) {
      const chunk = uniqueIds.slice(i, i + CHUNK_SIZE);
      const { error } = await sb.from('transactions').delete().in('id', chunk);
      if (error) throw new Error(`Supabase batch delete error: ${error.message}`);
    }
    return uniqueIds.length;
  }

  return mutateLocal(local => {
    const idSet = new Set(uniqueIds);
    const before = local.transactions.length;
    local.transactions = local.transactions.filter((t) => !idSet.has(t.id));
    return before - local.transactions.length;
  });
}

function makeDedupKey(t: {
  date: string;
  type: TxType;
  amountCents: number;
  categoryId: string;
  note: string;
}): string {
  return `${t.date}|${t.type}|${t.amountCents}|${t.categoryId}|${t.note.trim()}`;
}

function planImport(items: CreateTxInput[], existing: Transaction[], skipDuplicates: boolean) {
  if (!skipDuplicates) return { toInsert: items, skippedDuplicates: 0 };
  const existingKeys = new Set(existing.map(makeDedupKey));
  const toInsert: CreateTxInput[] = [];
  let skippedDuplicates = 0;

  for (const item of items) {
    const key = makeDedupKey(item);
    if (existingKeys.has(key)) {
      skippedDuplicates++;
      continue;
    }
    existingKeys.add(key);
    toInsert.push(item);
  }

  return { toInsert, skippedDuplicates };
}

export async function importTransactions(
  items: CreateTxInput[],
  skipDuplicates = true,
): Promise<{ imported: Transaction[]; skippedDuplicates: number }> {
  if (items.length === 0) return { imported: [], skippedDuplicates: 0 };

  const sb = getSupabaseClient();
  if (!sb) {
    return mutateLocal(local => {
      const { toInsert, skippedDuplicates } = planImport(items, local.transactions, skipDuplicates);
      const nowIso = new Date().toISOString();
      const imported: Transaction[] = toInsert.map((item) => ({
        id: local.nextId++,
        type: item.type,
        amountCents: item.amountCents,
        categoryId: item.categoryId,
        date: item.date,
        note: item.note,
        createdAt: nowIso,
      }));
      local.transactions = [...imported, ...local.transactions];
      return { imported, skippedDuplicates };
    });
  }

  const dates = items.map(item => item.date).sort();
  const existing = skipDuplicates
    ? await fetchTransactions(sb, { start: dates[0], end: dates[dates.length - 1] })
    : [];
  const { toInsert, skippedDuplicates } = planImport(items, existing, skipDuplicates);
  const CHUNK_SIZE = 500;
  const imported: Transaction[] = [];
  for (let i = 0; i < toInsert.length; i += CHUNK_SIZE) {
    const chunk = toInsert.slice(i, i + CHUNK_SIZE).map((item) => ({
      type: item.type,
      amount_cents: item.amountCents,
      category_id: item.categoryId,
      occurred_on: item.date,
      note: item.note,
    }));

    const { data, error } = await sb
      .from('transactions')
      .insert(chunk)
      .select('id, type, amount_cents, category_id, occurred_on, note, created_at');

    if (error) throw new Error(`Supabase batch insert error: ${error.message}`);

    for (const row of data || []) {
      imported.push({
        id: Number(row.id),
        type: row.type as TxType,
        amountCents: Number(row.amount_cents),
        categoryId: String(row.category_id),
        date: String(row.occurred_on).slice(0, 10),
        note: String(row.note || ''),
        createdAt: row.created_at ? String(row.created_at) : undefined,
      });
    }
  }

  return { imported, skippedDuplicates };
}

export async function saveBudget(budget: BudgetSettings): Promise<BudgetSettings> {
  const clean = unpackBudgetRow(
    budget.monthlyCents,
    budget.categories,
    budget.monthlyOverrides,
    budget.recurringTemplates,
  );

  const sb = getSupabaseClient();
  if (sb) {
    const { error } = await sb.from('budgets').upsert(
      {
        id: 'default',
        monthly_cents: clean.monthlyCents,
        categories: packBudgetJson(clean),
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'id' },
    );
    if (error) throw new Error(`Supabase budget upsert error: ${error.message}`);
    return clean;
  }

  return mutateLocal(local => {
    local.budget = clean;
    return clean;
  });
}
