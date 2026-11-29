# Dokstep

**English** · [Українська](README.uk.md)

**Documents from samples.** Dokstep automates everyday paperwork: applications, orders,
contracts, certificates, reports. You set up a **process** once: a sequence of steps, each
holding ordinary filled-in Word documents (`.docx`) or text files (`.txt`). In these samples you
mark with the mouse what changes from case to case: names, dates, numbers, positions, amounts.
From then on, for every new case you type in only those values. The rest of the process’s
documents fill themselves in, in the right forms and with all the original formatting.

No template languages, placeholders or programming: the sample document itself is the template.

**Try it:** with [Node.js](https://nodejs.org) 22.13+ installed, run `npx dokstep`. It opens in your
browser (see [Install and run](#install-and-run)).

---

## Three key advantages

### 1. Free

No subscriptions, no per-seat fees, no limits on processes, documents or cases. Dokstep runs on
your own computer or server, and you can use it as much as you like. All third-party components
are under free licences (MIT, Apache-2.0, OFL).

### 2. No internet needed

Once installed, Dokstep works **fully offline**. The server, database, fonts and Ukrainian
declension all run on your computer. It can run in a closed network or on a computer that is
never connected to the internet.

- Documents, samples and entered data **are never sent anywhere**: not to third-party servers,
  not to the developers.
- No telemetry, analytics, ads or third-party accounts.
- Everything is stored in one folder on your disk that you fully control.

### 3. No generative AI

No language models (like ChatGPT) and no cloud AI services.

- **Predictable results.** Documents are produced by clear rules that you set: the same data
  always gives the same result. Nothing is invented, rephrased or changed behind your back.
- **Your texts stay yours.** Nobody analyses them, stores them on someone else’s servers or uses
  them to train models.

> In fairness: to decline Ukrainian surnames correctly, the shevchenko.js library classifies the
> surname type with a small built-in model. It ships with the app, runs only on your computer,
> generates nothing and does not learn from your data.

### Who it is for

Because of these three properties, Dokstep suits everyone for whom **document confidentiality is
a must**:

- public bodies and military units;
- HR and accounting departments;
- lawyers and notaries;
- medical institutions;
- anyone who cannot or does not want to share personal data with third parties.

---

## Features

### Processes, steps, samples

- A **process** is an ordered set of steps, e.g. “Employee onboarding”: offer letter →
  employment contract → welcome email.
- Each step can hold several `.docx` and `.txt` samples (drag and drop or file picker).
- A sample is shown as a sheet of paper: paragraphs, tables, headers and footers, footnotes,
  basic formatting (bold, italic, underline, size, colour, highlighting).

### Marks and fields

- Select a part of a sample. The selection snaps to whole words (Alt/Shift for an exact
  selection). Then choose:
  - **New field** (yellow) — the value is typed in when documents are generated;
  - **Use a field** (green) — the value comes from a field of this or an earlier step.
- One click marks all identical text in the step’s documents.
- If the sample shows a derived form (e.g. a Ukrainian name in the genitive), give the base
  value and the form of the selection. A live check shows whether the result matches.
- Every mark is labelled **in the page margin** next to its paragraph. Click it to change it.
- **Auto-fill:** a field can default to another field’s value with a transformation, e.g.
  “contract date = offer date + 3 days”. An empty field means the automatic value, which can
  always be overridden by hand.
- **Field types:** text, **date**, **number** or **gender**, guessed from the sample and changeable
  in the field’s settings. A field can be **required**, and a number like `45-к` or `EC-045` can
  **count up automatically** in every new case.
- **Directory link:** a field can be filled from the directory — a role (e.g. “Director”) and
  which detail of the entry to use (full name, position, address…).

### Value transformations

| What        | Options                                                                                                   |
| ----------- | --------------------------------------------------------------------------------------------------------- |
| Case        | all seven Ukrainian cases; declension of full names (gender detected automatically), military ranks and positions |
| Name format | as is · Ukrainian official: `SURNAME Given Patronymic` · `Given SURNAME` · `G.P. SURNAME` · `SURNAME G.P.` · `SURNAME` · common / English: `Emily Carter` · `E. J. Carter` · `Carter, Emily` · `Carter`; possessive `Emily Carter’s` |
| In words    | numbers in English or Ukrainian, optionally as money (UAH, USD, EUR, GBP): `£41,500.50` → “forty-one thousand five hundred pounds and fifty pence”, `18 000` → «вісімнадцять тисяч гривень» |
| By gender   | a masculine / feminine / neutral text chosen by gender: he/she/they, his/her/their, Mr/Ms/Mx, «ознайомлений/ознайомлена» |
| Letter case | UPPERCASE · lowercase · Capitalised                                                                       |
| Date        | shift by ± days; formats `05.08.2026` · `2026-08-05` · `5 August 2026` · `August 5, 2026` · `5 серпня 2026 року` · `«05» серпня 2026 року` |

Declension is done by [shevchenko.js](https://github.com/tooleks/shevchenko-js) with its
extension for military ranks and positions. English needs no declension; English documents use
the common name formats, the possessive, numbers in words and gender choices instead.

- **Names:** Latin-script names are read in English order — given name, middle names, surname
  last; Cyrillic ones by the Ukrainian rules.
- **Numbers in words** follow British style (“one hundred and five”) in English and the correct
  gender and plural forms in Ukrainian («одна тисяча», «дві гривні», «п’ять тисяч»).
- **Gender** comes from a field of the **Gender** type (a drop-down when generating), from words
  like “female” or «жінка», or — for Ukrainian full names only — from the name itself. English
  names are never guessed from: add a Gender field. Fields without a mark (like Gender) are added
  with the “+ Field” button.

### Suggestions

For each step, Dokstep looks for the values of existing fields (of this and earlier steps) in
the step’s documents, in every case and name format. Matches are underlined with a violet dashed
line and can be marked with one click, or all at once. Names, dates and titles in later steps get
linked almost automatically.

### Editing samples in the app

The “Edit text” mode above a document:

- **Paragraph text:** click a paragraph (a line in `.txt`) and edit it in place.
  - **Enter** splits the paragraph at the cursor, **Ctrl/⌘+Enter** saves, **Esc** cancels.
  - **Backspace** at the start / **Delete** at the end joins with the previous / next paragraph.
  - **Shift+Enter** inserts a line break (`.docx`).
- **Paragraphs and tables:** buttons add or delete a paragraph; in a table, add a row (a copy
  of the current one without text) or delete a row.
- **Formatting:** select text with the mouse to get the **B / I / U / font size** toolbar
  (`.docx`).
- **Replace file:** “Replace file” uploads a new version of the sample, e.g. fixed in Word. The
  paragraphs of the two versions are matched and the marks move onto the same words. Marks that
  cannot be found are removed, with a message.

With every change:

- only the changed words are rewritten, so the rest of the text keeps its formatting;
- marks move with the text; a mark that a change only partly touched is removed, with a message;
- the last change of each document can be undone, marks included.

### Generating documents

- A **case** is one set of entered values for a process. The form goes step by step.
- On the right is a **live preview** of the finished document: values already declined and
  formatted, unfilled places shown as `[Field name]`.
- Download documents one by one, all documents of a step, or the whole case as one `.zip` (a
  folder per step).
- The file name is a pattern with field values, e.g.
  `Employment contract {Contract number} {Candidate name}`.
- **Checks before downloading:** wrong dates and numbers are flagged as you type, required fields
  are marked ★, and before generating, Dokstep lists what is missing or wrong (with a link to each
  field). “Generate anyway” is always possible.
- **Dates:** a calendar button and “Today”; the date is written in the style of the sample.
- **Duplicate case** starts a new case with the same data; automatic numbers move on to the next
  one (`EC-045` → `EC-046`).
- **From the directory:** one pick fills every field of a role (e.g. the director’s name and
  position); the book button saves typed values as a new entry.

### Directory

People and organisations that recur in your documents, saved once on the **Directory** page (link
in the header):

- **people:** full name, position, rank or title, address, phone, ID number, email;
- **organisations:** name, company number, address, head, phone, email.

Names are kept in their base form; declension and name formats are applied by the field’s
transformation as usual. Saving the same name again updates the entry instead of duplicating it.
The directory is personal data: it is part of backups but **never** goes into `.dokstep` exports
(only the fields’ links to roles do).

### Getting started

On the first visit the home page shows a four-step welcome (upload a sample → mark what changes →
fill in a case → download) with a button that opens the example. The **How it works** page in the
header explains the terms, transformations, file formats and where the data lives.

### Export and import of processes

Move your processes to another computer or share them with colleagues, without a shared server.

- **Export.** **Data → Export processes…** on the home page lets you pick all or some processes; the
  button on a process card exports just that one. The result is a single `.dokstep` file with
  the steps, fields, marks, transformations and the original samples.
- **Cases only if you choose.** By default, entered data (cases) is not included, as it contains
  personal data. It can be added with a separate checkbox. The directory is never exported.
- **Import.** **Data → Import processes…** adds the file’s processes as **new** ones: existing processes
  are never overwritten, and a taken name gets a number, e.g. “… (2)”.
- **Safe reading.** A file from someone else is treated as untrusted. Every sample is read again,
  marks that do not point at a real place are skipped with a message, and a damaged file is not
  imported at all: either all processes of a file are added, or none.
- A `.dokstep` file is an ordinary zip archive with `manifest.json` (the processes as JSON) and a
  `documents/` folder with the samples, so its contents can always be checked.

### Interface languages

The interface is available in **English and Ukrainian**. The ENG / УКР switch in the header acts
immediately and is remembered in the browser. On the first visit the browser’s language decides.
Only the interface is translated: process names, field labels and the documents stay as written.
“Open example” creates the demo in the interface language — in English, the “Employee
onboarding” process (offer letter → employment contract → `.txt` welcome email).

### Formats

- **`.docx`** — inserted text takes the formatting of the place it replaces. Headers, footers,
  tables, styles and the rest of the document stay untouched. The highlighting used in a sample
  to mark the changing parts is removed from the finished document.
- **Other formats** get a clear explanation instead of a bare error: `.doc`, `.odt` and `.rtf`
  should be opened in Word or LibreOffice and saved as `.docx`; a `.pdf` is not editable text, so
  the original document is needed.
- **`.txt`** — every line is a paragraph.
  - The encoding is detected automatically: UTF-8 with or without BOM, UTF-16, Windows-1251.
  - Output is UTF-8. A BOM is added if the sample had one or was not UTF-8, so older editors show
    Cyrillic correctly.
  - Line endings (`\r\n` / `\n`) are kept.

### Reliability

Entered data is not lost on a page reload, a closed browser, or a crashed or unreachable server:

- every change is written to the browser’s storage **at once**, then sent to the server, retried
  until it succeeds. The status in the header shows whether everything is saved;
- closing a tab sends a last request that the browser completes;
- on opening a page, changes the server has not received yet are restored and sent
  automatically;
- every save carries a revision, so a late request never overwrites newer data;
- on the server, SQLite confirms a save only after it is on disk. A sample edit is stored together
  with its marks in one transaction, and only after the result is verified.

---

## Install and run

You need **[Node.js](https://nodejs.org) 22.13 or newer** (the LTS version is fine). Then, in a
terminal:

```bash
npx dokstep
```

Dokstep starts and opens in your browser. That’s all: no database, account or internet
connection is needed after the download. To keep it installed instead of downloading it each time:

```bash
npm install -g dokstep
dokstep
```

- **Your data** is kept in your user folder, separate from the program, so updating never touches
  it. Windows: `%LOCALAPPDATA%\Dokstep`. macOS: `~/Library/Application Support/Dokstep`. Linux:
  `~/.local/share/dokstep`. The path is printed at start.
- **Update:** `npx dokstep@latest` (or `npm install -g dokstep@latest`).
- **Stop:** Ctrl+C in the terminal. Starting it again while it runs just opens the browser.
- **Only this computer** can open it by default. `dokstep --host 0.0.0.0` makes it reachable from your
  network, but there is no login yet, so anyone who can reach it sees all data.

| Option                | Default         | Purpose                                         |
| --------------------- | --------------- | ----------------------------------------------- |
| `-p`, `--port <n>`    | `3000`          | port; the next free one is used if it is taken  |
| `--host <addr>`       | `127.0.0.1`     | address to listen on                            |
| `-d`, `--data <dir>`  | your user folder | where the data is kept                         |
| `--no-open`           | —               | do not open the browser                         |

`PORT`, `HOST` and `DATA_DIR` environment variables work as well.

## Quick start (from source)

Requires **Node.js ≥ 22.13** (the built-in `node:sqlite` is used; no separate database needed).

```bash
npm install
npm run dev        # http://localhost:5173
```

On the home page, press **“Open example”**. A ready-made process is created with its fields
already marked. Press “Generate documents”, type in other data — and get finished documents.

### Production

```bash
npm run build
npm start                      # http://localhost:3000
```

`npm start` runs the server over plain HTTP, by default for this computer only; with
`HOST=0.0.0.0` also on the local network (e.g. `http://192.168.1.10:3000`). Protection against
cross-site requests stays on.

| Variable          | Default            | Purpose                                                        |
| ----------------- | ------------------ | -------------------------------------------------------------- |
| `DATA_DIR`        | `./data`           | folder with the `dokstep.db` database (processes, samples, cases) |
| `PORT` / `HOST`   | `3000` / `127.0.0.1` | server address                                               |
| `BODY_SIZE_LIMIT` | `100M`             | largest uploaded file (sample, export)                         |
| `ORIGIN`          | —                  | set when Dokstep runs behind an HTTPS proxy, e.g. `https://docs.example.org` |

All data lives in the one `DATA_DIR` folder.

### Backup and restore

- **Backup:** choose **Data → Download backup** on the home page. It downloads `dokstep-backup-<date>.db`, a
  complete copy of all processes, samples, cases and the directory, consistent even while someone is saving. It
  contains personal data: keep it somewhere safe, e.g. on another disk or a USB stick.
- **Restore:** choose **Data → Restore from backup…** and pick a backup file. After a confirmation, **all**
  current data is replaced with the backup’s contents.
  - The file is checked first (a real, intact Dokstep backup, every record readable); if anything
    is wrong, nothing changes.
  - Before replacing, the current data is saved automatically to `DATA_DIR/backups/` (the five
    newest copies are kept), so a restore can itself be undone by restoring that copy.
  - The replacement is a single transaction, and backups from older Dokstep versions work too.
  - Unsaved edits that other open browser tabs still keep from before the restore are discarded
    instead of overwriting the restored data.
- **Manual restore** (e.g. if the app does not start): stop Dokstep, replace `DATA_DIR/dokstep.db`
  with the backup file (renamed to `dokstep.db`; delete `dokstep.db-wal` and `dokstep.db-shm` if
  present), start Dokstep again.

The internet is needed only once, for `npm install`. To install Dokstep on a computer without
network access, build it (`npm run build`) where the internet is available and copy the project
folder together with `node_modules` and `build`. From then on it works fully offline.

---

## Technology

SvelteKit · Svelte 5 · TypeScript · Tailwind CSS 4 · SQLite (`node:sqlite`) · JSZip + xmldom for
`.docx` · shevchenko.js for declension · Vitest · Biome. Fonts: Onest (interface) and Tinos
(documents).

## How it works

- A **mark** is a character range in a paragraph’s text: `(part#paragraph index, start, end)`.
  A paragraph’s text is all its fragments together, with a tab counted as `\t` and a line break
  as `\n`. Preview, filling and editing share this model (`src/lib/server/docx/xml.ts`).
- **Filling a `.docx`:** text runs are cut at the range boundaries and the value takes the place
  of the first one. The rest of the document’s XML is unchanged (`src/lib/server/docx/fill.ts`).
- **Editing a sample** finds the changed words with a word-level diff (Myers’ algorithm) and
  applies only those.
  - Every paragraph operation describes how the paragraph list changed. The server re-reads the
    result, compares it with that description, and renumbers the marks from it
    (`src/lib/editor.ts`, `src/lib/server/docx/edit.ts`).
  - Replacing a file matches the paragraphs of the two versions; marks follow the word changes.
- **Autosave** works through browser storage and sequential, revisioned requests
  (`src/lib/autosave.svelte.ts`).
- **Translations** are plain dictionaries (`src/lib/i18n/uk.ts`, `en.ts`) with plural rules; the
  type checker requires every key in both languages.

## Project structure

```
src/lib/types.ts                 model: process, step, field, mark, transformation, case
src/lib/transform.ts             date, name, gender and letter-case transformations (client and server)
src/lib/numwords.ts              numbers in words (English, Ukrainian), money amounts
src/lib/editor.ts                finding text, comparing texts, moving marks
src/lib/directory.ts             directory roles: filling fields from entries and back
src/lib/numbering.ts             next number for automatic numbering
src/lib/fieldKind.ts             guessing a field's type from the sample
src/lib/fileFormats.ts           supported formats, advice for the others
src/lib/autosave.svelte.ts       autosave without data loss
src/lib/fillPreview.ts           live preview of the finished document
src/lib/i18n/                    interface translations (uk.ts, en.ts) and language choice
src/lib/server/db.ts             SQLite: processes, samples, cases, transactions, undo
src/lib/server/engine.ts         field values, document and .zip generation, suggestions
src/lib/server/transform.ts      Ukrainian declension (shevchenko.js)
src/lib/server/documents.ts      picks the handler by format (.docx / .txt)
src/lib/server/docx/             paragraph model, preview, filling, editing
src/lib/server/text.ts           .txt: encodings, preview, filling, editing
src/lib/server/exchange.ts       export and import of processes (.dokstep)
src/lib/server/demo.ts           demo processes (English and Ukrainian)
src/lib/components/              document preview, mark panel, transformations, header, icons
src/routes/                      home, process editor, cases, directory, help, API
tests/                           tests (Vitest)
```

## Development

```bash
npm test           # tests
npm run check      # type checking (svelte-check)
npm run lint       # Biome
npm run format
```

To add an interface text, add its key to `src/lib/i18n/uk.ts` and `src/lib/i18n/en.ts` and use
`t('key')` in a component (`const { t } = useI18n()`), or `translate(locals.lang, 'key')` on the
server.

## Limitations

- Edit columns, merged cells, table borders and Word styles in Word, then use “Replace file”.
  The app does not reproduce formatting inherited from styles, so the preview is close to Word
  but not identical.
- Unsaved changes are kept in the browser where they were made. If one process is edited from two
  devices at the same time, the last save wins.
- Only the last change of each sample can be undone.
- Declension and the Ukrainian name formats apply to Ukrainian text.

## Roadmap

- Repeating blocks: a table row or a group of paragraphs per list item (witnesses, attachments).
- Optional paragraphs that disappear when a field is empty.
- Field types: choice from a list, calculated fields.
- Batch generation from a spreadsheet (one case per row).
- Users and access rights for teamwork.
