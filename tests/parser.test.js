'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Parser = require('../parser.js');

const sample = fs.readFileSync(path.join(__dirname, 'fixtures', 'calendario-sample.txt'), 'utf8');

test('estrae tutti gli appelli dal calendario di esempio', () => {
    const exams = Parser.parseExams(sample);
    assert.equal(exams.length, 131);
});

test('ogni appello ha data, orario e campi obbligatori validi', () => {
    for (const exam of Parser.parseExams(sample)) {
        assert.match(exam.dateStr, /^\d{2}-\d{2}-\d{4}$/);
        assert.ok(exam.ora === 'N/D' || /^\d{2}:\d{2}$/.test(exam.ora), 'orario non valido: ' + exam.ora);
        assert.ok(exam.examName.length > 0);
        assert.ok(exam.profName.length > 0);
        assert.ok(Number.isFinite(exam.timestamp));
    }
});

test('gli appelli sono ordinati per data', () => {
    const exams = Parser.parseExams(sample);
    for (let i = 1; i < exams.length; i++) {
        assert.ok(exams[i - 1].timestamp <= exams[i].timestamp);
    }
});

test('gli ID sono univoci e stabili tra due letture', () => {
    const first = Parser.parseExams(sample).map((e) => e.id);
    const second = Parser.parseExams(sample).map((e) => e.id);
    assert.deepEqual(first, second);
    assert.equal(new Set(first).size, first.length);
});

test('riconosce insegnamento, docente e anno di un appello noto', () => {
    const exam = Parser.parseExams(sample).find((e) => e.examName === 'ALGORITMI AVANZATI');
    assert.ok(exam, 'appello di Algoritmi Avanzati non trovato');
    assert.notEqual(exam.profName, 'N/D');
});

test('un testo senza appelli restituisce una lista vuota', () => {
    assert.deepEqual(Parser.parseExams(''), []);
    assert.deepEqual(Parser.parseExams('Nessun calendario disponibile'), []);
});

test('toTimestamp combina data e orario nel fuso locale', () => {
    const ts = Parser.toTimestamp('26-10-2026', '09:30');
    const date = new Date(ts);
    assert.equal(date.getFullYear(), 2026);
    assert.equal(date.getMonth(), 9);
    assert.equal(date.getDate(), 26);
    assert.equal(date.getHours(), 9);
    assert.equal(date.getMinutes(), 30);
    assert.equal(new Date(Parser.toTimestamp('26-10-2026', 'N/D')).getHours(), 0);
});

test('endOfDay restituisce la mezzanotte successiva', () => {
    const end = new Date(Parser.endOfDay('31-12-2026'));
    assert.equal(end.getFullYear(), 2027);
    assert.equal(end.getMonth(), 0);
    assert.equal(end.getDate(), 1);
});

test('searchSubjects ignora maiuscole e accenti e privilegia le corrispondenze iniziali', () => {
    const subjects = ['PROGRAMMAZIONE E ALGORITMI', 'ALGORITMI AVANZATI', "CALCOLO DELLE PROBABILITA'", 'ANALISI MATEMATICA'];
    assert.deepEqual(Parser.searchSubjects(subjects, 'algo'), ['ALGORITMI AVANZATI', 'PROGRAMMAZIONE E ALGORITMI']);
    assert.deepEqual(Parser.searchSubjects(subjects, 'probabilità'), ["CALCOLO DELLE PROBABILITA'"]);
    assert.deepEqual(Parser.searchSubjects(subjects, '   '), []);
    assert.equal(Parser.searchSubjects(subjects, 'a', 2).length, 2);
});

test('detectYearLevel riconosce anno di corso e magistrale', () => {
    assert.equal(Parser.detectYearLevel('INFORMATICA - 1 anno -'), '1° Anno');
    assert.equal(Parser.detectYearLevel('secondo anno'), '2° Anno');
    assert.equal(Parser.detectYearLevel('LAUREA MAGISTRALE - 2 anno'), 'Magistrale');
    assert.equal(Parser.detectYearLevel('corso singolo'), 'Altro');
});

test('groupExams raggruppa per insegnamento e docente', () => {
    const grouped = Parser.groupExams([
        { examName: 'A', profName: 'X' },
        { examName: 'A', profName: 'X' },
        { examName: 'A', profName: 'Y' },
        { examName: 'B', profName: 'X' }
    ]);
    assert.equal(grouped.A.X.length, 2);
    assert.equal(grouped.A.Y.length, 1);
    assert.equal(grouped.B.X.length, 1);
});
