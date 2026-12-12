# DailyWorkbench

DailyWorkbench is a responsive collection of practical tools for text, images, security, conversions, and exploring the world.

The application uses Angular 22, TypeScript, Angular Material, and RxJS. Unit tests run with Vitest.

## Software lifecycle explorer

Browse release timelines, compare versions, track products in a browser-local watchlist, and review stack lifecycle risks. The explorer also includes version-specific release-note links when the source provides them, a curated Angular/Node.js/TypeScript compatibility reference, support and EOL calendar exports, shareable filters, and recent-change history. Lifecycle reminders are checked only while the app is open and fresh product data is loaded.

## Resume LaTeX Studio

Open `/resume-latex-studio` to enter resume details in individual fields, edit the generated LaTeX, and compile a PDF using the Tectonic WebAssembly engine in a Web Worker. The resume uses a Jake's Resume-inspired, single-column layout with compact section headings, aligned dates and locations, and achievement bullets. The layout is generated locally rather than loading an external template. Resume content stays in browser storage and is never sent to an API.

The name and at least one Experience, Education, or Projects entry are required to compile. Contact details, summary, skills, certifications, and unfilled sections are optional and omitted from the output.

The engine and TeX bundle are served from `assets/latex-engine/`, copied from the installed `glyphtex-engine` package during a build. Together they are about 20 MB, loaded on the first compile, then cached by the service worker for subsequent and offline use. Browser storage may evict cached files, in which case they must be downloaded again. The bundled package set is finite: the template uses `article`, `geometry`, `hyperref`, and `enumitem`, which are included; optional or arbitrary packages are not guaranteed. The template uses standard section headings rather than optional `titlesec`.

The WASM bindings are MIT-licensed. Tectonic and the bundled TeX files retain their respective licenses; check the package and distribution notices before redistributing a built copy.

## Development server

Use Node.js 26.15.0 or later. Run `npm start` for a dev server and navigate to `http://localhost:4200/`. The application automatically reloads when source files change.

## Code scaffolding

Run `ng generate component component-name` to generate a new component. You can also use `ng generate directive|pipe|service|class|guard|interface|enum|module`.

## Build

Run `npm run build` to build the static project. Build artifacts, including the self-hosted LaTeX WASM engine and TeX bundle, are stored in `dist/` and can be deployed to Netlify or another static host.

## Netlify deployment

Configure `API_KEY` as a Netlify environment variable for the country-data function. Do not put this key in Angular source or client-side environment files. The country tools use cached/bundled data until the function can reach the REST Countries API.

## Running unit tests

Run `npm test` to execute the Vitest unit tests.

## Running end-to-end tests

Run `ng e2e` to execute the end-to-end tests via a platform of your choice. To use this command, you need to first add a package that implements end-to-end testing capabilities.

## Further help

To get more help on the Angular CLI use `ng help` or go check out the [Angular CLI Overview and Command Reference](https://angular.io/cli) page.
