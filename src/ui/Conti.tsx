import { useState } from 'preact/hooks';
import { ACCOUNT_ICONS, KIND_ICON, KIND_LABEL, accountIcon, listAccounts } from '../domain/accounts';
import { todayLocal } from '../domain/days';
import { formatEuro, parseEuro } from '../domain/money';
import { type AccountKind, MAIN_ACCOUNT } from '../domain/types';
import { addAccount, addTransfer, data, deleteAccount, deleteTransfer, updateAccount } from '../state/store';

const KINDS = Object.keys(KIND_LABEL) as AccountKind[];
const fmtDay = (d: string) => d.split('-').reverse().join('/');

function AccountRowEditor({ id }: { id: string }) {
  const d = data.value;
  const accounts = listAccounts(d);
  const a = accounts.find((x) => x.id === id);
  const [name, setName] = useState(a?.name ?? '');
  const [deleting, setDeleting] = useState(false);
  const [moveTo, setMoveTo] = useState(MAIN_ACCOUNT);
  if (!a) return null;
  const used = d.rules.filter((r) => r.accountId === id).length + d.oneOffs.filter((o) => o.accountId === id).length
    + d.balances.filter((b) => b.accountId === id).length + (d.transfers ?? []).filter((t) => t.from === id || t.to === id).length;
  return (
    <li class="conto-row" data-testid="conto-editor">
      <div class="row">
        <input aria-label={`Nome del conto: ${a.name}`} value={name} onInput={(e) => setName(e.currentTarget.value)}
          onBlur={() => { if (name.trim() && name.trim() !== a.name) void updateAccount(id, { name }); else setName(a.name); }} />
        <select aria-label={`Icona del conto: ${a.name}`} value={a.icon ?? ''} onChange={(e) => void updateAccount(id, { icon: e.currentTarget.value || undefined })}>
          <option value="">{KIND_ICON[a.kind]} (del tipo)</option>
          {ACCOUNT_ICONS.map((i) => <option key={i} value={i}>{i}</option>)}
        </select>
        <select aria-label={`Tipo del conto: ${a.name}`} value={a.kind} onChange={(e) => void updateAccount(id, { kind: e.currentTarget.value as AccountKind })}>
          {KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
        </select>
      </div>
      <div class="row">
        <label class="check"><input type="checkbox" aria-label={`Conta in Usabile: ${a.name}`} checked={a.usable} onChange={(e) => void updateAccount(id, { usable: e.currentTarget.checked })} /> Conta in Usabile</label>
        {id !== MAIN_ACCOUNT && !deleting ? <button class="link danger" aria-label={`Elimina il conto: ${a.name}`} onClick={() => setDeleting(true)}>Elimina</button> : null}
      </div>
      {deleting ? (
        <div class="card" role="group" aria-label={`Elimina ${a.name}`}>
          <p>{used > 0 ? `Il conto "${a.name}" ha ${used} tra regole, voci, saldi e trasferimenti. Cosa ne faccio?` : `Eliminare il conto "${a.name}"?`}</p>
          {used > 0 ? (
            <label class="field">Sposta regole, voci e trasferimenti su
              <select aria-label="Sposta su" value={moveTo} onChange={(e) => setMoveTo(e.currentTarget.value)}>
                {accounts.filter((x) => x.id !== id).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                <option value="__delete">Niente: eliminali insieme al conto</option>
              </select>
            </label>
          ) : null}
          {used > 0 ? <p class="muted">I saldi del conto vengono eliminati in ogni caso.</p> : null}
          <div class="row">
            <button aria-label="Conferma eliminazione conto" onClick={() => { void deleteAccount(id, used > 0 && moveTo !== '__delete' ? moveTo : used > 0 ? null : MAIN_ACCOUNT); setDeleting(false); }}>Elimina il conto</button>
            <button class="link" onClick={() => setDeleting(false)}>Annulla</button>
          </div>
        </div>
      ) : null}
    </li>
  );
}

export function Conti() {
  const d = data.value;
  const accounts = listAccounts(d);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<AccountKind>('contanti');
  const [usable, setUsable] = useState(true);
  const [icon, setIcon] = useState('');
  const [from, setFrom] = useState(MAIN_ACCOUNT);
  const [to, setTo] = useState('');
  const [amount, setAmount] = useState('');
  const [day, setDay] = useState(todayLocal());
  const [note, setNote] = useState('');
  const toId = to && accounts.some((a) => a.id === to) ? to : (accounts.find((a) => a.id !== from)?.id ?? '');
  const cents = parseEuro(amount);
  const canTransfer = accounts.length > 1 && from !== toId && cents !== null && cents > 0;
  const transfers = [...(d.transfers ?? [])].sort((a, b) => b.day.localeCompare(a.day) || b.at.localeCompare(a.at)).slice(0, 10);
  const nameOf = (id: string) => accounts.find((a) => a.id === id)?.name ?? 'conto';
  return (
    <details class="card conti" data-testid="conti-gestione">
      <summary>Conti e trasferimenti</summary>
      <p class="muted">Ogni conto ha il suo saldo e le sue voci. &quot;Usabile&quot; somma solo i conti con la casella spuntata: per esempio il corrente e i contanti sì, l&apos;accantonamento no.</p>

      <h4>I tuoi conti</h4>
      <ul class="items">
        {accounts.map((a) => <AccountRowEditor key={a.id} id={a.id} />)}
      </ul>

      <h4>Nuovo conto</h4>
      <form class="row" onSubmit={(e) => { e.preventDefault(); if (!name.trim()) return; void addAccount(name, kind, usable, icon || undefined).then(() => { setName(''); setIcon(''); }); }}>
        <input placeholder="Nome (es. Contanti)" aria-label="Nome del nuovo conto" value={name} onInput={(e) => setName(e.currentTarget.value)} />
        <select aria-label="Icona del nuovo conto" value={icon} onChange={(e) => setIcon(e.currentTarget.value)}>
          <option value="">{KIND_ICON[kind]} (del tipo)</option>
          {ACCOUNT_ICONS.map((i) => <option key={i} value={i}>{i}</option>)}
        </select>
        <select aria-label="Tipo del nuovo conto" value={kind} onChange={(e) => { const k = e.currentTarget.value as AccountKind; setKind(k); setUsable(k !== 'accantonamento'); }}>
          {KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
        </select>
        <label class="check"><input type="checkbox" aria-label="Il nuovo conto conta in Usabile" checked={usable} onChange={(e) => setUsable(e.currentTarget.checked)} /> Conta in Usabile</label>
        <button type="submit" disabled={!name.trim()}>Aggiungi conto</button>
      </form>

      {accounts.length > 1 ? (
        <>
          <h4>Trasferimento tra conti</h4>
          <p class="muted">Per un prelievo, o per mettere da parte dei soldi. Non conta come spesa: sposta solo la liquidità.</p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!canTransfer) return;
              void addTransfer({ from, to: toId, amount: cents as number, day, ...(note.trim() ? { note: note.trim() } : {}) }).then(() => { setAmount(''); setNote(''); });
            }}
          >
            <div class="row">
              <label class="field">Da
                <select aria-label="Trasferimento da" value={from} onChange={(e) => setFrom(e.currentTarget.value)}>
                  {accounts.map((a) => <option key={a.id} value={a.id}>{accountIcon(a)} {a.name}</option>)}
                </select>
              </label>
              <label class="field">A
                <select aria-label="Trasferimento a" value={toId} onChange={(e) => setTo(e.currentTarget.value)}>
                  {accounts.filter((a) => a.id !== from).map((a) => <option key={a.id} value={a.id}>{accountIcon(a)} {a.name}</option>)}
                </select>
              </label>
            </div>
            <div class="row">
              <input inputMode="decimal" placeholder="Importo" aria-label="Importo del trasferimento" value={amount} onInput={(e) => setAmount(e.currentTarget.value)} />
              <input type="date" aria-label="Data del trasferimento" value={day} onInput={(e) => setDay(e.currentTarget.value)} />
            </div>
            <div class="row">
              <input placeholder="Descrizione (facoltativa)" aria-label="Descrizione del trasferimento" value={note} onInput={(e) => setNote(e.currentTarget.value)} />
              <button type="submit" disabled={!canTransfer}>Trasferisci</button>
            </div>
          </form>
          {transfers.length > 0 ? (
            <ul class="items">
              {transfers.map((t) => (
                <li class="drop" key={t.id} data-testid="transfer-row">
                  <span>{fmtDay(t.day)} · {nameOf(t.from)} → {nameOf(t.to)}{t.note ? ` · ${t.note}` : ''}</span>
                  <span>{formatEuro(t.amount)} <button class="link danger" aria-label={`Elimina il trasferimento del ${fmtDay(t.day)}`} onClick={() => { if (window.confirm('Eliminare questo trasferimento?')) void deleteTransfer(t.id); }}>Elimina</button></span>
                </li>
              ))}
            </ul>
          ) : null}
        </>
      ) : null}
    </details>
  );
}
