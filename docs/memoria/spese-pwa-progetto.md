---
name: spese-pwa-progetto
description: "Contesto del progetto spese-pwa (PWA personale spese, utente italiano, deploy manuale su gh-pages) e dove sono i documenti"
metadata:
  node_type: memory
  type: project
  originSessionId: 2239c572-66a4-4de7-bc42-ad61575f4d18
  modified: 2026-11-13T11:22:26.804Z
---

PWA personale per le spese (Preact/Vite, IndexedDB, sync Drive), in `C:\Users\aclemente\Documents\spese-pwa`, online su https://clemarca78.github.io/spese-pwa/. L'utente parla italiano; rispondere in italiano.

Documentazione completa in `docs/CONTESTO.md` (regole di calcolo, deploy manuale, stato) e `docs/CATTURA-NOTIFICHE.md` (link, Tasker, Automate, iPhone). File Tasker in `docs/tasker/`.

**Why:** le GitHub Actions sono bloccate dalla fatturazione, quindi il deploy è manuale su `gh-pages`; il repo `spese-app` è obsoleto.
**How to apply:** prima di modificare calcoli o cattura notifiche leggere i due documenti; non committare credenziali (il client ID Google sta in `.env.local`).
