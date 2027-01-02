export type Day = string; // 'YYYY-MM-DD'
export type Cents = number; // intero
export type Kind = 'income' | 'expense';

/** Conto di riferimento: ci finiscono regole, voci e saldi senza conto. Non si elimina. */
export const MAIN_ACCOUNT = 'a-principale';
export type AccountKind = 'corrente' | 'contanti' | 'accantonamento' | 'altro';
export interface Account {
  id: string;
  name: string;
  kind: AccountKind;
  /** Conta nella somma "Usabile" (i soldi che puoi spendere). */
  usable: boolean;
  /** Emoji scelta per il conto; senza, si usa quella del tipo. */
  icon?: string;
}
/** Soldi spostati da un conto all'altro (prelievo, versamento): non è una spesa né un'entrata. */
export interface Transfer {
  id: string;
  from: string;
  to: string;
  amount: Cents;
  day: Day;
  note?: string;
  /** Istante in cui l'hai registrato: dice se è dopo o prima dell'ultimo saldo di ciascun conto. */
  at: string;
}

export interface Rule {
  id: string;
  name: string;
  kind: Kind;
  amount: Cents;
  variable: boolean;
  /** senza DTSTART, es. 'FREQ=MONTHLY;BYMONTHDAY=24' */
  rrule: string;
  start: Day;
  end?: Day;
  active: boolean;
  /** Addebito (uscita) o accredito (entrata) automatico sul conto: alla data risulta già pagato/incassato. */
  autoDebit?: boolean;
  /** Importo per mese ('1'-'12'), ad esempio per le bollette: ha la precedenza su `amount` e sulla media. */
  monthAmounts?: Record<string, Cents>;
  /** Gruppo scelto dall'utente (vedi AppData.groups). Senza gruppo, la regola va nei gruppi automatici. */
  groupId?: string;
  /** Per cosa sono i soldi (vedi AppData.categories). Indipendente dal gruppo. */
  categoryId?: string;
  /** Descrizione libera (facoltativa). */
  note?: string;
  /** Conto su cui pesa (assente = principale). */
  accountId?: string;
  /**
   * Solo stima per la previsione: non compare in Mese e non tocca saldo, Usabile, arretrati o spese varie.
   * Pesa solo sui giorni futuri di Previsione, Simula e Accantonamento.
   */
  forecastOnly?: boolean;
  /** Addebito spostato per festivo: se il saldo è inserito il giorno della scadenza originale (o dopo) è già nel saldo. */
  inBalanceOnDue?: boolean;
}
export interface Category {
  id: string;
  name: string;
}
/** Spesa catturata da una notifica, in attesa di conferma. */
export interface Capture {
  id: string;
  name: string;
  amount: Cents;
  kind: Kind;
  day: Day;
  time?: string;
  card?: string;
  source?: string;
  accountId?: string;
  createdAt: string;
}
export interface RuleGroup {
  id: string;
  name: string;
}
export interface Override {
  ruleId: string;
  day: Day;
  amount?: Cents;
  paid?: boolean;
  /** Giorno in cui hai spuntato "pagata": conta per il residuo al posto della scadenza. */
  paidOn?: Day;
  /** Istante preciso della spunta: serve a capire se è successa prima o dopo l'ultimo saldo. */
  paidAt?: string;
  skipped?: boolean;
}
export interface OneOff {
  id: string;
  name: string;
  kind: Kind;
  amount: Cents;
  day: Day;
  paid: boolean;
  paidOn?: Day;
  paidAt?: string;
  categoryId?: string;
  /** Descrizione libera (facoltativa). */
  note?: string;
  accountId?: string;
  /** Solo nelle voci calcolate dai trasferimenti: non si salva. */
  transferId?: string;
}
export interface Balance {
  value: Cents;
  day: Day;
  /** Istante in cui hai inserito il saldo (assente nei saldi vecchi). */
  at?: string;
  /** Conto del saldo (assente = principale). */
  accountId?: string;
}
export interface Settings {
  varieEnabled: boolean;
  varieDailyDefault: Cents;
  /** Spese varie al mese scelte a mano: se presente sostituisce la stima dai saldi. */
  varieMonthly?: Cents;
  /** Da dove viene la stima delle spese varie quando non c'è un importo scelto a mano (assente = dai saldi). */
  varieSource?: 'saldi' | 'registrate';
  /** Con la fonte "registrate": le singole spese sopra questa cifra non contano (es. il dentista). */
  varieMaxItem?: Cents;
  /** Con la fonte "registrate": categorie ('__none' = senza categoria) da non contare. Assente = quelle che hanno già regole di uscita. */
  varieExcluded?: string[];
  backupReminderDays: number;
  lastBackupAt?: string;
  /** Giorno del mese in cui arriva lo stipendio (1-28, default 10). */
  payDay?: number;
  /** Regola di entrata dello stipendio: se scelta, il riferimento di "Usabile" è la sua prossima occorrenza non ancora arrivata. */
  salaryRuleId?: string;
  /** Somma da tenere sempre sul conto: il calcolo dell'accantonamento non scende sotto questa cifra. */
  savingsMargin?: Cents;
  /** Mesi ('YYYY-MM') da non usare per accantonare. */
  savingsSkipMonths?: string[];
}
export interface AppData {
  schemaVersion: 1;
  updatedAt: string;
  rules: Rule[];
  /** Conti (il principale c'è sempre). */
  accounts?: Account[];
  transfers?: Transfer[];
  groups?: RuleGroup[];
  /** I gruppi predefiniti (Entrate, Uscite con addebito automatico, Altre uscite) sono stati creati. */
  defaultGroupsSeeded?: boolean;
  categories?: Category[];
  /** Le categorie standard sono state create. */
  defaultCategoriesSeeded?: boolean;
  /** Spese catturate dalle notifiche, da confermare. */
  captures?: Capture[];
  /** Ultimi pagamenti già visti (confermati o scartati), per non rientrare due volte. */
  captureLog?: Array<{ amount: Cents; day: Day; time?: string }>;
  /** Esercente (chiave) -> categoria scelta l'ultima volta. */
  merchantCategories?: Record<string, string>;
  /** Obiettivo di risparmio (es. la comunione): importo da avere entro il giorno indicato. */
  goal?: SavingsGoal;
  overrides: Override[];
  oneOffs: OneOff[];
  balances: Balance[];
  settings: Settings;
}
export interface SavingsGoal {
  name: string;
  amount: Cents;
  day: Day;
}
export interface Item {
  key: string;
  ruleId?: string;
  oneOffId?: string;
  name: string;
  kind: Kind;
  day: Day;
  /** Scadenza della regola, se l'addebito automatico è stato spostato al giorno lavorativo successivo (festivo o fine settimana). */
  dueDay?: Day;
  amount: Cents;
  estimated: boolean;
  paid: boolean;
  paidOn?: Day;
  paidAt?: string;
  skipped: boolean;
  autoDebit?: boolean;
  inBalanceOnDue?: boolean;
  categoryId?: string;
  note?: string;
  accountId?: string;
  transferId?: string;
  /** Importo fisso (regola non variabile o voce inserita): non si modifica dall'elenco. */
  locked?: boolean;
}
export interface ForecastPoint {
  day: Day;
  balance: Cents;
}
