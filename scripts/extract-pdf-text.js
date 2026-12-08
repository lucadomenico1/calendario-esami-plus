#!/usr/bin/env node
/**
 * Estrae il testo dal PDF del calendario, ordinato per riga, come fa l'app.
 * Utile per aggiornare la fixture dei test o per controllare un nuovo PDF.
 *
 * Uso: node scripts/extract-pdf-text.js [input.pdf] [output.txt]
 * Default: calendario/calendario.pdf -> dump.txt
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const pdfjsLib = require('pdfjs-dist/legacy/build/pdf.js');

async function extractText(inputPath) {
    const data = new Uint8Array(fs.readFileSync(inputPath));
    const pdf = await pdfjsLib.getDocument({ data }).promise;
    const pages = [];

    for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i);
        const content = await page.getTextContent();
        const items = content.items.slice().sort((a, b) => {
            if (Math.abs(a.transform[5] - b.transform[5]) > 5) return b.transform[5] - a.transform[5];
            return a.transform[4] - b.transform[4];
        });
        pages.push(items.map((item) => item.str).join(' '));
    }
    return pages.join(' ');
}

async function main() {
    const input = path.resolve(process.argv[2] || 'calendario/calendario.pdf');
    const output = path.resolve(process.argv[3] || 'dump.txt');
    const text = await extractText(input);
    fs.writeFileSync(output, text);
    console.log('Testo estratto in ' + output + ' (' + text.length + ' caratteri)');
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
