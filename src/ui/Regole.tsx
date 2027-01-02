import { useState } from 'preact/hooks';
import { accountName, hasMultipleAccounts, listAccounts } from '../domain/accounts';
import { addDays, todayLocal } from '../domain/days';
import { formatEuro, parseEuro } from '../domain/money';
import { effectiveDay } from '../domain/items';
import { expandRule } from '../domain/recurrence';
import { buildRrule, parseRrule, validateSpec, type RecurrenceSpec } from '../domain/ruleBuilder';
import { type Kind, MAIN_ACCOUNT, type Rule } from '../domain/types';
import { defaultGroupId } from '../storage/backup';
import { addGroup, data, deleteGroup, deleteRule, moveRuleToGroup, mutate, renameGroup } from '../state/store';

const WD_LABEL = ['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab', 'Dom'];
const MONTH_LABEL = ['Gen', 'Feb', 'Mar', 'Apr', 'Mag', 'Giu', 'Lug', 'Ago', 'Set', 'Ott', 'Nov', 'Dic'];
const WOM: Array<[number, string]> = [[1, '1ª'], [2, '2ª'], [3, '3ª'], [4, '4ª'], [-1, 'ultima']];
const fmtDay = (d: string) => d.split('-').reverse().join('/');

function toggle(list: number[] | undefined, v: number): number[] {
  const l = list ?? [];
  return l.includes(v) ? l.filter((x) => x !== v) : [...l, v].sort((a, b) => a - b);
}

function nextDates(rule: Rule, n: number): string[] {
  const today = todayLocal();
  const from = rule.start > today ? rule.start : today;
  return expandRule(rule, from, addDays(from, 366 * 5)).map((x) => effectiveDay(rule, x)).filter((x) => x >= today).slice(0, n);
}

const autoLabel = (k: Kind) => (k === 'income' ? 'Accredito automatico sul conto' : 'Addebito automatico sul conto');
const EMPTY_SPEC: RecurrenceSpec = { freq: 'monthly', interval: 1, monthDay: 1 };

export function Regole() {
  const [view, setView] = useState<'list' | 'form'>('list');
  const [query, setQuery] = useState('');
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<Kind>('expense');
  const [amount, setAmount] = useState('');
  const [variable, setVariable] = useState(false);
  const [autoDebit, setAutoDebit] = useState(false);
  const [forecastOnly, setForecastOnly] = useState(false);
  const [inBalanceOnDue, setInBalanceOnDue] = useState(false);
  const [perMonth, setPerMonth] = useState(false);
  const [monthVals, setMonthVals] = useState<Record<number, string>>({});
  const [spec, setSpec] = useState<RecurrenceSpec>(EMPTY_SPEC);
  const [start, setStart] = useState(todayLocal());
  const [end, setEnd] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [groupId, setGroupId] = useState('');
  const [groupTouched, setGroupTouched] = useState(false);
  const [categoryId, setCategoryId] = useState('');
  const [note, setNote] = useState('');
  const [accountId, setAccountId] = useState(MAIN_ACCOUNT);
  const [newGroup, setNewGroup] = useState('');
  const [groupError, setGroupError] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const cents = parseEuro(amount);
  const specError = validateSpec(spec);
  const preview: string[] = (() => {
    if (specError) return [];
    return nextDates(
      { id: 'p', name, kind, amount: 0, variable, rrule: buildRrule(spec), start, end: end || undefined, active: true },
      6,
    );
  })();

  function reset() {
    setEditingId(null); setName(''); setAmount(''); setVariable(false); setAutoDebit(false); setInBalanceOnDue(false); setForecastOnly(false); setPerMonth(false); setMonthVals({}); setKind('expense'); setGroupId(''); setGroupTouched(false); setCategoryId(''); setNote(''); setAccountId(MAIN_ACCOUNT);
    setSpec(EMPTY_SPEC); setStart(todayLocal()); setEnd(''); setError(null); setView('list');
  }

  function edit(r: Rule) {
    setEditingId(r.id); setName(r.name); setKind(r.kind);
    setAmount((r.amount / 100).toFixed(2).replace('.', ',')); setVariable(r.variable); setAutoDebit(r.autoDebit ?? false); setInBalanceOnDue(r.inBalanceOnDue ?? false); setForecastOnly(r.forecastOnly ?? false); setGroupId(r.groupId ?? ''); setGroupTouched(true); setCategoryId(r.categoryId ?? ''); setNote(r.note ?? ''); setAccountId(r.accountId ?? MAIN_ACCOUNT);
    setPerMonth(!!r.monthAmounts);
    setMonthVals(Object.fromEntries(Object.entries(r.monthAmounts ?? {}).map(([m, c]) => [Number(m), (c / 100).toFixed(2).replace('.', ',')])));
    setSpec(parseRrule(r.rrule)); setStart(r.start); setEnd(r.end ?? ''); setError(null); setView('form');
  }

  function save() {
    const problem =
      specError ?? (!name.trim() ? 'Scrivi un nome.' : cents === null ? 'Importo non valido.' : null);
    if (problem) return setError(problem);
    let monthAmounts: Record<string, number> | undefined;
    if (perMonth && spec.months?.length) {
      monthAmounts = {};
      for (const m of spec.months) {
        const c = parseEuro(monthVals[m] ?? amount);
        if (c === null) return setError(`Importo non valido per ${MONTH_LABEL[m - 1]}.`);
        monthAmounts[String(m)] = c;
      }
    }
    const rule: Rule = {
      id: editingId ?? crypto.randomUUID(),
      name: name.trim(), kind, amount: cents as number, variable,
      rrule: buildRrule(spec), start, ...(end ? { end } : {}), active: true,
      ...(autoDebit && !forecastOnly ? { autoDebit: true } : {}),
      ...(autoDebit && !forecastOnly && kind === 'expense' && inBalanceOnDue ? { inBalanceOnDue: true } : {}),
      ...(forecastOnly ? { forecastOnly: true } : {}),
      ...(monthAmounts ? { monthAmounts } : {}),
      ...(note.trim() ? { note: note.trim() } : {}),
      ...(hasMultipleAccounts(data.value) && accountId !== MAIN_ACCOUNT && listAccounts(data.value).some((a) => a.id === accountId) ? { accountId } : {}),
      ...(categoryId && (data.value.categories ?? []).some((c) => c.id === categoryId) ? { categoryId } : {}),
      ...(effectiveGroup && known.has(effectiveGroup) ? { groupId: effectiveGroup } : {}),
    };
    void mutate((d) => ({
      ...d,
      rules: editingId ? d.rules.map((r) => (r.id === editingId ? { ...rule, active: r.active } : r)) : [...d.rules, rule],
    }));
    reset();
  }

  const groups = data.value.groups ?? [];
  const known = new Set(groups.map((g) => g.id));
  const suggestedGroup = known.has(defaultGroupId({ kind, autoDebit })) ? defaultGroupId({ kind, autoDebit }) : '';
  const effectiveGroup = groupTouched ? groupId : suggestedGroup;
  const nameTaken = (n: string, exceptId?: string) =>
    groups.some((g) => g.id !== exceptId && g.name.trim().toLowerCase() === n.trim().toLowerCase());
  function createGroup() {
    const n = newGroup.trim();
    if (!n) return setGroupError('Scrivi il nome del gruppo.');
    if (nameTaken(n)) return setGroupError('Un gruppo con questo nome esiste già.');
    setGroupError(null);
    setNewGroup('');
    void addGroup(n);
  }
  function saveRename(id: string) {
    const n = renameText.trim();
    if (!n) return setGroupError('Scrivi il nome del gruppo.');
    if (nameTaken(n, id)) return setGroupError('Un gruppo con questo nome esiste già.');
    setGroupError(null);
    setRenamingId(null);
    void renameGroup(id, n);
  }
  const q = query.trim().toLowerCase();
  // attive prima, poi per nome
  const visible = [...data.value.rules]
    .filter((r) => !q || r.name.toLowerCase().includes(q))
    .sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name));
  const found = visible.length;
  const allCount = (id: string) => data.value.rules.filter((r) => r.groupId === id).length;
  // i gruppi sono nell'ordine in cui sono stati creati; le regole senza gruppo valido stanno in "Senza gruppo"
  const sections = [
    ...groups.map((g) => ({
      key: `g-${g.id}`, groupId: g.id as string | undefined, title: g.name, custom: true, rules: visible.filter((r) => r.groupId === g.id),
    })),
    { key: 'none', groupId: undefined as string | undefined, title: 'Senza gruppo', custom: false, rules: visible.filter((r) => !r.groupId || !known.has(r.groupId)) },
  ];
  const num = (v: string) => Math.trunc(Number(v));
  const weekdayPills = () =>
    WD_LABEL.map((l, i) => (
      <label class="pill" key={l}><input type="checkbox" checked={spec.weekdays?.includes(i) ?? false}
        onChange={() => setSpec({ ...spec, weekdays: toggle(spec.weekdays, i) })} /> {l}</label>
    ));

  if (view === 'list') {
    return (
    <main class="screen">
      <h2>Regole</h2>
      <button onClick={() => setView('form')}>Nuova regola</button>
      {data.value.rules.length > 0 ? (
        <input class="search" type="search" aria-label="Cerca regola" placeholder="Cerca per nome" value={query}
          onInput={(e) => setQuery(e.currentTarget.value)} />
      ) : null}
      {data.value.rules.length === 0 ? <p class="empty">Nessuna regola ancora.</p> : null}
      {data.value.rules.length > 0 && found === 0 ? <p class="empty">Nessuna regola trovata.</p> : null}
      {sections.map((g) => {
        if (g.rules.length === 0 && (q || !g.custom)) return null;
        const rules = g.rules;
        return (
          <details class="group-rules" key={g.key} open={!!q || !!openGroups[g.key]}
            onToggle={(e) => { if (!q) setOpenGroups({ ...openGroups, [g.key]: e.currentTarget.open }); }}>
            <summary>{g.title} · {rules.length}</summary>
            {g.custom ? (
              <div class="group-tools">
                {renamingId === g.groupId ? (
                  <div class="row">
                    <input aria-label="Nuovo nome del gruppo" value={renameText} onInput={(e) => setRenameText(e.currentTarget.value)} />
                    <button onClick={() => saveRename(g.groupId as string)}>Salva nome</button>
                    <button class="link" onClick={() => { setRenamingId(null); setGroupError(null); }}>Annulla</button>
                  </div>
                ) : deletingId === g.groupId ? (
                  <div class="banner" role="group" aria-label={`Eliminare il gruppo ${g.title}`}>
                    {rules.length > 0 || allCount(g.groupId as string) > 0 ? (
                      <>
                        <p>Il gruppo "{g.title}" contiene {allCount(g.groupId as string)} regole. Cosa ne facciamo?</p>
                        <div class="row">
                          <button onClick={() => { setDeletingId(null); void deleteGroup(g.groupId as string, true); }}>Tieni le regole</button>
                          <button class="danger-btn" onClick={() => { setDeletingId(null); void deleteGroup(g.groupId as string, false); }}>Elimina anche le regole</button>
                          <button class="link" onClick={() => setDeletingId(null)}>Annulla</button>
                        </div>
                        <p class="muted">Se le tieni, finiscono nel gruppo di default "Senza gruppo": da lì le puoi spostare dove vuoi.</p>
                      </>
                    ) : (
                      <>
                        <p>Eliminare il gruppo "{g.title}"? È vuoto.</p>
                        <div class="row">
                          <button class="danger-btn" onClick={() => { setDeletingId(null); void deleteGroup(g.groupId as string, true); }}>Conferma eliminazione</button>
                          <button class="link" onClick={() => setDeletingId(null)}>Annulla</button>
                        </div>
                      </>
                    )}
                  </div>
                ) : (
                  <div class="actions">
                    <button class="link" aria-label={`Rinomina gruppo: ${g.title}`} onClick={() => { setRenamingId(g.groupId as string); setRenameText(g.title); setGroupError(null); setDeletingId(null); }}>Rinomina gruppo</button>
                    <button class="link danger" aria-label={`Elimina gruppo: ${g.title}`} onClick={() => { setDeletingId(g.groupId as string); setRenamingId(null); }}>Elimina gruppo</button>
                  </div>
                )}
              </div>
            ) : null}
            <ul class="items">
              {rules.map((r) => (
                <li class={`item rule ${r.active ? '' : 'skipped'}`} key={r.id}>
                  <input type="checkbox" aria-label={`Attiva: ${r.name}`} checked={r.active}
                    onChange={(e) => {
                      const active = e.currentTarget.checked;
                      void mutate((d) => ({ ...d, rules: d.rules.map((x) => (x.id === r.id ? { ...x, active } : x)) }));
                    }} />
                  <span class="day">{r.kind === 'income' ? '+' : '−'}</span>
                  <span class="name">
                    {r.name}
                    <small> {r.monthAmounts ? 'importi per mese' : formatEuro(r.amount)}{r.variable ? ' (variabile)' : ''}{r.forecastOnly ? ' · solo previsione' : ''}{r.autoDebit ? ` · ${r.kind === 'income' ? 'accredito' : 'addebito'} automatico` : ''}{r.categoryId && (data.value.categories ?? []).find((c) => c.id === r.categoryId) ? ` · ${(data.value.categories ?? []).find((c) => c.id === r.categoryId)?.name}` : ''}{nextDates(r, 1)[0] ? ` · prossima ${fmtDay(nextDates(r, 1)[0])}` : ''}{hasMultipleAccounts(data.value) && r.accountId ? ` · ${accountName(data.value, r.accountId)}` : ''}</small>
                    {r.note ? <small class="note" data-testid="rule-note">{r.note}</small> : null}
                  </span>
                  <span class="actions">
                    <select class="move" aria-label={`Gruppo di ${r.name}`} value={r.groupId && known.has(r.groupId) ? r.groupId : ''}
                onChange={(e) => void moveRuleToGroup(r.id, e.currentTarget.value || undefined)}>
                <option value="">Senza gruppo</option>
                {groups.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select>
              <button class="link" onClick={() => edit(r)}>Modifica</button>
                    <button class="link danger" aria-label={`Elimina: ${r.name}`}
                      onClick={() => {
                        if (!window.confirm(`Eliminare la regola "${r.name}"? Spariranno anche le sue correzioni mensili.`)) return;
                        if (editingId === r.id) reset();
                        void deleteRule(r.id);
                      }}>Elimina</button>
                  </span>
                </li>
              ))}
            </ul>
          </details>
        );
      })}
      <section class="card new-group">
        <h3>Nuovo gruppo</h3>
        <p class="muted">Entrate, Uscite con addebito automatico e Altre uscite sono gruppi come gli altri: si rinominano e si eliminano. Assegna le regole dal modulo di ogni regola o con il menu "Gruppo" sotto ciascuna. Rinomina ed elimina un gruppo aprendolo.</p>
        <div class="row">
          <input aria-label="Nome nuovo gruppo" placeholder="Nome del gruppo" value={newGroup} onInput={(e) => setNewGroup(e.currentTarget.value)} />
          <button onClick={createGroup}>Aggiungi gruppo</button>
        </div>
        {groupError ? <p role="alert" class="neg">{groupError}</p> : null}
      </section>
    </main>
    );
  }

  return (
    <main class="screen">
      <button class="link" onClick={reset}>‹ Torna alle regole</button>
      <section class="card">
        <h3>{editingId ? 'Modifica regola' : 'Nuova regola'}</h3>
        <div class="row">
          <input aria-label="Nome regola" placeholder="Nome" value={name} onInput={(e) => setName(e.currentTarget.value)} />
          <input aria-label="Importo regola" inputMode="decimal" placeholder="Importo" value={amount} onInput={(e) => setAmount(e.currentTarget.value)} />
        </div>
        <div class="row">
          <input aria-label="Descrizione regola" placeholder="Descrizione (facoltativa)" value={note} onInput={(e) => setNote(e.currentTarget.value)} />
        </div>
        <div class="row">
          <select aria-label="Tipo regola" value={kind} onChange={(e) => setKind(e.currentTarget.value as Kind)}>
            <option value="expense">Uscita</option>
            <option value="income">Entrata</option>
          </select>
          <label class="check"><input type="checkbox" checked={variable} onChange={(e) => setVariable(e.currentTarget.checked)} /> Importo variabile (stima)</label>
        </div>
        {hasMultipleAccounts(data.value) ? (
          <div class="row">
            <label class="field">Conto
              <select aria-label="Conto regola" value={accountId} onChange={(e) => setAccountId(e.currentTarget.value)}>
                {listAccounts(data.value).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </label>
          </div>
        ) : null}
        <div class="row">
          <label class="field">Categoria
            <select aria-label="Categoria" value={categoryId} onChange={(e) => setCategoryId(e.currentTarget.value)}>
              <option value="">Senza categoria</option>
              {(data.value.categories ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
        </div>
        <div class="row">
          <label class="field">Gruppo
            <select aria-label="Gruppo" value={effectiveGroup} onChange={(e) => { setGroupId(e.currentTarget.value); setGroupTouched(true); }}>
              <option value="">Senza gruppo</option>
              {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            </select>
          </label>
        </div>
        <div class="row">
          <label class="check"><input type="checkbox" aria-label="Solo stima per la previsione" checked={forecastOnly} onChange={(e) => setForecastOnly(e.currentTarget.checked)} /> Solo stima per la previsione <small class="muted">(non compare in Mese e non tocca saldo e Usabile: pesa solo sui giorni futuri di Previsione, Simula e Accantonamento)</small></label>
        </div>
        <div class="row">
          <label class="check"><input type="checkbox" aria-label={autoLabel(kind)} checked={autoDebit} onChange={(e) => setAutoDebit(e.currentTarget.checked)} /> {autoLabel(kind)} <small class="muted">({kind === 'income' ? 'alla data risulta già incassata' : 'alla scadenza risulta già pagata'})</small></label>
        </div>
        {autoDebit && !forecastOnly && kind === 'expense' ? (
          <div class="row">
            <label class="check"><input type="checkbox" aria-label="Già nel saldo se inserito il giorno della scadenza" checked={inBalanceOnDue} onChange={(e) => setInBalanceOnDue(e.currentTarget.checked)} /> Già nel saldo se inserito il giorno della scadenza <small class="muted">(per gli addebiti spostati da un festivo: se la tua banca mostra già scalato l'importo, non viene tolto una seconda volta)</small></label>
          </div>
        ) : null}
        <fieldset class="group">
          <legend>Quando si ripete</legend>
          <div class="every">
            <span>Ogni</span>
            <input aria-label="Ogni N" type="number" min="1" value={spec.interval} onInput={(e) => setSpec({ ...spec, interval: num(e.currentTarget.value) })} />
            <select aria-label="Frequenza" value={spec.freq}
              onChange={(e) => {
                const freq = e.currentTarget.value as RecurrenceSpec['freq'];
                setSpec({ freq, interval: spec.interval, ...(freq === 'monthly' ? { monthDay: 1 } : freq === 'yearly' ? { monthDay: 1, months: [1] } : {}) });
              }}>
              <option value="daily">giorno/i</option>
              <option value="weekly">settimana/e</option>
              <option value="monthly">mese/i</option>
              <option value="yearly">anno/i</option>
            </select>
          </div>

          {spec.freq === 'weekly' ? (
            <div class="sub">
              <span class="sublabel">Nei giorni</span>
              <div class="pills">{weekdayPills()}</div>
            </div>
          ) : null}

          {spec.freq === 'monthly' || spec.freq === 'yearly' ? (
            <div class="sub">
              <span class="sublabel">Giorno del mese</span>
              <select aria-label="Giorno del mese" value={spec.monthDay === undefined ? '' : String(spec.monthDay)}
                onChange={(e) => {
                  const v = e.currentTarget.value;
                  setSpec({ ...spec, monthDay: v === '' ? undefined : v === 'last' ? 'last' : Number(v), ...(v !== '' ? { weekOfMonth: [], weekdays: [] } : {}) });
                }}>
                <option value="">(nessun giorno fisso)</option>
                {Array.from({ length: 28 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
                <option value="last">ultimo giorno del mese</option>
              </select>
            </div>
          ) : null}

          {spec.freq === 'monthly' ? (
            <div class="sub">
              <span class="sublabel">Oppure: ad esempio “la 2ª domenica del mese”</span>
              <div class="pills">
                {WOM.map(([v, l]) => (
                  <label class="pill" key={v}><input type="checkbox" checked={spec.weekOfMonth?.includes(v) ?? false}
                    onChange={() => { const w = toggle(spec.weekOfMonth, v); setSpec({ ...spec, weekOfMonth: w, ...(w.length ? { monthDay: undefined } : {}) }); }} /> {l}</label>
                ))}
              </div>
              {spec.weekOfMonth?.length ? <div class="pills">{weekdayPills()}</div> : null}
            </div>
          ) : null}

          {spec.freq === 'monthly' || spec.freq === 'yearly' ? (
            <div class="sub">
              <span class="sublabel">Solo nei mesi <small class="muted">(nessuno = tutti)</small></span>
              <div class="pills">
                {MONTH_LABEL.map((l, i) => (
                  <label class="pill" key={l}><input type="checkbox" checked={spec.months?.includes(i + 1) ?? false}
                    onChange={() => setSpec({ ...spec, months: toggle(spec.months, i + 1) })} /> {l}</label>
                ))}
              </div>
              <label class="check">
                <input type="checkbox" aria-label="Importo diverso per mese" checked={perMonth && !!spec.months?.length} disabled={!spec.months?.length}
                  onChange={(e) => setPerMonth(e.currentTarget.checked)} /> Importo diverso per mese <small class="muted">(scegli prima i mesi)</small>
              </label>
              {perMonth && spec.months?.length ? (
                <div class="month-amounts">
                  {[...spec.months].sort((a, b) => a - b).map((m) => (
                    <label class="field" key={m}>{MONTH_LABEL[m - 1]}
                      <input inputMode="decimal" aria-label={`Importo di ${MONTH_LABEL[m - 1]}`} placeholder={amount}
                        value={monthVals[m] ?? amount} onInput={(e) => setMonthVals({ ...monthVals, [m]: e.currentTarget.value })} />
                    </label>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
        </fieldset>
        <fieldset class="group">
          <legend>Periodo</legend>
          <div class="row dates">
            <label class="field">Inizio <input aria-label="Inizio" type="date" value={start} onInput={(e) => setStart(e.currentTarget.value)} /></label>
            <label class="field">Fine <small class="muted">(facoltativa)</small> <input aria-label="Fine" type="date" value={end} onInput={(e) => setEnd(e.currentTarget.value)} /></label>
          </div>
        </fieldset>
        <div>
          <small>Prossime date:</small>
          <ul class="preview">
            {preview.map((p) => <li data-testid="preview-date" key={p}>{fmtDay(p)}</li>)}
          </ul>
          {!specError && preview.length === 0 ? (
            <p class="neg" role="status" data-testid="no-dates">Nel periodo scelto non cade nessuna data: la regola non genererà voci. Controlla il giorno del mese (o la frequenza) e le date di inizio e fine.</p>
          ) : null}
        </div>
        {error ? <p role="alert" class="neg">{error}</p> : null}
        <div class="row">
          <button onClick={save}>Salva regola</button>
          {editingId ? <button class="link" onClick={reset}>Annulla</button> : null}
        </div>
      </section>
    </main>
  );
}
