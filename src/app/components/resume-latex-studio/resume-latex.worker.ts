import { TexEngine, unpackTarGz } from 'glyphtex-engine';
import type { CompileResult } from 'glyphtex-engine';

interface CompileRequest {
  type: 'compile';
  source: string;
}

type WorkerRequest = CompileRequest;

interface ProgressMessage {
  type: 'progress';
  message: string;
  progress: number;
}

interface CompileSuccessMessage {
  type: 'result';
  status: CompileResult['status'];
  diagnostics: CompileResult['diagnostics'];
  log: string;
  pdf: ArrayBuffer | null;
}

interface CompileFailureMessage {
  type: 'failure';
  message: string;
}

const WASM_URL = '/assets/latex-engine/tectonic_wasm.wasm';
const BUNDLE_URL = '/assets/latex-engine/tectonic-bundle.tar.gz';
const WASM_SIZE = 3_658_252;
const BUNDLE_SIZE = 16_108_931;
const EXPECTED_SIZE = WASM_SIZE + BUNDLE_SIZE;

let enginePromise: Promise<TexEngine> | undefined;

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  if (event.data.type !== 'compile') return;

  try {
    const engine = await loadEngine();
    self.postMessage({ type: 'progress', message: 'Compiling your resume…', progress: 100 } satisfies ProgressMessage);
    engine.addFile('resume.tex', event.data.source);

    const result = engine.compile({
      entry: 'resume.tex',
      haltOnError: true,
      minPasses: 2,
      maxPasses: 5,
    });
    const pdf = result.status === 'failed' ? undefined : engine.pdf('resume');
    const pdfBuffer = pdf ? pdf.slice().buffer as ArrayBuffer : null;
    const message: CompileSuccessMessage = {
      type: 'result',
      status: result.status,
      diagnostics: result.diagnostics,
      log: engine.log('resume') ?? '',
      pdf: pdfBuffer,
    };
    self.postMessage(message, pdfBuffer ? { transfer: [pdfBuffer] } : undefined);
  } catch (error) {
    enginePromise = undefined;
    const message: CompileFailureMessage = {
      type: 'failure',
      message: error instanceof Error ? error.message : 'The local LaTeX engine could not be loaded.',
    };
    self.postMessage(message);
  }
};

async function loadEngine(): Promise<TexEngine> {
  enginePromise ??= loadEngineAssets();
  return enginePromise;
}

async function loadEngineAssets(): Promise<TexEngine> {
  const wasm = await fetchAsset(WASM_URL, 0, WASM_SIZE, 'Loading WebAssembly engine…');
  const bundle = await fetchAsset(BUNDLE_URL, WASM_SIZE, BUNDLE_SIZE, 'Loading local TeX packages…');
  const engine = await TexEngine.load(wasm);
  engine.addFiles(await unpackTarGz(bundle));
  return engine;
}

async function fetchAsset(url: string, offset: number, expectedSize: number, message: string): Promise<Uint8Array> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Could not load ${url}. Check your connection and try again.`);
  }
  if (!response.body) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    reportProgress(offset + expectedSize, message);
    return bytes;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      loaded += value.length;
      reportProgress(offset + Math.min(loaded, expectedSize), message);
    }
  }

  const bytes = new Uint8Array(loaded);
  let cursor = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, cursor);
    cursor += chunk.length;
  }
  reportProgress(offset + expectedSize, message);
  return bytes;
}

function reportProgress(loaded: number, message: string): void {
  self.postMessage({
    type: 'progress',
    message,
    progress: Math.min(99, Math.round((loaded / EXPECTED_SIZE) * 100)),
  } satisfies ProgressMessage);
}
