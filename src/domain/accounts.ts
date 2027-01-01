import { available, latestBalance, payHorizon, residual } from './calc';
import { MAIN_ACCOUNT, type Account, type AccountKind, type AppData, type Balance, type Cents, type Day, type OneOff } from './types';

export const KIND_LABEL: Record<AccountKind, string> = {
  corrente: 'Conto corrente',
  contanti: 'Contanti',
  accantonamento: 'Accantonamento',
  altro: 'Altro',
};

/** Icone tra cui scegliere, e quella di ogni tipo di conto quando non ne hai scelta una. */
export const ACCOUNT_ICONS = ['🏦', '💶', '🐷', '💳', '👛', '👨', '👩', '🏠', '🚗', '🎁', '✈️', '📈'];
export const KIND_ICON: Record<AccountKind, string> = { corrente: '🏦', contanti: '💶', accantonamento: '🐷', altro: '💳' };
export const accountIcon = (a: Account): string => a.icon || KIND_ICON[a.kind];

const MAIN: Account = { id: MAIN_ACCOUNT, name: 'Conto principale', kind: 'corrente', usable: true };

/** Elenco dei conti: il principale c'è sempre. */
export function listAccounts(d: AppData): Account[] {
  const mine = d.accounts ?? [];
  return mine.some((a) => a.id === MAIN_ACCOUNT) ? mine : [MAIN, ...mine];
}

export const hasMultipleAccounts = (d: AppData): boolean => listAccounts(d).length > 1;

/** Conto di una regola, voce o saldo; senza conto (o con un conto che non esiste più) vale il principale. */
export function accountIdOf(d: AppData, x: { accountId?: string }): string {
  return x.accountId && listAccounts(d).some((a) => a.id === x.accountId) ? x.accountId : MAIN_ACCOUNT;
}

export const accountName = (d: AppData, id: string): string => listAccounts(d).find((a) => a.id === id)?.name ?? 'conto';

/** Un trasferimento visto da un conto (o da tutti): due voci già pagate, una in uscita e una in entrata. */
function transferOneOffs(d: AppData, only?: string): OneOff[] {
  const out: OneOff[] = [];
  for (const t of d.transfers ?? []) {
    const from = accountIdOf(d, { accountId: t.from });
    const to = accountIdOf(d, { accountId: t.to });
    const base = { amount: t.amount, day: t.day, paid: true, paidOn: t.day, paidAt: t.at, transferId: t.id, ...(t.note ? { note: t.note } : {}) };
    if (!only || from === only) out.push({ ...base, id: `${t.id}:out`, name: `Trasferimento a ${accountName(d, to)}`, kind: 'expense' });
    if (!only || to === only) out.push({ ...base, id: `${t.id}:in`, name: `Trasferimento da ${accountName(d, from)}`, kind: 'income' });
  }
  return out;
}

/** I dati di un solo conto: i suoi saldi, regole, voci e trasferimenti. Si usano con tutti i calcoli di sempre. */
export function accountView(d: AppData, id: string): AppData {
  const rules = d.rules.filter((r) => accountIdOf(d, r) === id);
  const ruleIds = new Set(rules.map((r) => r.id));
  return {
    ...d,
    rules,
    overrides: d.overrides.filter((o) => ruleIds.has(o.ruleId)),
    oneOffs: [...d.oneOffs.filter((o) => accountIdOf(d, o) === id), ...transferOneOffs(d, id)],
    balances: d.balances.filter((b) => accountIdOf(d, b) === id),
  };
}

/** Tutti i conti insieme (per l'elenco): i trasferimenti compaiono come due voci. */
export function allView(d: AppData): AppData {
  return { ...d, oneOffs: [...d.oneOffs, ...transferOneOffs(d)] };
}

export interface AccountRow {
  account: Account;
  balance: Balance | undefined;
  residual: Cents | null;
  available: Cents | null;
}
export interface AccountsSummary {
  rows: AccountRow[];
  /** Somma dei conti che contano in Usabile (solo quelli con un saldo). */
  usableResidual: Cents;
  usableAvailable: Cents;
  upTo: Day;
  /** Conti che contano ma non hanno ancora un saldo. */
  missing: Account[];
}

/** Stato di ogni conto. Il giorno fino a cui si guardano le uscite (stipendio) è uno solo, per tutti i conti. */
export function accountsSummary(d: AppData, today: Day): AccountsSummary {
  const payDay = d.settings.payDay ?? 10;
  const upTo = payHorizon(d, today, payDay);
  const rows = listAccounts(d).map((account): AccountRow => {
    const view = accountView(d, account.id);
    return {
      account,
      balance: latestBalance(view),
      residual: residual(view, today, today),
      available: available(view, today, payDay, upTo)?.value ?? null,
    };
  });
  const counted = rows.filter((r) => r.account.usable && r.residual !== null);
  return {
    rows,
    usableResidual: counted.reduce((s, r) => s + (r.residual as number), 0),
    usableAvailable: counted.reduce((s, r) => s + (r.available as number), 0),
    upTo,
    missing: rows.filter((r) => r.account.usable && r.residual === null).map((r) => r.account),
  };
}

/**
 * Dati per Previsione, Simula e Accantonamento. Con un solo conto sono i dati di sempre. Con più conti sono la somma di quelli
 * che contano in Usabile: un unico saldo di oggi (la somma dei loro residui) e le loro regole e voci. Un trasferimento tra
 * un conto che conta e uno che non conta pesa come uscita o entrata.
 */
export function planData(d: AppData, today: Day): AppData {
  if (!hasMultipleAccounts(d)) return d;
  const usable = new Set(listAccounts(d).filter((a) => a.usable).map((a) => a.id));
  const sum = accountsSummary(d, today);
  const rules = d.rules.filter((r) => usable.has(accountIdOf(d, r)));
  const ruleIds = new Set(rules.map((r) => r.id));
  const counted = sum.rows.some((r) => r.account.usable && r.residual !== null);
  const transfers = transferOneOffs(d).filter((o) => {
    const t = (d.transfers ?? []).find((x) => x.id === o.transferId);
    if (!t) return false;
    const fromUsable = usable.has(accountIdOf(d, { accountId: t.from }));
    const toUsable = usable.has(accountIdOf(d, { accountId: t.to }));
    return fromUsable !== toUsable && (o.kind === 'expense' ? fromUsable : toUsable);
  });
  return {
    ...d,
    rules,
    overrides: d.overrides.filter((o) => ruleIds.has(o.ruleId)),
    oneOffs: [...d.oneOffs.filter((o) => usable.has(accountIdOf(d, o))), ...transfers],
    balances: counted ? [{ value: sum.usableResidual, day: today, at: new Date().toISOString() }] : [],
  };
}
