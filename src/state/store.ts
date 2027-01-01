import { signal } from '@preact/signals';
import { latestBalance } from '../domain/calc';
import { type CaptureDraft, isDuplicateCapture, merchantKey } from '../domain/captures';
import { todayLocal } from '../domain/days';
import { accountView, listAccounts } from '../domain/accounts';
import { type Account, type AccountKind, type AppData, type Cents, type Day, type Item, type Kind, MAIN_ACCOUNT, type OneOff, type Override } from '../domain/types';
import { emptyData, ensureDefaults } from '../storage/backup';
import type { Repo } from '../storage/repo';

export const data = signal<AppData>(emptyData());
export const ready = signal(false);
export const syncStatus = signal<'idle' | 'syncing' | 'offline' | 'conflict' | 'error'>('idle');

let repoRef: Repo | null = null;
let syncHook: (() => void) | null = null;

/** Collegato dalla schermata Impostazioni / avvio: chiamato dopo ogni modifica. */
export function setSyncHook(fn: (() => void) | null) {
  syncHook = fn;
}

export function getRepo(): Repo | null {
  return repoRef;
}

export async function initStore(repo: Repo): Promise<void> {
  repoRef = repo;
  const loaded = await repo.load();
  data.value = ensureDefaults(loaded);
  if (data.value !== loaded) await repo.save(data.value);
  ready.value = true;
}

export async function mutate(fn: (d: AppData) => AppData): Promise<void> {
  const next: AppData = ensureDefaults({ ...fn(data.value), updatedAt: new Date().toISOString() });
  data.value = next;
  await repoRef?.save(next);
  syncHook?.();
}

/** Saldo di un conto (senza `accountId` il principale). Per il principale il campo non si scrive: i dati restano uguali a prima. */
export function addBalance(value: Cents, day: Day = todayLocal(), accountId: string = MAIN_ACCOUNT): Promise<void> {
  const same = (d: AppData, b: { accountId?: string }) => (b.accountId && listAccounts(d).some((a) => a.id === b.accountId) ? b.accountId : MAIN_ACCOUNT) === accountId;
  return mutate((d) => ({
    ...d,
    balances: [...d.balances.filter((b) => !(b.day === day && same(d, b))), { value, day, at: new Date().toISOString(), ...(accountId !== MAIN_ACCOUNT ? { accountId } : {}) }],
  }));
}

const dropUndefined = <T extends object>(o: T): T =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

function upsertOverride(d: AppData, item: Item, patch: Partial<Override>): AppData {
  const ruleId = item.ruleId as string;
  const due = item.dueDay ?? item.day; // gli override restano sulla scadenza della regola, anche se l'addebito è spostato
  const rest = d.overrides.filter((o) => !(o.ruleId === ruleId && o.day === due));
  const prev = d.overrides.find((o) => o.ruleId === ruleId && o.day === due);
  return { ...d, overrides: [...rest, dropUndefined({ ...prev, ruleId, day: due, ...patch })] };
}

/** Giorno e istante del pagamento: l'istante dice se è avvenuto prima o dopo l'ultimo saldo. */
export const paidStamp = () => ({ paidOn: todayLocal(), paidAt: new Date().toISOString() });
const noStamp = { paidOn: undefined, paidAt: undefined };

export function setPaid(item: Item, paid: boolean): Promise<void> {
  const stamp = paid ? paidStamp() : noStamp;
  if (item.oneOffId) {
    return mutate((d) => ({
      ...d,
      oneOffs: d.oneOffs.map((o) => (o.id === item.oneOffId ? dropUndefined({ ...o, paid, ...stamp }) : o)),
    }));
  }
  return mutate((d) => upsertOverride(d, item, { paid, ...stamp }));
}

/**
 * Voce automatica arrivata prima della data. Se l'ultimo saldo la comprende già vale la data di quel saldo (non si somma di nuovo);
 * altrimenti vale il momento di adesso, come una spunta.
 */
export function setEarly(item: Item, inBalance: boolean): Promise<void> {
  const bal = latestBalance(accountView(data.value, item.accountId ?? MAIN_ACCOUNT));
  const stamp = inBalance && bal ? { paidOn: bal.day, paidAt: undefined } : paidStamp();
  return mutate((d) => upsertOverride(d, item, { paid: true, ...stamp }));
}

/** Scambio sincrono: se nel frattempo c'è stata una modifica locale non sovrascrive nulla. */
export async function applyRemote(remote: AppData, expectedLocalUpdatedAt: string): Promise<boolean> {
  if (data.value.updatedAt !== expectedLocalUpdatedAt) return false;
  data.value = ensureDefaults(remote);
  await repoRef?.save(data.value);
  return true;
}

/** "Non dovuta / già sistemata": l'occorrenza esce da elenchi e calcoli. */
export function setSkipped(item: Item, skipped: boolean): Promise<void> {
  return mutate((d) => upsertOverride(d, item, { skipped }));
}

export function setItemAmount(item: Item, amount: Cents): Promise<void> {
  if (item.oneOffId) {
    return mutate((d) => ({ ...d, oneOffs: d.oneOffs.map((o) => (o.id === item.oneOffId ? { ...o, amount } : o)) }));
  }
  return mutate((d) => upsertOverride(d, item, { amount }));
}

const cleanName = (n: string) => n.trim();

export function addGroup(name: string): Promise<void> {
  return mutate((d) => ({ ...d, groups: [...(d.groups ?? []), { id: crypto.randomUUID(), name: cleanName(name) }] }));
}

export function renameGroup(id: string, name: string): Promise<void> {
  return mutate((d) => ({ ...d, groups: (d.groups ?? []).map((g) => (g.id === id ? { ...g, name: cleanName(name) } : g)) }));
}

/** Elimina il gruppo. Con `keepRules` le sue regole restano, senza gruppo; altrimenti spariscono con le loro correzioni. */
export function deleteGroup(id: string, keepRules = true): Promise<void> {
  return mutate((d) => {
    const doomed = new Set(keepRules ? [] : d.rules.filter((r) => r.groupId === id).map((r) => r.id));
    return {
      ...d,
      groups: (d.groups ?? []).filter((g) => g.id !== id),
      rules: d.rules
        .filter((r) => !doomed.has(r.id))
        .map((r) => {
          if (r.groupId !== id) return r;
          const { groupId: _drop, ...rest } = r;
          return rest;
        }),
      overrides: d.overrides.filter((o) => !doomed.has(o.ruleId)),
    };
  });
}

/** Sposta una regola in un altro gruppo; senza `groupId` la toglie dal gruppo. */
export function moveRuleToGroup(ruleId: string, groupId: string | undefined): Promise<void> {
  return mutate((d) => ({
    ...d,
    rules: d.rules.map((r) => {
      if (r.id !== ruleId) return r;
      const { groupId: _drop, ...rest } = r;
      return groupId ? { ...rest, groupId } : rest;
    }),
  }));
}

export function addCategory(name: string): Promise<void> {
  return mutate((d) => ({ ...d, categories: [...(d.categories ?? []), { id: crypto.randomUUID(), name: name.trim() }] }));
}

export function renameCategory(id: string, name: string): Promise<void> {
  return mutate((d) => ({ ...d, categories: (d.categories ?? []).map((c) => (c.id === id ? { ...c, name: name.trim() } : c)) }));
}

/** Le regole e le voci della categoria restano, senza categoria. */
export function deleteCategory(id: string): Promise<void> {
  const clear = <T extends { categoryId?: string }>(x: T): T => {
    if (x.categoryId !== id) return x;
    const { categoryId: _drop, ...rest } = x;
    return rest as T;
  };
  return mutate((d) => ({
    ...d,
    categories: (d.categories ?? []).filter((c) => c.id !== id),
    rules: d.rules.map(clear),
    oneOffs: d.oneOffs.map(clear),
  }));
}

const LOG_MAX = 100;

/** Aggiunge una spesa catturata. Restituisce false se è un doppione di una già vista. */
export async function addCapture(draft: CaptureDraft): Promise<boolean> {
  const d = data.value;
  if ([...(d.captures ?? []), ...(d.captureLog ?? [])].some((k) => isDuplicateCapture(k, draft))) return false;
  await mutate((x) => ({ ...x, captures: [...(x.captures ?? []), { ...draft, id: crypto.randomUUID(), createdAt: new Date().toISOString() }] }));
  return true;
}

function withoutCapture(d: AppData, id: string): AppData {
  const c = (d.captures ?? []).find((x) => x.id === id);
  if (!c) return d;
  return {
    ...d,
    captures: (d.captures ?? []).filter((x) => x.id !== id),
    captureLog: [...(d.captureLog ?? []), { amount: c.amount, day: c.day, ...(c.time ? { time: c.time } : {}) }].slice(-LOG_MAX),
  };
}

/** Conferma: diventa una voce già pagata (o incassata) e si ricorda la categoria di quell'esercente. */
export function confirmCapture(
  id: string,
  edit: { name: string; amount: Cents; kind: Kind; day: Day; categoryId?: string },
): Promise<void> {
  return mutate((d) => {
    const base = withoutCapture(d, id);
    if (base === d) return d;
    const name = edit.name.trim();
    const key = merchantKey(name);
    return {
      ...base,
      oneOffs: [
        ...base.oneOffs,
        { id: crypto.randomUUID(), name, kind: edit.kind, amount: edit.amount, day: edit.day, paid: true, ...paidStamp(), ...(edit.categoryId ? { categoryId: edit.categoryId } : {}) },
      ],
      ...(edit.categoryId && key ? { merchantCategories: { ...(d.merchantCategories ?? {}), [key]: edit.categoryId } } : {}),
    };
  });
}

export function discardCapture(id: string): Promise<void> {
  return mutate((d) => withoutCapture(d, id));
}

export function updateOneOff(id: string, patch: Partial<Omit<OneOff, 'id'>>): Promise<void> {
  return mutate((d) => ({ ...d, oneOffs: d.oneOffs.map((o) => (o.id === id ? dropUndefined({ ...o, ...patch }) : o)) }));
}

export function deleteOneOff(id: string): Promise<void> {
  return mutate((d) => ({ ...d, oneOffs: d.oneOffs.filter((o) => o.id !== id) }));
}

/** Elimina la regola e le correzioni (importi, spunte) fatte sulle sue occorrenze. */
export function deleteRule(id: string): Promise<void> {
  return mutate((d) => ({
    ...d,
    rules: d.rules.filter((r) => r.id !== id),
    overrides: d.overrides.filter((o) => o.ruleId !== id),
  }));
}

export function addOneOff(o: Omit<OneOff, 'id'>): Promise<void> {
  return mutate((d) => ({ ...d, oneOffs: [...d.oneOffs, { ...o, id: crypto.randomUUID() }] }));
}

export function addAccount(name: string, kind: AccountKind, usable: boolean, icon?: string): Promise<void> {
  return mutate((d) => ({ ...d, accounts: [...listAccounts(d), { id: crypto.randomUUID(), name: name.trim(), kind, usable, ...(icon ? { icon } : {}) }] }));
}

export function updateAccount(id: string, patch: Partial<Omit<Account, 'id'>>): Promise<void> {
  return mutate((d) => ({
    ...d,
    accounts: listAccounts(d).map((a) => (a.id === id ? { ...a, ...patch, ...(patch.name !== undefined ? { name: patch.name.trim() } : {}) } : a)),
  }));
}

/**
 * Elimina un conto (il principale no). Con `moveTo` regole, voci, spese da confermare e trasferimenti passano a quel conto;
 * senza (`null`) spariscono con il conto. I saldi del conto eliminato spariscono sempre: non hanno senso su un altro conto.
 */
export function deleteAccount(id: string, moveTo: string | null): Promise<void> {
  if (id === MAIN_ACCOUNT) return Promise.resolve();
  return mutate((d) => {
    const mine = (x: { accountId?: string }) => x.accountId === id;
    const doomedRules = new Set(moveTo ? [] : d.rules.filter(mine).map((r) => r.id));
    const retarget = <T extends { accountId?: string }>(x: T): T => {
      if (!mine(x)) return x;
      const { accountId: _drop, ...rest } = x;
      return (moveTo && moveTo !== MAIN_ACCOUNT ? { ...rest, accountId: moveTo } : rest) as T;
    };
    return {
      ...d,
      accounts: listAccounts(d).filter((a) => a.id !== id),
      rules: d.rules.filter((r) => !doomedRules.has(r.id)).map(retarget),
      overrides: d.overrides.filter((o) => !doomedRules.has(o.ruleId)),
      oneOffs: d.oneOffs.filter((o) => moveTo || !mine(o)).map(retarget),
      captures: (d.captures ?? []).map(retarget),
      balances: d.balances.filter((b) => !mine(b)),
      transfers: (d.transfers ?? [])
        .filter((t) => moveTo !== null && (t.from === id || t.to === id) ? (t.from === id ? t.to : t.from) !== moveTo : t.from !== id && t.to !== id)
        .map((t) => ({ ...t, from: t.from === id ? (moveTo as string) : t.from, to: t.to === id ? (moveTo as string) : t.to })),
    };
  });
}

export function addTransfer(t: { from: string; to: string; amount: Cents; day: Day; note?: string }): Promise<void> {
  if (t.from === t.to || t.amount <= 0) return Promise.resolve();
  return mutate((d) => ({
    ...d,
    transfers: [...(d.transfers ?? []), { id: crypto.randomUUID(), from: t.from, to: t.to, amount: t.amount, day: t.day, ...(t.note ? { note: t.note } : {}), at: new Date().toISOString() }],
  }));
}

export function deleteTransfer(id: string): Promise<void> {
  return mutate((d) => ({ ...d, transfers: (d.transfers ?? []).filter((t) => t.id !== id) }));
}
