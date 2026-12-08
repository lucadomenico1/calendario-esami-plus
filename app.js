/**
 * Calendario Esami PLUS - logica dell'interfaccia.
 *
 * Il parsing del PDF vive in parser.js (window.CalendarParser); questo file
 * gestisce caricamento, ricerca, esami salvati, condivisione e sincronizzazione.
 * Tutti i dati vengono inseriti nel DOM come testo: nessun innerHTML con
 * contenuti provenienti dal PDF, dall'utente o dai link di sincronizzazione.
 */
(function () {
    'use strict';

    const Parser = window.CalendarParser;
    const STORAGE_KEY = 'calendarioPlusExams';
    const PDF_PATHS = ['./calendario/calendario.pdf', './calendario/esami.pdf', './calendario/ttPdf.pdf'];
    const PDFJS_WORKER = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    const MAX_SUGGESTIONS = 10;
    const YEAR_BADGES = {
        '1° Anno': 'badge-anno-1',
        '2° Anno': 'badge-anno-2',
        '3° Anno': 'badge-anno-3',
        'Magistrale': 'badge-anno-mag',
        'Intercorso': 'badge-anno-altro'
    };

    const $ = (id) => document.getElementById(id);

    const state = {
        grouped: {},
        subjects: [],
        saved: [],
        currentSubject: null,
        currentProf: null,
        activeSuggestion: -1,
        syncUrl: '',
        lastFocus: null
    };

    // ------------------------------------------------------------------
    // Utility
    // ------------------------------------------------------------------

    /** Crea un elemento DOM. I figli stringa diventano nodi di testo. */
    function el(tag, props, children) {
        const node = document.createElement(tag);
        Object.entries(props || {}).forEach(([key, value]) => {
            if (value === null || value === undefined || value === false) return;
            if (key === 'className') node.className = value;
            else if (key === 'text') node.textContent = value;
            else if (key.startsWith('on')) node.addEventListener(key.slice(2).toLowerCase(), value);
            else node.setAttribute(key, value === true ? '' : value);
        });
        (children || []).forEach((child) => {
            if (child === null || child === undefined || child === false) return;
            node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
        });
        return node;
    }

    function clear(node) {
        while (node.firstChild) node.removeChild(node.firstChild);
    }

    let toastTimer = null;
    function showToast(message, type) {
        const toast = $('toast');
        toast.textContent = message;
        toast.className = 'toast toast-visible' + (type ? ' toast-' + type : '');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => { toast.className = 'toast'; }, 4000);
    }

    async function copyToClipboard(text) {
        if (navigator.clipboard && window.isSecureContext) {
            await navigator.clipboard.writeText(text);
            return true;
        }
        window.prompt('Copia il testo qui sotto:', text);
        return false;
    }

    function pad(value) {
        return String(value).padStart(2, '0');
    }

    function asText(value, fallback, maxLength) {
        if (typeof value !== 'string' && typeof value !== 'number') return fallback;
        const text = String(value).replace(/\s+/g, ' ').trim();
        return text ? text.slice(0, maxLength) : fallback;
    }

    /** Valida e ripulisce un esame letto da localStorage o da un link di sincronizzazione. */
    function normalizeExam(raw) {
        if (!raw || typeof raw !== 'object') return null;
        const dateStr = asText(raw.dateStr, '', 10);
        if (!/^\d{2}-\d{2}-\d{4}$/.test(dateStr)) return null;
        const ora = asText(raw.ora, 'N/D', 5);
        const exam = {
            examName: asText(raw.examName, 'Esame', 160),
            profName: asText(raw.profName, 'N/D', 120),
            dateStr: dateStr,
            ora: /^\d{2}:\d{2}$/.test(ora) ? ora : 'N/D',
            aula: asText(raw.aula, 'Non specificata', 160),
            yearLevel: asText(raw.yearLevel, 'Altro', 20),
            isManual: Boolean(raw.isManual)
        };
        exam.timestamp = Parser.toTimestamp(exam.dateStr, exam.ora);
        if (!Number.isFinite(exam.timestamp)) return null;
        exam.id = typeof raw.id === 'string' && /^[\w-]{1,40}$/.test(raw.id) ? raw.id : Parser.examId(exam);
        return exam;
    }

    function sameExam(a, b) {
        return a.id === b.id || (a.examName === b.examName && a.dateStr === b.dateStr && a.ora === b.ora);
    }

    function isSaved(exam) {
        return state.saved.some((saved) => sameExam(saved, exam));
    }

    // ------------------------------------------------------------------
    // Persistenza
    // ------------------------------------------------------------------

    function loadSaved() {
        try {
            const data = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
            return Array.isArray(data) ? data.map(normalizeExam).filter(Boolean) : [];
        } catch (err) {
            console.warn('Esami salvati non leggibili: verranno ignorati.', err);
            return [];
        }
    }

    function persist() {
        state.saved.sort((a, b) => a.timestamp - b.timestamp);
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(state.saved));
        } catch (err) {
            showToast('Impossibile salvare: la memoria del browser non è disponibile.', 'error');
        }
    }

    function addExams(exams) {
        let added = 0;
        exams.forEach((exam) => {
            if (!isSaved(exam)) {
                state.saved.push(exam);
                added++;
            }
        });
        persist();
        renderSaved();
        refreshAppelli();
        return added;
    }

    function removeExam(id) {
        state.saved = state.saved.filter((exam) => exam.id !== id);
        persist();
        renderSaved();
        refreshAppelli();
    }

    function dropExpired() {
        const now = Date.now();
        const before = state.saved.length;
        state.saved = state.saved.filter((exam) => now < Parser.endOfDay(exam.dateStr));
        if (state.saved.length !== before) persist();
    }

    // ------------------------------------------------------------------
    // Caricamento del calendario
    // ------------------------------------------------------------------

    async function fetchCalendarPdf() {
        for (const path of PDF_PATHS) {
            try {
                const response = await fetch(path, { cache: 'no-cache' });
                if (response.ok) return response.arrayBuffer();
            } catch (err) {
                // prova il percorso successivo
            }
        }
        throw new Error('PDF del calendario non trovato nella cartella "calendario".');
    }

    async function extractTextFromPdf(data) {
        const pdf = await window.pdfjsLib.getDocument({ data: data }).promise;
        const pages = [];
        for (let i = 1; i <= pdf.numPages; i++) {
            const page = await pdf.getPage(i);
            const content = await page.getTextContent();
            const items = content.items.slice().sort((a, b) => {
                if (Math.abs(b.transform[5] - a.transform[5]) > 5) return b.transform[5] - a.transform[5];
                return a.transform[4] - b.transform[4];
            });
            pages.push(items.map((item) => item.str).join(' '));
        }
        return pages.join(' ');
    }

    async function loadDatabase() {
        const status = $('upload-status');
        $('retry-btn').classList.add('hidden');
        $('upload-section').classList.remove('hidden');
        status.textContent = 'Scaricamento e lettura del calendario in corso...';

        if (!window.pdfjsLib) {
            status.textContent = 'Impossibile caricare PDF.js: controlla la connessione e riprova.';
            $('retry-btn').classList.remove('hidden');
            return;
        }
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;

        try {
            const text = await extractTextFromPdf(await fetchCalendarPdf());
            const exams = Parser.parseExams(text);
            if (exams.length === 0) throw new Error('Nessun appello trovato nel PDF.');
            state.grouped = Parser.groupExams(exams);
            state.subjects = Object.keys(state.grouped).sort();
            status.textContent = 'Calendario caricato: ' + exams.length + ' appelli disponibili.';
            setTimeout(() => {
                $('upload-section').classList.add('hidden');
                $('search-section').classList.remove('hidden');
            }, 600);
        } catch (err) {
            console.error(err);
            status.textContent = 'Non riesco a leggere il calendario. ' + err.message;
            $('retry-btn').classList.remove('hidden');
        }
    }

    // ------------------------------------------------------------------
    // Ricerca con autocompletamento (accessibile da tastiera)
    // ------------------------------------------------------------------

    function highlight(text, query) {
        const index = text.toLowerCase().indexOf(query.toLowerCase());
        if (!query || index === -1) return [text];
        return [
            text.slice(0, index),
            el('strong', { text: text.slice(index, index + query.length) }),
            text.slice(index + query.length)
        ];
    }

    function closeSuggestions() {
        clear($('autocomplete-list'));
        state.activeSuggestion = -1;
        $('subject-input').setAttribute('aria-expanded', 'false');
        $('subject-input').removeAttribute('aria-activedescendant');
    }

    function renderSuggestions() {
        const input = $('subject-input');
        const list = $('autocomplete-list');
        const query = input.value.trim();
        closeSuggestions();
        $('professors-container').classList.add('hidden');
        $('appelli-container').classList.add('hidden');
        if (!query) return;

        const matches = Parser.searchSubjects(state.subjects, query, MAX_SUGGESTIONS);
        if (matches.length === 0) {
            list.appendChild(el('div', { className: 'autocomplete-empty', text: 'Nessuna materia trovata' }));
        }
        matches.forEach((subject, index) => {
            list.appendChild(el('div', {
                id: 'suggestion-' + index,
                role: 'option',
                'aria-selected': 'false',
                onMousedown: (event) => event.preventDefault(),
                onClick: () => chooseSubject(subject)
            }, highlight(subject, query)));
        });
        input.setAttribute('aria-expanded', 'true');
    }

    function moveSuggestion(step) {
        const options = $('autocomplete-list').querySelectorAll('[role="option"]');
        if (options.length === 0) return;
        state.activeSuggestion = (state.activeSuggestion + step + options.length) % options.length;
        options.forEach((option, index) => {
            const active = index === state.activeSuggestion;
            option.classList.toggle('autocomplete-active', active);
            option.setAttribute('aria-selected', String(active));
            if (active) {
                option.scrollIntoView({ block: 'nearest' });
                $('subject-input').setAttribute('aria-activedescendant', option.id);
            }
        });
    }

    function onSearchKeydown(event) {
        if (event.key === 'ArrowDown') {
            event.preventDefault();
            moveSuggestion(1);
        } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            moveSuggestion(-1);
        } else if (event.key === 'Enter') {
            const options = $('autocomplete-list').querySelectorAll('[role="option"]');
            const option = options[state.activeSuggestion] || (options.length === 1 ? options[0] : null);
            if (option) {
                event.preventDefault();
                option.click();
            }
        } else if (event.key === 'Escape') {
            closeSuggestions();
        }
    }

    function chooseSubject(subject) {
        $('subject-input').value = subject;
        closeSuggestions();
        state.currentSubject = subject;
        state.currentProf = null;

        const list = $('professors-list');
        clear(list);
        $('appelli-container').classList.add('hidden');

        const professors = Object.keys(state.grouped[subject] || {});
        professors.forEach((prof) => {
            list.appendChild(el('button', {
                type: 'button',
                className: 'chip fade-in',
                'aria-pressed': 'false',
                text: prof,
                onClick: () => chooseProfessor(prof)
            }));
        });
        $('professors-container').classList.remove('hidden');
        if (professors.length === 1) chooseProfessor(professors[0]);
    }

    function chooseProfessor(prof) {
        state.currentProf = prof;
        $('professors-list').querySelectorAll('.chip').forEach((chip) => {
            const active = chip.textContent === prof;
            chip.classList.toggle('active', active);
            chip.setAttribute('aria-pressed', String(active));
        });
        refreshAppelli();
        $('appelli-container').classList.remove('hidden');
    }

    function yearBadge(yearLevel) {
        const cls = YEAR_BADGES[yearLevel];
        return cls ? el('span', { className: 'year-badge ' + cls, text: yearLevel }) : null;
    }

    function infoRow(label, value) {
        return el('p', null, [el('strong', { text: label + ': ' }), value]);
    }

    function refreshAppelli() {
        const list = $('appelli-list');
        if (!state.currentSubject || !state.currentProf) return;
        const exams = (state.grouped[state.currentSubject] || {})[state.currentProf] || [];
        clear(list);

        exams.forEach((exam) => {
            const saved = isSaved(exam);
            list.appendChild(el('article', { className: 'result-card fade-in' }, [
                yearBadge(exam.yearLevel),
                el('h3', { text: 'Appello del ' + exam.dateStr }),
                el('div', { className: 'info-grid' }, [
                    infoRow('Ora', exam.ora),
                    infoRow('Aula / Note', exam.aula)
                ]),
                el('button', {
                    type: 'button',
                    className: 'btn',
                    disabled: saved,
                    text: saved ? 'Già salvato' : 'Salva esame',
                    onClick: () => {
                        addExams([exam]);
                        showToast(exam.examName + ' aggiunto ai tuoi esami.', 'success');
                    }
                })
            ]));
        });
    }

    // ------------------------------------------------------------------
    // Esami salvati
    // ------------------------------------------------------------------

    function countdown(exam) {
        const diff = exam.timestamp - Date.now();
        if (diff <= 0) {
            return el('p', { className: 'exam-today', text: 'Oggi è il giorno dell\x27esame! In bocca al lupo.' });
        }
        const days = Math.floor(diff / 86400000);
        const hours = Math.floor((diff % 86400000) / 3600000);
        const minutes = Math.floor((diff % 3600000) / 60000);
        const item = (num, label) => el('div', { className: 'cd-item' }, [
            el('div', { className: 'num', text: String(num) }),
            el('div', { className: 'label', text: label })
        ]);
        return el('div', { className: 'countdown-box', 'aria-label': 'Mancano ' + days + ' giorni e ' + hours + ' ore' },
            days > 0 ? [item(days, 'Giorni'), item(hours, 'Ore')] : [item(hours, 'Ore'), item(minutes, 'Minuti')]);
    }

    function renderSaved() {
        dropExpired();
        const list = $('saved-exams-list');
        clear(list);

        if (state.saved.length === 0) {
            list.appendChild(el('div', { className: 'empty-state fade-in' }, [
                'Nessun esame salvato.',
                el('br'),
                el('span', { className: 'empty-hint', text: 'Cerca una materia per aggiungerla al tuo calendario!' })
            ]));
            return;
        }

        state.saved.forEach((exam) => {
            list.appendChild(el('article', { className: 'saved-exam-card fade-in' }, [
                yearBadge(exam.yearLevel),
                el('h3', { text: exam.examName }),
                el('div', { className: 'info-grid' }, [
                    infoRow('Docente', exam.profName),
                    infoRow('Data', exam.dateStr),
                    infoRow('Ora', exam.ora),
                    infoRow('Aula', exam.aula)
                ]),
                countdown(exam),
                el('button', {
                    type: 'button',
                    className: 'btn btn-danger',
                    text: 'Rimuovi',
                    'aria-label': 'Rimuovi ' + exam.examName + ' del ' + exam.dateStr,
                    onClick: () => removeExam(exam.id)
                })
            ]));
        });
    }

    // ------------------------------------------------------------------
    // Prova intercorso inserita a mano
    // ------------------------------------------------------------------

    function toggleManualForm(show) {
        $('manual-exam-form').classList.toggle('hidden', !show);
        $('show-manual-form-btn').classList.toggle('hidden', show);
        if (show) $('manual-exam-name').focus();
    }

    function saveManualExam(event) {
        event.preventDefault();
        const name = $('manual-exam-name').value.trim();
        const dateValue = $('manual-date').value;
        if (!name || !dateValue) {
            showToast('Inserisci almeno il nome della materia e la data.', 'error');
            return;
        }
        const parts = dateValue.split('-');
        const exam = normalizeExam({
            examName: name + ' (Intercorso)',
            profName: $('manual-prof-name').value,
            dateStr: parts[2] + '-' + parts[1] + '-' + parts[0],
            ora: $('manual-time').value,
            aula: $('manual-room').value,
            yearLevel: 'Intercorso',
            isManual: true
        });
        if (!exam) {
            showToast('Data non valida.', 'error');
            return;
        }
        exam.id = 'manual_' + Parser.examId(exam).slice(2);
        if (Date.now() >= Parser.endOfDay(exam.dateStr)) {
            showToast('La data della prova è già passata.', 'error');
            return;
        }
        addExams([exam]);
        $('manual-exam-form').reset();
        toggleManualForm(false);
        showToast('Prova intercorso aggiunta.', 'success');
    }

    // ------------------------------------------------------------------
    // Condivisione e svuotamento
    // ------------------------------------------------------------------

    function buildShareText() {
        const lines = ['I MIEI PROSSIMI ESAMI (Calendario Esami PLUS)', ''];
        state.saved.forEach((exam, index) => {
            const year = exam.yearLevel && exam.yearLevel !== 'Altro' ? ' [' + exam.yearLevel + ']' : '';
            lines.push((index + 1) + '. ' + exam.examName + year);
            lines.push('   Data: ' + exam.dateStr + (exam.ora !== 'N/D' ? ' ore ' + exam.ora : ''));
            lines.push('   Docente: ' + exam.profName);
            if (exam.aula && exam.aula !== 'Non specificata' && exam.aula !== 'N/D') lines.push('   Aula: ' + exam.aula);
            lines.push('');
        });
        lines.push(window.location.origin + window.location.pathname);
        return lines.join('\n');
    }

    async function shareExams() {
        if (state.saved.length === 0) {
            showToast('Salva almeno un esame per poterlo condividere.', 'error');
            return;
        }
        const text = buildShareText();
        if (navigator.share) {
            try {
                await navigator.share({ title: 'I miei esami', text: text });
                return;
            } catch (err) {
                if (err && err.name === 'AbortError') return;
            }
        }
        try {
            if (await copyToClipboard(text)) showToast('Elenco copiato: incollalo su WhatsApp o Telegram.', 'success');
        } catch (err) {
            window.open('https://api.whatsapp.com/send?text=' + encodeURIComponent(text), '_blank', 'noopener');
        }
    }

    function clearAll() {
        if (state.saved.length === 0) {
            showToast('Non ci sono esami da rimuovere.');
            return;
        }
        if (!window.confirm('Vuoi davvero cancellare tutti gli esami salvati?')) return;
        state.saved = [];
        persist();
        renderSaved();
        refreshAppelli();
        showToast('Calendario svuotato.');
    }

    // ------------------------------------------------------------------
    // Sincronizzazione tra dispositivi (QR code e link)
    // ------------------------------------------------------------------

    function encodeSyncData(exams) {
        const compact = exams.map((e) => ({
            id: e.id, n: e.examName, p: e.profName, d: e.dateStr, o: e.ora,
            a: e.aula, y: e.yearLevel || '', m: Boolean(e.isManual)
        }));
        return encodeURIComponent(JSON.stringify(compact));
    }

    /** Accetta il formato attuale e quelli delle versioni precedenti (JSON, URI o base64). */
    function decodeSyncData(encoded) {
        const candidates = [
            () => encoded,
            () => decodeURIComponent(encoded),
            () => decodeURIComponent(atob(encoded)),
            () => atob(encoded)
        ];
        for (const candidate of candidates) {
            try {
                const json = candidate();
                if (!json.trim().startsWith('[')) continue;
                const data = JSON.parse(json);
                if (!Array.isArray(data)) continue;
                return data.map((e) => normalizeExam({
                    id: e.id,
                    examName: e.n || e.examName,
                    profName: e.p || e.profName,
                    dateStr: e.d || e.dateStr,
                    ora: e.o || e.ora,
                    aula: e.a || e.aula,
                    yearLevel: e.y || e.yearLevel,
                    isManual: e.m !== undefined ? e.m : e.isManual
                })).filter(Boolean);
            } catch (err) {
                // prova il formato successivo
            }
        }
        throw new Error('Link di sincronizzazione non valido.');
    }

    function openSyncModal() {
        if (state.saved.length === 0) {
            showToast('Salva almeno un esame prima di sincronizzare.', 'error');
            return;
        }
        state.syncUrl = window.location.origin + window.location.pathname + '?sync=' + encodeSyncData(state.saved);

        const container = $('qrcode-container');
        clear(container);
        if (typeof window.QRCode === 'function') {
            try {
                new window.QRCode(container, {
                    text: state.syncUrl,
                    width: 220,
                    height: 220,
                    colorDark: '#000000',
                    colorLight: '#ffffff',
                    correctLevel: window.QRCode.CorrectLevel.M
                });
            } catch (err) {
                console.warn('QR code non generato:', err);
                container.appendChild(el('p', { text: 'Troppi esami per un QR code: usa "Copia link".' }));
            }
        } else {
            container.appendChild(el('p', { text: 'QR code non disponibile offline: usa "Copia link".' }));
        }

        state.lastFocus = document.activeElement;
        $('sync-modal').classList.remove('hidden');
        $('close-sync-modal').focus();
    }

    function closeSyncModal() {
        $('sync-modal').classList.add('hidden');
        if (state.lastFocus) state.lastFocus.focus();
    }

    async function copySyncLink() {
        if (!state.syncUrl) return;
        try {
            if (await copyToClipboard(state.syncUrl)) showToast('Link copiato: aprilo sull\x27altro dispositivo.', 'success');
        } catch (err) {
            window.prompt('Copia questo link sull\x27altro dispositivo:', state.syncUrl);
        }
    }

    function importFromUrl() {
        const url = new URL(window.location.href);
        let param = url.searchParams.get('sync');
        if (!param && url.hash.includes('sync=')) param = url.hash.split('sync=')[1];
        if (!param) return;

        window.history.replaceState({}, document.title, url.origin + url.pathname);
        try {
            const exams = decodeSyncData(param);
            if (exams.length === 0) return;
            const ask = state.saved.length > 0;
            if (ask && !window.confirm('Il link contiene ' + exams.length + ' esami. Vuoi aggiungerli al tuo calendario?')) return;
            const added = addExams(exams);
            showToast('Sincronizzazione completata: ' + added + ' esami importati.', 'success');
        } catch (err) {
            console.error(err);
            showToast(err.message, 'error');
        }
    }

    // ------------------------------------------------------------------
    // Service worker (funzionamento offline)
    // ------------------------------------------------------------------

    function registerServiceWorker() {
        if (!('serviceWorker' in navigator)) return;
        window.addEventListener('load', () => {
            navigator.serviceWorker.register('./sw.js').catch((err) => console.error('Service worker non registrato:', err));
        });
        let refreshing = false;
        navigator.serviceWorker.addEventListener('controllerchange', () => {
            if (refreshing) return;
            refreshing = true;
            window.location.reload();
        });
    }

    // ------------------------------------------------------------------
    // Avvio
    // ------------------------------------------------------------------

    function bindEvents() {
        const input = $('subject-input');
        input.addEventListener('input', renderSuggestions);
        input.addEventListener('keydown', onSearchKeydown);
        input.addEventListener('blur', () => setTimeout(closeSuggestions, 150));

        $('retry-btn').addEventListener('click', loadDatabase);
        $('show-manual-form-btn').addEventListener('click', () => toggleManualForm(true));
        $('cancel-manual-btn').addEventListener('click', () => toggleManualForm(false));
        $('manual-exam-form').addEventListener('submit', saveManualExam);
        $('share-exams-btn').addEventListener('click', shareExams);
        $('clear-all-exams-btn').addEventListener('click', clearAll);
        $('sync-exams-btn').addEventListener('click', openSyncModal);
        $('close-sync-modal').addEventListener('click', closeSyncModal);
        $('cancel-sync-modal-btn').addEventListener('click', closeSyncModal);
        $('copy-sync-link-btn').addEventListener('click', copySyncLink);
        $('sync-modal').addEventListener('click', (event) => {
            if (event.target === event.currentTarget) closeSyncModal();
        });
        document.addEventListener('keydown', (event) => {
            if (event.key === 'Escape' && !$('sync-modal').classList.contains('hidden')) closeSyncModal();
        });
        const today = new Date();
        $('manual-date').min = today.getFullYear() + '-' + pad(today.getMonth() + 1) + '-' + pad(today.getDate());
    }

    function init() {
        if (!Parser) {
            $('upload-status').textContent = 'Errore interno: parser.js non caricato.';
            return;
        }
        state.saved = loadSaved();
        bindEvents();
        renderSaved();
        importFromUrl();
        setInterval(renderSaved, 60000);
        loadDatabase();
        registerServiceWorker();
    }

    document.addEventListener('DOMContentLoaded', init);
})();
