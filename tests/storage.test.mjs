import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile, unlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';

// Resolve DATA_DIR in a disposable directory, never in the developer's ledger.
const original = process.cwd();
const root = await mkdtemp(join(tmpdir(), 'ledger-test-'));
process.chdir(root);
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
const db = await import('../src/lib/storage.ts');
const file = join(root, 'data', 'ledger.json');
const backup = file + '.bak';
const item = { type: 'expense', categoryId: 'c_shucai', amountCents: 123, date: '2024-02-29', note: '菜' };
const read = path => readFile(path, 'utf8');

beforeEach(async () => {
  await rm(join(root, 'data'), { recursive: true, force: true });
});

after(async () => {
  process.chdir(original);
  await rm(root, { recursive: true, force: true });
});

test('首次创建、编辑、筛选闰月、单笔和批量删除', async () => {
  assert.deepEqual((await db.getSnapshot()).transactions, []);
  const a = await db.createTransaction(item);
  const b = await db.createTransaction({ ...item, date: '2024-03-01' });
  const updated = await db.updateTransaction(a.id, { note: '午餐' });
  const month = await db.getSnapshot({ start: '2024-02-01', end: '2024-02-29' });
  assert.deepEqual(month.transactions, [updated]);
  assert.equal(await db.deleteTransaction(a.id), true);
  assert.equal(await db.deleteTransactionsBatch([a.id, b.id, b.id]), 1);
  assert.deepEqual((await db.getSnapshot()).transactions, []);
});

test('备份为写入前的原文，主文件损坏或缺失时保留两份文件', async () => {
  await db.createTransaction(item);
  const first = await read(file);
  await db.createTransaction(item);
  assert.equal(await read(backup), first);
  for (const raw of ['{', '{}', '{"transactions":[null]}', '{"transactions":[],"budget":[]}']) {
    await writeFile(file, raw);
    await assert.rejects(db.getSnapshot(), /格式异常/);
    await assert.rejects(db.createTransaction(item), /格式异常/);
    assert.equal(await read(file), raw);
    assert.equal(await read(backup), first);
  }
  await unlink(file);
  await assert.rejects(db.createTransaction(item), /缺失/);
  assert.equal(await read(backup), first);
  await writeFile(file, first);
  assert.equal((await db.createTransaction(item)).id, 2);
});

test('备份写入失败时不能替换主账本，失败后锁会释放', async () => {
  await db.createTransaction(item);
  const originalData = await read(file);
  await mkdir(backup + '.tmp');
  await assert.rejects(db.createTransaction(item));
  assert.equal(await read(file), originalData);
  await rm(backup + '.tmp', { recursive: true });
  assert.equal((await db.createTransaction(item)).id, 2);
});

test('并发写入不丢流水，导入在锁内判重', async () => {
  await Promise.all(Array.from({ length: 10 }, (_, i) => db.createTransaction({ ...item, note: String(i) })));
  const results = await Promise.all([db.importTransactions([item, item]), db.importTransactions([item])]);
  assert.equal(results.reduce((n, r) => n + r.skippedDuplicates, 0), 2);
  const { transactions } = await db.getSnapshot();
  assert.equal(transactions.length, 11);
  assert.equal(new Set(transactions.map(t => t.id)).size, 11);
  assert.equal((await db.importTransactions([item, item], false)).imported.length, 2);
});

test('旧账本缺少预算和计数器时仍能读取，分月预算和固定模板可往返保存', async () => {
  await db.createTransaction(item);
  await writeFile(file, JSON.stringify({ transactions: [{ ...item, id: 42 }] }));
  assert.equal((await db.createTransaction(item)).id, 43);
  const budget = {
    monthlyCents: 30000, monthlyOverrides: { '2024-02': 0 }, categories: { c_shucai: 500 },
    recurringTemplates: [{ id: 'r', type: 'expense', categoryId: 'c_shucai', amountCents: 100, dayOfMonth: 3, note: '' }],
  };
  await db.saveBudget(budget);
  assert.deepEqual(await db.getBudget(), budget);
});

test('模拟 Supabase 验证预算独立查询、分页、日期过滤和按需判重', async t => {
  const queries = [];
  const row = { type: item.type, amount_cents: 123, category_id: item.categoryId, occurred_on: item.date, note: item.note };
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    queries.push(url);
    res.setHeader('Content-Type', 'application/json');
    if (url.pathname.endsWith('/budgets')) return res.end('[]');
    const count = req.method === 'POST' || url.searchParams.get('offset') === '1000' ? 1 : 1000;
    res.end(JSON.stringify(Array.from({ length: count }, (_, i) => ({ ...row, id: 1001 - Number(url.searchParams.get('offset')) - i }))));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.close();
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  });
  process.env.SUPABASE_URL = 'http://127.0.0.1:' + server.address().port;
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'mock';
  await db.getBudget();
  assert.equal(queries.length, 1);
  assert.equal(queries[0].pathname, '/rest/v1/budgets');
  const data = await db.getSnapshot({ start: '2024-02-01', end: item.date });
  assert.equal(data.transactions.length, 1001);
  assert.deepEqual(queries.at(-1).searchParams.getAll('occurred_on'), ['gte.2024-02-01', 'lte.2024-02-29']);
  assert.equal((await db.importTransactions([item])).skippedDuplicates, 1);
  assert.deepEqual(queries.at(-1).searchParams.getAll('occurred_on'), ['gte.2024-02-29', 'lte.2024-02-29']);
  const before = queries.length;
  await db.importTransactions([item], false);
  assert.equal(queries.length, before + 1);
});
