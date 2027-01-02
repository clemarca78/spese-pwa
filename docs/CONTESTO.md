# Spese PWA: contesto del progetto

Ultimo aggiornamento: 2026-12-15.

## Cos'è
PWA personale per le spese, usata sul telefono Android dell'utente al posto di un Excel. I dati restano sul telefono (IndexedDB) con sincronizzazione/backup su Google Drive.

- Sito: https://clemarca78.github.io/spese-pwa/
- Repo pubblico: `spese-pwa` (branch `main`), cartella locale `C:\Users\aclemente\Documents\spese-pwa`
- Il repo privato `spese-app` (`feat/app`) è obsoleto: il riferimento è `spese-pwa`.
- L'utente parla italiano: UI e risposte in italiano.

## Stack
TypeScript, Vite, Preact + @preact/signals, `rrule` (UTC), `idb`, vite-plugin-pwa (service worker autoUpdate), Vitest + jsdom + fake-indexeddb + @testing-library/preact. Grafico SVG scritto a mano (`LineChart`).
Giorni = stringhe `YYYY-MM-DD`; importi = interi in centesimi (`Cents`).

## Deploy (manuale, le GitHub Actions sono bloccate dalla fatturazione)
1. `MSYS_NO_PATHCONV=1 BASE_PATH=/spese-pwa/ npm run build`
2. Copia `dist` in una cartella temporanea, aggiungi `.nojekyll`, `git init -b gh-pages`, push forzato su `origin gh-pages`.
3. `gh api -X POST repos/clemarca78/spese-pwa/pages/builds` (risponde sempre "queued").
- PATH di gh: `/c/Users/aclemente/AppData/Local/Microsoft/WinGet/Links`
- Il client ID OAuth di Google è in `.env.local` (gitignored) ed è incorporato nella build. Non committare credenziali.
- Strumento Bash: gli apostrofi nei heredoc rompono i comandi; scrivere gli script con Write e lanciare python da lì.

## Regole di calcolo (come implementate)
- **Sul conto (stimato)** (`residual`): saldo − spese pagate dopo il saldo + entrate incassate dopo il saldo. Un pagamento conta se `paidAfterBalance`: con `paidAt` si confronta `paidAt >= bal.at`; senza `at` nel saldo si usa `paidOn >= bal.day`; senza `paidAt`, `(paidOn ?? day) > bal.day`. Serve anche `when <= min(until, today)`.
- **Usabile fino al <data>** (`available`): residuo − spese non pagate dopo il saldo e prima di `upTo`. `upTo` = prossima occorrenza non pagata della regola stipendio (`settings.salaryRuleId`), altrimenti `nextPayDay(today, payDay)` (default 10, impostazione "Data di riferimento"). Le entrate non vengono sommate.
- **autoDebit** su una regola: l'occorrenza è `paid` con `paidOn = day` quando `day <= today` (un vecchio override `paid:false` è ignorato). Nell'elenco Mese sparisce quando `autoDebit && paid && day <= today`. Niente checkbox, solo il segno ↻. Importo non modificabile se `locked` (regola non variabile, o voce singola).
- **Arrivo anticipato** (`setEarly`): "Già nel mio saldo" imposta `paidOn = bal.day` senza `paidAt`; "Non ancora nel saldo" usa `paidStamp()`. "Annulla arrivo" = `setPaid(false)`.
- **Previsione**: `plannedItems`, `forecast`, `cumulativeFlows`, `monthlyFlows`. Le regole con `monthAmounts` (chiavi '1'..'12') hanno la precedenza su `amount` e sulla media dei reali.
- **Gruppi** (separati dalle categorie): gruppi standard (`g-entrate`, `g-uscite-auto`, `g-altre-uscite`) creati una volta (`ensureDefaultGroups`, flag `defaultGroupsSeeded`); le regole senza gruppo valido vanno in "Senza gruppo". Eliminando un gruppo si sceglie se tenere le regole.
- **Categorie** (per regole e voci singole): standard (`c-casa`, `c-cibo`, `c-carburante`, ...) create una volta (`ensureDefaultCategories`); eliminandone una le voci diventano "Senza categoria". Totali per categoria nel Mese (Mese/Anno).

## Funzioni consegnate
Riorganizzazione regole e separazione elenco/nuova regola; sync Google Drive; filtri Tutte/Da pagare/Pagate/Entrate; "Già pagata/Già incassata" in aggiunta; addebito/accredito automatico; voci fisse non modificabili; arretrati con "Salta"; import/export regole (JSON); bollette con importo per mese (`monthAmounts`); gruppi e ricerca per nome nelle regole; grafico Previsione con saldo + entrate/uscite cumulate, guida alla lettura, entrate/uscite per mese, giorni critici; categorie; **cattura spese dalle notifiche** (vedi `CATTURA-NOTIFICHE.md`).
Test: circa 312, in `tests/domain`, `tests/state`, `tests/storage`, `tests/ui`, `tests/capture.test.ts`.

## File principali
- `src/domain/`: `calc.ts`, `items.ts`, `forecast.ts`, `categories.ts`, `captures.ts`, `days.ts`, `types.ts`
- `src/state/store.ts`, `src/storage/backup.ts`, `src/capture.ts`, `src/main.tsx`
- `src/ui/`: `Mese.tsx`, `Regole.tsx`, `Previsione.tsx`, `Impostazioni.tsx`, `LineChart.tsx`
- Il file `C:\Users\aclemente\Downloads\spese-regole-bollette.json` contiene le regole Enel luce/gas (già importate).

## Stato e punti aperti
- Funziona (confermato dall'utente): tutte le funzioni di calcolo e interfaccia sopra, la cattura via Tasker per Intesa con `%evtprm3`/`%evtprm2`.
- Non verificato: sincronizzazione Drive su un dispositivo reale dopo la correzione OAuth; profilo Tasker Wallet con un pagamento vero; flusso Automate (blocchi scritti a memoria); uso su iPhone.
- Da fare lato utente: impostare l'addebito automatico sulle regole rimaste; rimettere il filtro app Intesa nel profilo Tasker dopo i test; eliminare le spese di prova (BAR TEST).
- Idee non richieste: accumulare più spese in un solo link per non aprire l'app a ogni pagamento; riepilogo per categoria nella Previsione.

## Accantonamento (scheda in Previsione, aggiunta il 2026-11-13)
Serve a mettere da parte soldi per un obiettivo (es. comunione, maggio 2027) senza obbligo di raggiungerlo.
- `src/domain/savings.ts` (`savingsPlan`): per ogni mese calcola l'avanzo (entrate meno uscite previste, spese varie incluse). Con un obiettivo versa solo la quota dell'avanzo che serve ad avvicinarsi (ricerca binaria sulla quota); senza, o con obiettivo troppo alto, il massimo possibile. Il saldo previsto non scende mai sotto il margine.
- Dati: `AppData.goal {name, amount, day}`; `settings.savingsMargin`, `settings.savingsSkipMonths` (mesi esclusi, 'YYYY-MM'), `settings.varieMonthly` (spese varie al mese scelte a mano, sostituisce la stima dai saldi).
- Le spese varie si stimano dai saldi: con meno di 2 saldi il valore era 0 e i mesi risultavano troppo ricchi. Per questo c'è il campo "Spese varie al mese".
- Le Impostazioni mostrano la data di compilazione (`__APP_BUILD__`, definita in `vite.config.ts`) per verificare l'aggiornamento della PWA sul telefono.
- Confermato dall'utente: l'importo consigliato risulta sostenibile.

## Più conti (aggiunto il 2026-12-09)
Servono per distinguere la liquidità: conto corrente, contanti (prelievi), accantonamento, altri conti.
- Dati: `AppData.accounts` (`Account {id, name, kind, usable}`; il principale `a-principale` c'è sempre, `ensureDefaultAccounts`, non si elimina), `AppData.transfers` (`Transfer {from, to, amount, day, note?, at}`), `accountId` opzionale su `Balance`, `Rule`, `OneOff`, `Capture`. Senza `accountId` (o con un conto sparito) vale il principale: i backup vecchi si importano senza modifiche e per il principale il campo non si scrive.
- Idea di fondo: `src/domain/accounts.ts` costruisce la "vista" di un conto (`accountView`: suoi saldi, regole, voci e trasferimenti) e i calcoli di sempre (`residual`, `available`, `forecast`) funzionano senza cambiare. Un trasferimento diventa due voci già pagate (uscita e entrata, con `paidAt = at`), quindi segue la stessa regola "dopo o prima del saldo" delle altre spese.
- Usabile con più conti: `accountsSummary` somma residuo e disponibile dei conti con `usable`. Il giorno di riferimento (stipendio) è uno solo (`payHorizon`, parametro opzionale di `available`).
- Mese: con più conti compaiono i chip "Tutti i conti / <conto>" (`contoSel`), la scheda riepilogo con una riga per conto e il saldo per conto; con un solo conto la schermata è identica a prima. Voci e regole hanno il campo Conto. Scheda "Conti e trasferimenti" (`src/ui/Conti.tsx`): aggiungere, rinominare, cambiare tipo e "Conta in Usabile", eliminare (spostando o eliminando regole e voci; i saldi del conto sparito si eliminano sempre) e registrare trasferimenti.
- Previsione, Simula e Accantonamento usano `planData`: con più conti, la somma dei conti usabili (un saldo di oggi pari alla somma dei residui). Limite: con più conti la stima delle spese varie dai saldi non è possibile, serve l'importo mensile a mano.
- Non fatto: obiettivo di accantonamento collegato al conto "Accantonamento"; Previsione per un singolo conto; conto sulle spese catturate dalle notifiche (vanno sul principale, si cambia con Modifica).

## Novità dopo i conti (2026-12-10 / 2026-12-15)
- **Descrizione** (`note`) facoltativa su regole e voci singole.
- **Mese**: modulo "Aggiungi una voce" in alto (chiuso di default) + pulsante + fisso; voci raggruppate per giorno (comprimibili). Le entrate con accredito automatico già arrivate restano in elenco (lo stipendio); gli addebiti automatici passati sono nascosti, si vedono nel filtro "Pagate". Una regola con addebito automatico che scatta oggi resta in elenco con ✓ fino a domani.
- **Usabile, riquadro "Come si calcola"**: sulle voci di regola si può correggere l'importo, segnare "Già addebitata" (Già nel mio saldo / Non ancora nel saldo), "Pagata" o "Non dovuta" (`DebitActions` in `Mese.tsx`). Se hai già inserito la bolletta come voce singola, sulla regola si usa "Non dovuta", non "Già addebitata" (si conterebbe due volte).
- **Regole**: avviso se nel periodo non cade nessuna data. Cambiare giorno/mesi di una regola con addebito automatico sposta anche le occorrenze passate (possono scalare dal conto una seconda volta): per cambiare ciclo meglio mettere una data di Fine alla vecchia regola e crearne una nuova.
- **Grafici per categoria** (`src/ui/CategoryCharts.tsx`, nella scheda "Totali per categoria"): barre ordinate (uscite/entrate) e colonne mese per mese degli ultimi 12 mesi (`monthlyTotals`).
- **Previsione**: il grafico (`LineChart`) segna il primo giorno sotto soglia, il punto più basso, la linea del margine, gli eventi più grandi (`chartMarkers`) e si legge scorrendo il dito (data, valori, voci del giorno). Entrate/uscite cumulate nascoste di default.
- **Spese varie**: tre fonti. Importo mensile a mano (`varieMonthly`, ha sempre la precedenza), dalle spese registrate (`varieSource: 'registrate'`: media delle voci singole pagate degli ultimi 90 giorni, minimo 14 giorni; `varieMaxItem` esclude le singole spese grosse; `varieExcluded` esclude categorie, di base quelle con regole di uscita), oppure dai saldi. Con "registrate" le spese varie si aggiungono solo dai giorni dopo oggi (`varieSkipThrough`). Il riquadro "Cosa conta nella media" mostra il peso di ogni categoria.
- **Accantonamento**: usa le stesse spese varie; con consiglio 0 un riquadro spiega perché (avanzo negativo, saldo che scende troppo, mesi tutti esclusi).
- Problema visto dall'utente (2026-12-14): spese varie stimate 2.092 €/mese su 82 spese in 36 giorni, probabilmente con doppio conteggio di cose già nelle regole: la previsione scendeva sotto zero e l'accantonamento diceva 0. Da verificare dopo la pulizia delle categorie.
- Test: circa 396.

## Novità del 2027-01-01 (sessione su Linux, progetto in `~/Documenti/Progetti/Spese`)
- **Import del backup**: gli override senza `ruleId` (residuo `pendingDebit` di vecchie versioni) vengono scartati invece di bloccare l'import.
- **Ricerca** (`src/domain/search.ts`, `src/ui/Cerca.tsx`, in Mese sopra i filtri): cerca su tutti i mesi, dalla voce più vecchia a un anno da oggi, per nome, descrizione, categoria, importo o data; ogni parola deve comparire; senza maiuscole e accenti; le voci saltate non contano.
- **Icone dei conti**: `Account.icon` (emoji, max 16 caratteri, validata all'import). Senza scelta vale quella del tipo (`KIND_ICON`). `ACCOUNT_ICONS`, `accountIcon` in `accounts.ts`.
- **Salta / Ripristina** su ogni occorrenza di una regola non pagata (prima solo gli arretrati). Salta non sposta le occorrenze successive.
- **Regole "solo previsione"** (`Rule.forecastOnly`): `buildItems` le ignora (Mese, saldo, Usabile, arretrati, spese varie, ricerca non le vedono). `plannedItems` le aggiunge solo dai giorni dopo oggi, quindi pesano su Previsione, Simula e Accantonamento. Servono per le bollette di luce e gas, le cui regole vere sono chiuse a fine 2026 di proposito (un anno una bolletta fuori data sballò i conti). Nessun addebito automatico su queste regole.
- **Abitudini** (`src/domain/habits.ts`, `src/ui/Abitudini.tsx`, nella schermata Previsione): totali e media per giorno, settimana, 2 settimane, mese, trimestre, anno o "ogni N giorni"; giorno della settimana più caro (solo voci singole); media per categoria con confronto sull'ultimo periodo; spese che si ripetono (`recurringSpending`: stesso nome almeno 3 volte con ritmo regolare). Si tiene traccia dal primo saldo (`trackingStart`): i periodi prima o ancora in corso non entrano nella media.
- "Stima dalle regole" c'era già: le regole variabili usano l'importo del mese (`monthAmounts`), altrimenti la media degli ultimi 3 importi reali, altrimenti l'importo base.
- **Addebiti automatici nei giorni festivi** (`src/domain/holidays.ts`, `effectiveDay` in `items.ts`): una regola di uscita con `autoDebit` che cade di sabato, domenica o in una festa nazionale italiana (date fisse più lunedì di Pasqua) passa al primo giorno lavorativo dopo. `Item.day` è il giorno effettivo, `Item.dueDay` la scadenza della regola: chiave dell'occorrenza e override restano sulla scadenza (`upsertOverride` usa `dueDay ?? day`). `buildItems` cerca le scadenze con 7 giorni di margine prima di `from`. Gli accrediti non si spostano. Non ci sono i santi patroni locali.
- **Mese**: a inizio mese (oggi entro i primi 7 giorni) si vedono anche gli ultimi 7 giorni del mese scorso (`recent-section`).
- Test: 441.

### Addebiti spostati per festivo e saldo nel giorno della scadenza (2027-01-02)
- Regola `inBalanceOnDue` (solo uscite con addebito automatico): se l'ultimo saldo è del giorno della scadenza originale (`dueDay`) o dopo, l'addebito spostato non si toglie di nuovo (residuo, previsione, disponibile). Una spunta fatta dopo il saldo (`paidAt`) conta sempre.
- Motivo: l'8/11/2026 (domenica) il saldo «disponibile» scalava già il Tim Fibra, contabilizzato il 9; con lo spostamento ai festivi veniva tolto due volte (27,89 €). Non è una regola valida per tutti: il mutuo del 1/1/2027 non era scalato dal saldo, quindi l'opzione è per singola regola, spenta di default.
