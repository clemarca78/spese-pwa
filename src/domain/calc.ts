import { addDays } from './days';
import { buildItems } from './items';
import { expandRule } from './recurrence';
import type { AppData, Balance, Cents, Day, Item, Rule } from './types';

export function latestBalance(data: AppData): Balance | undefined {
  return [...data.balances].sort((a, b) => a.day.localeCompare(b.day)).at(-1);
}

/**
 * Un pagamento pesa sul residuo se è avvenuto dopo l'ultimo saldo. Con l'istante (paidAt) si distingue anche
 * dentro lo stesso giorno; le voci vecchie, senza istante, valgono alla data (paidOn o scadenza).
 */
export function alreadyInBalance(i: Item, bal: Balance): boolean {
  return !!i.inBalanceOnDue && !!i.dueDay && i.dueDay <= bal.day && !i.paidAt;
}

export function paidAfterBalance(i: Item, bal: Balance): boolean {
  if (alreadyInBalance(i, bal)) return false;
  if (i.paidAt) return bal.at ? i.paidAt >= bal.at : (i.paidOn ?? i.day) >= bal.day;
  return (i.paidOn ?? i.day) > bal.day;
}

/**
 * Residuo = saldo − uscite pagate dopo il saldo + entrate incassate dopo il saldo.
 * Conta il giorno in cui hai spuntato "pagata" (paidOn), altrimenti la scadenza, fino a `min(until, today)`.
 */
export function residual(data: AppData, until: Day, today: Day): Cents | null {
  const bal = latestBalance(data);
  if (!bal) return null;
  const cutoff = until < today ? until : today;
  let total = bal.value;
  // le rate arretrate si possono pagare molto dopo la scadenza: si guarda indietro di un anno
  for (const i of buildItems(data, addDays(bal.day, -366), addDays(cutoff, 366), today)) {
    if (i.skipped) continue;
    if (i.paid) {
      const when = i.paidOn ?? i.day; // le voci vecchie senza paidOn valgono alla scadenza
      if (paidAfterBalance(i, bal) && when <= cutoff) total += i.kind === 'income' ? i.amount : -i.amount;
    }
  }
  return total;
}

export interface Available {
  value: Cents;
  /** Giorno dello stipendio fino al quale si tolgono le uscite. */
  upTo: Day;
  /** Uscite non ancora pagate (dopo il saldo, prima di `upTo`) tolte dal residuo. */
  debits: Item[];
}

/** Prossimo `payDay` del mese strettamente dopo `today`. */
export function nextPayDay(today: Day, payDay: number): Day {
  const [y, m] = today.split('-').map(Number);
  const dd = String(payDay).padStart(2, '0');
  const thisMonth = `${today.slice(0, 7)}-${dd}`;
  if (thisMonth > today) return thisMonth;
  const ny = m === 12 ? y + 1 : y;
  const nm = m === 12 ? 1 : m + 1;
  return `${ny}-${String(nm).padStart(2, '0')}-${dd}`;
}

/** Prossima occorrenza non ancora arrivata della regola dello stipendio scelta nelle impostazioni, se c'è. */
function salaryHorizon(data: AppData, today: Day): Day | undefined {
  const id = data.settings.salaryRuleId;
  const rule = id ? data.rules.find((r) => r.id === id && r.kind === 'income' && r.active) : undefined;
  if (!rule) return undefined;
  return buildItems(data, addDays(today, 1), addDays(today, 400), today).find((i) => i.ruleId === rule.id && !i.skipped && !i.paid)?.day;
}

/** Giorno fino al quale si guardano le uscite: prossimo stipendio (regola scelta) o giorno di riferimento. */
export function payHorizon(data: AppData, today: Day, payDay: number): Day {
  return salaryHorizon(data, today) ?? nextPayDay(today, payDay);
}

/**
 * Disponibile da spendere = residuo − tutte le uscite non ancora pagate (ricorrenti e segnate)
 * dopo il saldo e prima del prossimo giorno dello stipendio (quel giorno arrivano i soldi). Le entrate previste non si
 * sommano finché non le incassi: serve a non andare in negativo prima dello stipendio.
 */
export function available(data: AppData, today: Day, payDay: number, horizon?: Day): Available | null {
  const bal = latestBalance(data);
  const res = residual(data, today, today);
  if (!bal || res === null) return null;
  const upTo = horizon ?? payHorizon(data, today, payDay);
  const debits = buildItems(data, addDays(bal.day, 1), addDays(upTo, -1), today).filter((i) => i.kind === 'expense' && !i.paid && !i.skipped && !alreadyInBalance(i, bal));
  return { value: res - debits.reduce((s, i) => s + i.amount, 0), upTo, debits };
}

/** Uscite fisse attive, occorrenze nei prossimi 365 giorni × importo ÷ 12. */
export function monthlyFixedCost(rules: Rule[], today: Day): Cents {
  const to = addDays(today, 364);
  let total = 0;
  for (const r of rules) {
    if (r.kind !== 'expense' || r.variable || r.forecastOnly) continue;
    total += expandRule(r, today, to).length * r.amount;
  }
  return Math.round(total / 12);
}
