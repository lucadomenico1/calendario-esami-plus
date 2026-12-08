/**
 * Calendario Esami PLUS - parser del calendario ufficiale degli appelli.
 *
 * Trasforma il testo estratto dal PDF in una lista di appelli strutturati.
 * Non dipende dal DOM: funziona nel browser (window.CalendarParser) e in
 * Node.js (require), cosi' puo' essere verificato con i test automatici.
 */
(function (root, factory) {
    'use strict';
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.CalendarParser = factory();
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const SPLIT_APPELLI = /(?=I\s+appello:|II\s+appello:|III\s+appello:|IV\s+appello:|V\s+appello:)/i;
    const DATE_RE = /(\d{2}-\d{2}-\d{4})/;
    const TIME_RE = /\d{2}:\d{2}/;
    const ACADEMIC_YEAR_RE = /\d{4}\/\d{4}/g;
    const NEXT_EXAM_RE = /\s\d+\s+[A-ZÀ-Ú]/;
    const LEADING_NUMBER_RE = /(?:^|\s)(\d+)\s+/g;
    const LOWERCASE_RE = /[a-zà-ù]/;

    /** Parole minuscole che fanno parte del nome dell'insegnamento. */
    const NAME_CONNECTORS = ['and'];
    /** Particelle che precedono il cognome del docente. */
    const SURNAME_PREFIXES = ['DE', 'DI', "D'", 'DEL', "DELL'", 'DELLA', 'LO', 'LA', 'VAN', 'VON'];
    /** Correzioni per i nomi spezzati su piu' righe nel PDF. */
    const NAME_FIXES = {
        'ARCHITETTURA DEGLI': 'ARCHITETTURA DEGLI ELABORATORI',
        'PROGRAMMAZIONE OBJECT': 'PROGRAMMAZIONE OBJECT ORIENTED',
        'PROGRAMMAZIONESTRUT': 'PROGRAMMAZIONE STRUTTURATA E STRUTTURE DATI',
        'PROGRAMMAZIONE AND': 'PROGRAMMAZIONE E ALGORITMI'
    };

    /** Hash djb2: genera ID stabili, uguali a ogni caricamento del PDF. */
    function hashString(value) {
        let hash = 5381;
        for (let i = 0; i < value.length; i++) {
            hash = ((hash << 5) + hash + value.charCodeAt(i)) | 0;
        }
        return (hash >>> 0).toString(36);
    }

    function examId(exam) {
        return 'e_' + hashString([exam.examName, exam.profName, exam.dateStr, exam.ora, exam.aula].join('|'));
    }

    /** Converte "gg-mm-aaaa" (e un orario "hh:mm" opzionale) in timestamp locale. */
    function toTimestamp(dateStr, time) {
        const parts = String(dateStr).split('-').map(Number);
        let hours = 0;
        let minutes = 0;
        if (typeof time === 'string' && /^\d{2}:\d{2}$/.test(time)) {
            const hm = time.split(':').map(Number);
            hours = hm[0];
            minutes = hm[1];
        }
        return new Date(parts[2], parts[1] - 1, parts[0], hours, minutes).getTime();
    }

    /** Timestamp della mezzanotte che chiude il giorno dell'esame. */
    function endOfDay(dateStr) {
        const parts = String(dateStr).split('-').map(Number);
        return new Date(parts[2], parts[1] - 1, parts[0] + 1).getTime();
    }

    /** Minuscolo e senza accenti, per una ricerca piu' tollerante. */
    function normalize(value) {
        return String(value).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    }

    function detectYearLevel(context) {
        const text = context.toUpperCase();
        if (text.includes('MAGISTRALE')) return 'Magistrale';
        if (text.includes('1 ANNO') || text.includes('PRIMO ANNO') || text.includes('1° ANNO')) return '1° Anno';
        if (text.includes('2 ANNO') || text.includes('SECONDO ANNO') || text.includes('2° ANNO')) return '2° Anno';
        if (text.includes('3 ANNO') || text.includes('TERZO ANNO') || text.includes('3° ANNO')) return '3° Anno';
        return 'Altro';
    }

    /** Separa nome dell'insegnamento e docente dal testo che precede l'anno accademico. */
    function splitExamAndProfessor(examInfo) {
        let examName = 'Esame Sconosciuto';
        let profName = 'N/D';
        const yearMatches = [...examInfo.matchAll(ACADEMIC_YEAR_RE)];

        if (yearMatches.length === 0) {
            const capsMatch = examInfo.match(/([A-ZÀ-Ú']{4,}(?:\s+[A-ZÀ-Ú']{2,})*)/g);
            if (capsMatch && capsMatch.length > 0) {
                examName = capsMatch[capsMatch.length - 1];
            }
            return { examName: cleanName(examName), profName };
        }

        const lastYear = yearMatches[yearMatches.length - 1];
        let textBeforeYear = examInfo.substring(0, lastYear.index).trim();

        const numMatches = [...textBeforeYear.matchAll(LEADING_NUMBER_RE)];
        if (numMatches.length > 0) {
            const lastNum = numMatches[numMatches.length - 1];
            textBeforeYear = textBeforeYear.substring(lastNum.index + lastNum[0].length).trim();
        }

        const words = textBeforeYear.split(/\s+/);
        let splitIndex = -1;

        for (let w = 0; w < words.length; w++) {
            if (!LOWERCASE_RE.test(words[w])) continue;
            if (NAME_CONNECTORS.includes(words[w].toLowerCase())) continue;

            splitIndex = w;
            // Il cognome del docente e' in maiuscolo: torna indietro di una parola.
            if (splitIndex > 0 && !LOWERCASE_RE.test(words[splitIndex - 1])) {
                splitIndex--;
                if (splitIndex > 0) {
                    const prevWord = words[splitIndex - 1].toUpperCase();
                    if (SURNAME_PREFIXES.includes(prevWord) || prevWord.endsWith("'")) {
                        splitIndex--;
                    }
                }
            }
            break;
        }

        // Nessuna minuscola nel nome del docente: usa le euristiche di riserva.
        if (splitIndex === -1) {
            const slashIndex = words.indexOf('/');
            if (slashIndex > 1) {
                splitIndex = slashIndex - 2;
            } else if (words.length > 2) {
                splitIndex = words.length - 2;
            }
        }

        if (splitIndex > 0 && splitIndex < words.length) {
            examName = words.slice(0, splitIndex).join(' ');
            profName = words.slice(splitIndex).join(' ');
        } else {
            examName = textBeforeYear;
        }

        const fixed = NAME_FIXES[examName.toUpperCase().trim()];
        if (fixed) examName = fixed;

        return { examName: cleanName(examName), profName };
    }

    function cleanName(name) {
        return name.replace(/[\/\-;]+$/, '').trim();
    }

    function extractRoom(details, anchor) {
        const after = details.substring(details.indexOf(anchor) + anchor.length);
        let room = after.replace(/^[\s\-]+/, '').trim() || 'Non specificata';
        room = room.replace(/(\d{4}\/\d{4}).*$/, '').trim();
        room = room.replace(/;.*/, '').trim();
        return room || 'Non specificata';
    }

    /**
     * Estrae gli appelli dal testo del PDF.
     * @param {string} rawText testo completo del calendario
     * @returns {Array<object>} appelli ordinati per data
     */
    function parseExams(rawText) {
        const text = String(rawText || '').replace(/\s+/g, ' ');
        const exams = [];
        const parts = text.split(SPLIT_APPELLI);
        if (parts.length < 2) return exams;

        let currentExamInfo = parts[0];

        for (let i = 1; i < parts.length; i++) {
            const part = parts[i];
            const dateMatch = part.match(DATE_RE);
            if (!dateMatch) {
                currentExamInfo += ' ' + part;
                continue;
            }

            const dateStr = dateMatch[1];
            const timeMatch = part.match(TIME_RE);
            let endIndex = timeMatch
                ? Math.min(timeMatch.index + 80, part.length)
                : Math.min(dateMatch.index + 50, part.length);

            let details = part.substring(0, endIndex).trim();
            const nextExamMatch = details.match(NEXT_EXAM_RE);
            if (nextExamMatch) {
                details = details.substring(0, nextExamMatch.index).trim();
                endIndex = part.indexOf(details) + details.length;
            }

            const names = splitExamAndProfessor(currentExamInfo);
            const ora = timeMatch ? timeMatch[0] : 'N/D';
            const exam = {
                examName: names.examName,
                profName: names.profName,
                dateStr: dateStr,
                ora: ora,
                aula: extractRoom(details, timeMatch ? timeMatch[0] : dateStr),
                yearLevel: detectYearLevel(currentExamInfo + ' ' + part),
                timestamp: toTimestamp(dateStr, ora)
            };
            exam.id = examId(exam);
            exams.push(exam);

            currentExamInfo = part.substring(endIndex);
        }

        exams.sort((a, b) => a.timestamp - b.timestamp);
        return exams;
    }

    /** Raggruppa gli appelli per insegnamento e docente. */
    function groupExams(exams) {
        const grouped = {};
        exams.forEach((exam) => {
            if (!grouped[exam.examName]) grouped[exam.examName] = {};
            if (!grouped[exam.examName][exam.profName]) grouped[exam.examName][exam.profName] = [];
            grouped[exam.examName][exam.profName].push(exam);
        });
        return grouped;
    }

    /** Cerca gli insegnamenti che contengono la query (senza distinguere maiuscole e accenti). */
    function searchSubjects(subjects, query, limit) {
        const needle = normalize(query).trim();
        if (!needle) return [];
        const starts = [];
        const contains = [];
        subjects.forEach((subject) => {
            const hay = normalize(subject);
            if (hay.startsWith(needle)) starts.push(subject);
            else if (hay.includes(needle)) contains.push(subject);
        });
        return starts.concat(contains).slice(0, limit || 10);
    }

    return {
        parseExams,
        groupExams,
        searchSubjects,
        examId,
        toTimestamp,
        endOfDay,
        normalize,
        detectYearLevel
    };
});
