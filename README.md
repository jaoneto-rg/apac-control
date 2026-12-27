# APAC Control

**Local-first document review for medication dispensing reports.**

APAC Control is a portfolio MVP for helping pharmacy teams review scanned APAC documents, classify pages, correct extracted data, and prepare medication totals for printing or spreadsheet review.

> **Review required:** OCR is not yet reliable enough to close medication totals without human verification. The app keeps uncertain values blank and only enables export after every dispensing page, medication, quantity, category, and establishment has been reviewed.

## What it does

- Accepts a scanned PDF and reports its page count before processing.
- Renders pages with PDF.js and recognizes Portuguese text with Tesseract.js in the browser.
- Classifies pages as dispensing, evaluation, denied, or unidentified.
- Extracts candidate APAC numbers, establishments, dispenser names, medication rows, and quantities.
- Lets the operator correct classifications and fields, add missing medicines, and mark each dispensing page as reviewed.
- Consolidates confirmed quantities by establishment and medication category.
- Downloads a printable PDF report and an editable Excel workbook.

## Privacy by design

PDF pages are processed in the browser. The Tesseract worker, WebAssembly core, and Portuguese language data are bundled with the app and served from the same origin; document images and OCR text are not sent to an OCR API. The app has no login, database, processing history, or server-side file storage. Closing or refreshing the page clears the document and review state from the app session.

This repository contains no patient APACs or generated OCR output. Do not add real health documents, patient names, or personally identifying test fixtures to source control.

## Current validation and limitations

The supplied example scan contains 58 pages. Local OCR classified 57 as dispensing and one as an evaluation, and identified an establishment on all 57 dispensing pages. The supplied one-page reference report lists totals for Timolol, Latanoprosta, Brimonidina, and Travoprosta.

Medication names and quantities from the scan did **not** match those reference totals reliably. Some OCR table cells are ambiguous, so they remain unconfirmed in the review screen. Dispenser and medication extraction also require page-by-page review. The sample PDFs are intentionally not included in this public project.

The sample confirmed the page classification and establishment rules; it did not validate the medication sums. Treat this as a portfolio MVP and a human-assisted workflow, not unattended clinical or inventory accounting software.

## Architecture

```text
src/app/                  Next.js screen, layout, and responsive styling
src/lib/apac/types.ts     Shared page and medication types
src/lib/apac/process-pdf.ts  PDF rendering, OCR lifecycle, and per-page progress
src/lib/apac/classifier.ts   Conservative document and establishment rules
src/lib/apac/extractors.ts   APAC, dispenser, and table-field extraction
src/lib/apac/normalize.ts    Medication-name and quantity normalization
src/lib/apac/reports.ts      PDF and Excel report generation
scripts/copy-ocr-assets.mjs  Copies local OCR assets into public/ before dev/build
```

## Tech stack

- Next.js 16, React 19, TypeScript 5
- PDF.js (`pdfjs-dist`) for local PDF reading and page rendering
- Tesseract.js 7 with the Portuguese trained data package for browser OCR
- jsPDF for PDF output
- SheetJS Community Edition for Excel output
- Node.js `node:test` for unit tests

The SheetJS package is pinned to its official 0.20.3 distribution. OCR runtime assets are copied from installed packages by the `predev` and `prebuild` scripts.

## Run locally

Requirements: Node.js 24 and npm.

```bash
npm install
npm run dev
```

Open `http://localhost:3000`. Choose a municipality, reference month and year, report category, and a PDF. After OCR finishes, review every dispensing page and correct uncertain fields before downloading the reports.

## Checks

```bash
npm test
npm run build
```

The tests cover OCR-tolerant page classification, conservative establishment matching, quantity parsing, medication normalization, medication-column association, and APAC number extraction. They use synthetic rule fixtures and do not replace validation against real APACs.

## Roadmap

- Improve OCR table alignment and quantity recognition against consented, de-identified samples.
- Add regression fixtures that contain no patient-identifying data.
- Validate generated PDF layout against the official report template.
- Add export checks for duplicate APAC numbers and unresolved review fields.

---

## Português

O **APAC Control** é um MVP de portfólio para apoiar a conferência de APACs digitalizadas e preparar totais de medicamentos para impressão ou edição em planilha.

O PDF é processado no navegador com PDF.js e Tesseract.js em português. O sistema classifica as páginas, apresenta os dados candidatos e permite corrigir estabelecimento, responsável, medicamento, quantidade e categoria. A exportação em PDF e Excel só é liberada depois que as dispensações e seus campos obrigatórios forem conferidos.

**Limite atual:** no exemplo fornecido, o OCR identificou 57 dispensações, uma avaliação e os estabelecimentos das 57 dispensações. A leitura dos medicamentos e quantidades ainda não reproduziu os totais da planilha modelo. Esses valores exigem conferência humana antes de qualquer uso operacional. Os PDFs com dados de pacientes não fazem parte deste repositório.

Para executar: use Node.js 24, rode `npm install` e `npm run dev`. Para testar e compilar: `npm test` e `npm run build`.
