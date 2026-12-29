# APAC Control

**Local-first document review for medication dispensing reports.**

APAC Control is a portfolio MVP for helping pharmacy teams review scanned APAC documents, classify pages, correct extracted data, and prepare medication totals for printing or spreadsheet review.

> **Automatic totals:** the app reads medication names and dispensed quantities from each APAC, then consolidates the numbers into a PDF or Excel report. Export stays disabled when any dispensing page or quantity could not be read, so incomplete totals are not presented as final.

## What it does

- Accepts multiple PDFs, ZIP archives containing PDFs, and folders in compatible browsers.
- Reads a PDF text layer with PDF.js first, then uses local Portuguese OCR only when the text layer is missing or incomplete.
- Classifies pages as dispensing, evaluation, denied, other process, or unidentified.
- Extracts candidate APAC numbers, establishments, dispenser names, medication rows, and quantities.
- Processes files sequentially, reports per-file and per-page progress, and continues after individual errors.
- Flags identical files and repeated APAC numbers for review.
- Lets the user correct classifications, establishments, dispensers, medications, and quantities while opening the original PDF page.
- Consolidates quantities by category, with an overall total and detail for each establishment.
- Downloads a PDF report, an editable Excel workbook, and a combined print PDF made from original PDF pages.

## Privacy by design

PDF pages are processed in the browser. The Tesseract worker, WebAssembly core, and Portuguese language data are bundled with the app and served from the same origin; document images and OCR text are not sent to an OCR API. The app has no login, database, processing history, or server-side file storage. Closing or refreshing the page clears the document and review state from the app session.

This repository contains no patient APACs or generated OCR output. Do not add real health documents, patient names, or personally identifying test fixtures to source control.

## Current validation and limitations

The locally supplied `scans-testes.zip` contains 29 PDFs and 30 pages. PDF.js could read a text layer from all 30 pages; one source PDF contains two pages. The current text classification rules label 23 pages as evaluation, three as denied, one as dispensing, and three as unidentified. These are classifier outputs, not ground truth. On the page labeled as dispensing, the text layer identifies an establishment and APAC number, but medication and dispenser fields still need review. The ZIP is not stored in the repository.

The 500-document target has not been load-tested. ZIP extraction is bounded at 250 MB compressed / 700 MB expanded, and browser memory use for large archives still needs measurement.

An earlier supplied example scan contains 58 pages. Local OCR classified 57 as dispensing and one as an evaluation, and identified an establishment on all 57 dispensing pages. The supplied one-page reference report lists totals for Timolol, Latanoprosta, Brimonidina, and Travoprosta.

Medication names and quantities from the scan did **not** match those reference totals reliably. Some OCR table cells are ambiguous, so they remain unconfirmed in the review screen. Dispenser and medication extraction also require page-by-page review. The sample PDFs are intentionally not included in this public project.

The sample confirmed the page classification and establishment rules; it did not validate the medication sums. Treat this as a portfolio MVP and a human-assisted workflow, not unattended clinical or inventory accounting software.

## Architecture

```text
src/app/                  Next.js screen, layout, and responsive styling
src/lib/apac/types.ts     Shared page and medication types
src/lib/apac/process-pdf.ts  Native PDF text reading, OCR fallback, and per-page progress
src/lib/apac/process-batch.ts  Sequential file queue, duplicate detection, and isolated errors
src/lib/apac/import-files.ts  Local ZIP and folder import
src/lib/apac/print-pdf.ts  Original-page concatenation for batch printing
src/lib/apac/text-layer.ts  PDF text-coordinate normalization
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
- `pdf-lib` for copying original pages into the batch print file
- `fflate` for local ZIP extraction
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

Open `http://localhost:3000`. Choose a municipality, reference month and year, report category, and a PDF. After OCR finishes, inspect the consolidated totals and download either the PDF or Excel report. Export is enabled when every dispensing page and its medication quantities were read.

## Checks

```bash
npm test
npm run build
```

The tests cover OCR-tolerant page classification, conservative establishment matching, quantity parsing, medication normalization, medication-column association, and APAC number extraction. They use synthetic rule fixtures and do not replace validation against real APACs.

## Roadmap

- Improve medication and dispenser extraction against consented, de-identified samples.
- Add more regression fixtures that contain no patient-identifying data.
- Validate generated report layout against the official report template.
- Run controlled 100-document and 500-document performance tests.

---

## Português

O **APAC Control** importa vários PDFs ou um ZIP, lê a camada de texto primeiro e usa OCR local em português como alternativa. O fluxo mantém a origem de cada página, classifica documentos, permite conferência manual, consolida os totais por categoria e estabelecimento, e oferece relatórios PDF/Excel e um PDF de impressão montado com as páginas originais.

O PDF é processado no navegador com PDF.js e Tesseract.js em português. O sistema captura o nome completo do medicamento e a quantidade da mesma linha da tabela, soma os itens e permite baixar PDF ou Excel. A exportação fica bloqueada se alguma página ou quantidade não puder ser lida.

**Limite atual:** no exemplo fornecido, o OCR identificou 57 dispensações, uma avaliação e os estabelecimentos das 57 dispensações. A leitura dos medicamentos e quantidades ainda não reproduziu os totais da planilha modelo. Esses valores exigem conferência humana antes de qualquer uso operacional. Os PDFs com dados de pacientes não fazem parte deste repositório.

Para executar: use Node.js 24, rode `npm install` e `npm run dev`. Para testar e compilar: `npm test` e `npm run build`. A meta de 500 documentos ainda precisa de teste de carga.
