# 📅 Calendario Esami PLUS

[![CI](https://github.com/lucadomenico1/calendario-esami-plus/actions/workflows/ci.yml/badge.svg)](https://github.com/lucadomenico1/calendario-esami-plus/actions/workflows/ci.yml)
[![Demo](https://img.shields.io/badge/demo-online-cc1c12)](https://calendario-appelli.vercel.app)
![PWA](https://img.shields.io/badge/PWA-installabile-5A0FC8)
![JavaScript](https://img.shields.io/badge/JavaScript-vanilla-F7DF1E?logo=javascript&logoColor=black)

> **Sviluppato e ideato da Luco_dC**  
> *In collaborazione con CoScienze Associazione*

Una **Progressive Web App** completamente client-side che aiuta gli studenti a consultare, cercare e tenere d'occhio gli appelli d'esame universitari, da smartphone o computer. Nessun account, nessun server: tutto avviene nel browser.

**👉 Provala qui: [calendario-appelli.vercel.app](https://calendario-appelli.vercel.app)**

---

## 🌟 Funzionalità

- 🔍 **Ricerca istantanea**: autocompletamento che ignora maiuscole e accenti, navigabile anche da tastiera (frecce, Invio, Esc).
- 👨‍🏫 **Selezione del docente** con chip interattivi.
- ⏳ **Conto alla rovescia** per ogni esame salvato, calcolato sull'orario reale dell'appello.
- ✍️ **Prove intercorso** aggiunte a mano, con validazione della data.
- 📲 **Sincronizzazione tra dispositivi** tramite QR code o link, senza registrazione.
- 📤 **Condivisione** dell'elenco su WhatsApp, Telegram o negli appunti.
- 📱 **Installabile** come app su Android, iOS, Windows e macOS.
- 📶 **Funziona offline** grazie al service worker.
- 🔒 **Privacy**: gli esami salvati restano nel <code>localStorage</code> del dispositivo.
- ♿ **Accessibile**: etichette per gli screen reader, focus visibile, rispetto di "riduci movimento".

---

## 🏗️ Architettura

| File | Ruolo |
|---|---|
| <code>parser.js</code> | Trasforma il testo del PDF in appelli strutturati. Non usa il DOM: gira nel browser e in Node.js. |
| <code>app.js</code> | Interfaccia: caricamento del PDF con PDF.js, ricerca, esami salvati, sincronizzazione. |
| <code>sw.js</code> | Service worker: network-first per i file dell'app, cache-first per le librerie da CDN. |
| <code>index.html</code> / <code>style.css</code> | Struttura semantica e tema grafico CoScienze. |
| <code>tests/</code> | Test automatici del parser su un calendario reale di esempio. |
| <code>scripts/extract-pdf-text.js</code> | Estrae il testo da un PDF, utile per controllare un nuovo calendario. |

**Sicurezza**: i dati del PDF, quelli inseriti dall'utente e quelli che arrivano dai link di sincronizzazione vengono validati e inseriti nella pagina solo come testo, mai come HTML.

---

## 🔄 Aggiornare il calendario per una nuova sessione

1. Sostituisci <code>calendario/calendario.pdf</code> con il nuovo PDF dell'ateneo (stesso nome).
2. Fai commit e push:

~~~bash
git add calendario/calendario.pdf
git commit -m "Aggiorna calendario nuova sessione"
git push origin main
~~~

Vercel pubblica la nuova versione in automatico e, grazie alla strategia network-first, gli utenti la vedono subito.

Per controllare in anticipo che il nuovo PDF venga letto bene:

~~~bash
npm install
npm run extract-text -- calendario/calendario.pdf dump.txt
~~~

---

## 🛠️ Sviluppo

Requisiti: Node.js 20 o successivo (solo per test e strumenti; l'app non ha build).

~~~bash
npm test        # test del parser (node:test)
npm run lint    # controllo del codice con ESLint
~~~

Per provarla in locale basta un qualsiasi server statico, per esempio:

~~~bash
npx serve .
~~~

Ogni push e ogni pull request vengono verificati da GitHub Actions (test + lint).

---

## 👤 Autore

Progetto ideato e sviluppato da **[Luco_dC](https://github.com/lucadomenico1)**, in collaborazione con [CoScienze](https://linktr.ee/CoScienze).  
Tutti i diritti riservati.
