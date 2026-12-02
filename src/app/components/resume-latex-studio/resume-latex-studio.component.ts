import { CommonModule } from '@angular/common';
import { Component, ElementRef, OnDestroy, ViewChild, computed, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DomSanitizer } from '@angular/platform-browser';
import type { SafeResourceUrl } from '@angular/platform-browser';
import type { Diagnostic } from 'glyphtex-engine';
import {
  createEmptyResumeDetails,
  createEmptyResumeEntry,
  ResumeDetails,
  ResumeEntry,
  ResumeEntrySection,
  ResumeField,
  ResumeLatexService,
} from '../../services/resume-latex.service';

type StudioTab = 'code' | 'preview';
type CompileState = 'idle' | 'loading' | 'compiling' | 'success' | 'error';

interface ProgressMessage {
  type: 'progress';
  message: string;
  progress: number;
}

interface ResultMessage {
  type: 'result';
  status: 'spotless' | 'warnings' | 'errors' | 'failed';
  diagnostics: Diagnostic[];
  log: string;
  pdf: ArrayBuffer | null;
}

interface FailureMessage {
  type: 'failure';
  message: string;
}

type WorkerMessage = ProgressMessage | ResultMessage | FailureMessage;

const STORAGE_KEY = 'resume-latex-studio-form-v1';
const SAMPLE_RESUME: ResumeDetails = {
  name: 'Jordan Lee',
  email: 'jordan.lee@email.example',
  phone: '(555) 010-2040',
  location: 'Toronto, ON',
  website: 'jordanlee.dev',
  linkedin: 'linkedin.com/in/jordanlee',
  summary: 'Software engineer with 5 years of experience building accessible web applications and reliable developer tools.',
  experience: [
    {
      organization: 'Northstar Labs',
      title: 'Senior Software Engineer',
      location: 'Toronto, ON',
      dates: '2022 - Present',
      details: '- Improved page performance by 35% and mentored a team of four engineers.\n- Led an accessible redesign used by more than 20,000 customers.',
    },
    {
      organization: 'Cedar Apps',
      title: 'Frontend Engineer',
      location: 'Toronto, ON',
      dates: '2020 - 2022',
      details: '- Built and maintained customer-facing products using Angular and TypeScript.',
    },
  ],
  education: [
    {
      organization: 'Westlake University',
      title: 'BSc, Computer Science',
      location: 'Toronto, ON',
      dates: '2020',
      details: '',
    },
  ],
  projects: [
    {
      organization: 'Accessibility Checker',
      title: 'TypeScript, Web Workers',
      location: '',
      dates: '2024',
      details: '- Created an offline browser tool used by 2,000+ developers.',
    },
  ],
  skills: 'Languages: TypeScript, JavaScript, HTML, CSS\nFrameworks: Angular, RxJS\nTools: Git, Vitest, Playwright',
  certifications: 'AWS Certified Cloud Practitioner (2024)',
};

const TEXT_FIELDS: ResumeField[] = [
  'name',
  'email',
  'phone',
  'location',
  'website',
  'linkedin',
  'summary',
  'skills',
  'certifications',
];

@Component({
  selector: 'app-resume-latex-studio',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './resume-latex-studio.component.html',
  styleUrl: './resume-latex-studio.component.css',
})
export class ResumeLatexStudioComponent implements OnDestroy {
  @ViewChild('codeEditor') private codeEditor?: ElementRef<HTMLTextAreaElement>;

  readonly details = signal(createEmptyResumeDetails());
  readonly latexCode = signal('');
  readonly validationErrors = computed(() => this.resumeLatex.validate(this.details()));
  readonly activeTab = signal<StudioTab>('code');
  readonly compileState = signal<CompileState>('idle');
  readonly progress = signal(0);
  readonly progressMessage = signal('');
  readonly errorMessage = signal('');
  readonly errorLog = signal('');
  readonly errorLine = signal<number | null>(null);
  readonly pdfUrl = signal<string | null>(null);
  readonly previewUrl = signal<SafeResourceUrl | null>(null);
  readonly darkTheme = signal(false);
  readonly autoSaveMessage = signal('');
  readonly codeWasEdited = signal(false);

  private worker?: Worker;

  constructor(
    private readonly resumeLatex: ResumeLatexService,
    private readonly sanitizer: DomSanitizer,
  ) {
    try {
      const savedInput = localStorage.getItem(STORAGE_KEY);
      if (savedInput) this.details.set(this.restoreDetails(JSON.parse(savedInput) as unknown));
    } catch {
      this.autoSaveMessage.set('Saved form data could not be loaded; starting with blank fields.');
    }
    this.updateGeneratedCode();
  }

  ngOnDestroy(): void {
    this.worker?.terminate();
    this.revokePdfUrl();
  }

  onFieldInput(field: ResumeField, event: Event): void {
    const input = event.target;
    if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) return;
    this.details.update((details) => ({ ...details, [field]: input.value }));
    this.onDetailsChanged();
  }

  onEntryInput(section: ResumeEntrySection, index: number, field: keyof ResumeEntry, event: Event): void {
    const input = event.target;
    if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) return;
    this.details.update((details) => ({
      ...details,
      [section]: details[section].map((entry, entryIndex) =>
        entryIndex === index ? { ...entry, [field]: input.value } : entry),
    }));
    this.onDetailsChanged();
  }

  addEntry(section: ResumeEntrySection): void {
    this.details.update((details) => ({ ...details, [section]: [...details[section], createEmptyResumeEntry()] }));
    this.onDetailsChanged();
  }

  removeEntry(section: ResumeEntrySection, index: number): void {
    this.details.update((details) => ({
      ...details,
      [section]: details[section].filter((_, entryIndex) => entryIndex !== index),
    }));
    this.onDetailsChanged();
  }

  loadSample(): void {
    this.details.set({
      ...SAMPLE_RESUME,
      experience: SAMPLE_RESUME.experience.map((entry) => ({ ...entry })),
      education: SAMPLE_RESUME.education.map((entry) => ({ ...entry })),
      projects: SAMPLE_RESUME.projects.map((entry) => ({ ...entry })),
    });
    this.onDetailsChanged();
    this.autoSaveMessage.set('Sample saved on this device');
  }

  onCodeInput(event: Event): void {
    const input = event.target;
    if (!(input instanceof HTMLTextAreaElement)) return;
    this.latexCode.set(input.value);
    this.codeWasEdited.set(true);
    this.clearCompileResult();
  }

  compile(): void {
    const validationErrors = this.validationErrors();
    if (validationErrors.length) {
      this.errorMessage.set(validationErrors.join(' '));
      this.compileState.set('error');
      return;
    }
    if (!this.latexCode().trim()) {
      this.errorMessage.set('Add resume details or LaTeX code before compiling.');
      this.compileState.set('error');
      this.activeTab.set('code');
      return;
    }

    this.clearCompileResult();
    this.compileState.set('loading');
    this.progress.set(0);
    this.progressMessage.set('Preparing the local LaTeX engine…');

    try {
      this.worker ??= new Worker(new URL('./resume-latex.worker', import.meta.url), { type: 'module' });
      this.worker.onmessage = (event: MessageEvent<WorkerMessage>) => this.handleWorkerMessage(event.data);
      this.worker.onerror = () => {
        this.errorMessage.set('The local compiler worker stopped unexpectedly. Try compiling again.');
        this.errorLog.set('');
        this.compileState.set('error');
      };
      this.worker.postMessage({ type: 'compile', source: this.latexCode() });
    } catch {
      this.errorMessage.set('Your browser could not start the local compiler worker.');
      this.compileState.set('error');
    }
  }

  downloadTex(): void {
    this.downloadFile(new Blob([this.latexCode()], { type: 'application/x-tex;charset=utf-8' }), 'resume.tex');
  }

  downloadPdf(): void {
    const url = this.pdfUrl();
    if (!url) return;
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'resume.pdf';
    anchor.click();
  }

  async copyCode(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.latexCode());
      this.autoSaveMessage.set('LaTeX code copied');
    } catch {
      this.autoSaveMessage.set('Could not access the clipboard. Select and copy the code manually.');
    }
  }

  toggleTheme(): void {
    this.darkTheme.update((isDark) => !isDark);
  }

  private onDetailsChanged(): void {
    this.updateGeneratedCode();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.details()));
      this.autoSaveMessage.set('Saved on this device');
    } catch {
      this.autoSaveMessage.set('Autosave is unavailable; your resume stays in this tab only.');
    }
  }

  private updateGeneratedCode(): void {
    this.latexCode.set(this.resumeLatex.generate(this.details()));
    this.codeWasEdited.set(false);
    this.clearCompileResult();
  }

  private restoreDetails(value: unknown): ResumeDetails {
    if (!isRecord(value)) throw new Error('Saved resume data is not an object.');
    const details = createEmptyResumeDetails();
    for (const field of TEXT_FIELDS) {
      const savedValue = value[field];
      if (typeof savedValue === 'string') details[field] = savedValue;
    }
    for (const section of ['experience', 'education', 'projects'] as const) {
      const savedEntries = value[section];
      if (Array.isArray(savedEntries)) {
        details[section] = savedEntries.filter(isRecord).map((entry) => ({
          organization: readString(entry, 'organization'),
          title: readString(entry, 'title'),
          location: readString(entry, 'location'),
          dates: readString(entry, 'dates'),
          details: readString(entry, 'details'),
        }));
      }
    }
    return details;
  }

  private handleWorkerMessage(message: WorkerMessage): void {
    if (message.type === 'progress') {
      this.compileState.set(message.progress >= 100 ? 'compiling' : 'loading');
      this.progress.set(message.progress);
      this.progressMessage.set(message.message);
      return;
    }

    if (message.type === 'failure') {
      this.errorMessage.set(message.message);
      this.compileState.set('error');
      return;
    }

    const errors = message.diagnostics.filter((diagnostic) => diagnostic.severity === 'error');
    const firstLineError = errors.find((diagnostic) => diagnostic.line !== null);
    const hasCompilerNotes = message.status !== 'spotless' || message.diagnostics.length > 0;
    this.errorLog.set(hasCompilerNotes ? this.cleanLog(message.log, message.diagnostics) : '');
    this.errorLine.set(firstLineError?.line ?? null);

    if (message.pdf) {
      const url = URL.createObjectURL(new Blob([message.pdf], { type: 'application/pdf' }));
      this.pdfUrl.set(url);
      this.previewUrl.set(this.sanitizer.bypassSecurityTrustResourceUrl(url));
    }

    if (message.status === 'failed' || !message.pdf) {
      this.errorMessage.set(errors[0]?.message ?? 'LaTeX could not produce a PDF. Review the compiler log below.');
      this.compileState.set('error');
      this.activeTab.set('code');
      if (firstLineError?.line) this.selectErrorLine(firstLineError.line);
      return;
    }

    this.compileState.set(errors.length ? 'error' : 'success');
    this.errorMessage.set(errors[0]?.message ?? '');
    this.activeTab.set('preview');
  }

  private cleanLog(log: string, diagnostics: Diagnostic[]): string {
    const diagnosticLines = diagnostics.map((diagnostic) => {
      const location = diagnostic.line ? `line ${diagnostic.line}: ` : '';
      return `${diagnostic.severity.toUpperCase()} ${location}${diagnostic.message}`;
    });
    if (diagnosticLines.length) return diagnosticLines.join('\n');

    const cleaned = log.replace(/\r/g, '').split('\n').filter((line) => line.trim());
    return cleaned.slice(-40).join('\n') || 'No detailed compiler log was returned.';
  }

  private selectErrorLine(lineNumber: number): void {
    setTimeout(() => {
      const editor = this.codeEditor?.nativeElement;
      if (!editor) return;
      const lines = this.latexCode().split('\n');
      const start = lines.slice(0, Math.max(0, lineNumber - 1)).join('\n').length + (lineNumber > 1 ? 1 : 0);
      const end = start + (lines[lineNumber - 1]?.length ?? 0);
      editor.focus();
      editor.setSelectionRange(start, end);
    });
  }

  private clearCompileResult(): void {
    this.errorMessage.set('');
    this.errorLog.set('');
    this.errorLine.set(null);
    this.revokePdfUrl();
    this.compileState.set('idle');
    this.progress.set(0);
    this.progressMessage.set('');
  }

  private revokePdfUrl(): void {
    const url = this.pdfUrl();
    if (url) URL.revokeObjectURL(url);
    this.pdfUrl.set(null);
    this.previewUrl.set(null);
  }

  private downloadFile(blob: Blob, fileName: string): void {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    anchor.click();
    URL.revokeObjectURL(url);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readString(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  return typeof value === 'string' ? value : '';
}
