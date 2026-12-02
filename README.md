# EverydayStack

EverydayStack is a responsive collection of practical tools for text, images, security, conversions, and exploring the world.

The application uses Angular 22, TypeScript, Angular Material, and RxJS. Unit tests run with Vitest.

## Software lifecycle explorer

Browse release timelines, compare versions, track products in a browser-local watchlist, and review stack lifecycle risks. The explorer also includes version-specific release-note links when the source provides them, a curated Angular/Node.js/TypeScript compatibility reference, support and EOL calendar exports, shareable filters, and recent-change history. Lifecycle reminders are checked only while the app is open and fresh product data is loaded.

## Development server

Use Node.js 26.13.0 or later. Run `npm start` for a dev server and navigate to `http://localhost:4200/`. The application automatically reloads when source files change.

## Code scaffolding

Run `ng generate component component-name` to generate a new component. You can also use `ng generate directive|pipe|service|class|guard|interface|enum|module`.

## Build

Run `npm run build` to build the project. Build artifacts are stored in `dist/`.

## Netlify deployment

Configure `API_KEY` as a Netlify environment variable for the country-data function. Do not put this key in Angular source or client-side environment files. The country tools use cached/bundled data until the function can reach the REST Countries API.

## Running unit tests

Run `npm test` to execute the Vitest unit tests.

## Running end-to-end tests

Run `ng e2e` to execute the end-to-end tests via a platform of your choice. To use this command, you need to first add a package that implements end-to-end testing capabilities.

## Further help

To get more help on the Angular CLI use `ng help` or go check out the [Angular CLI Overview and Command Reference](https://angular.io/cli) page.
