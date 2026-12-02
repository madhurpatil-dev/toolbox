import { Injectable } from '@angular/core';

export interface ResumeEntry {
  organization: string;
  title: string;
  location: string;
  dates: string;
  details: string;
}

export type ResumeEntrySection = 'experience' | 'education' | 'projects';
export type ResumeField = 'name' | 'email' | 'phone' | 'location' | 'website' | 'linkedin' | 'summary' | 'skills' | 'certifications';

export interface ResumeDetails {
  name: string;
  email: string;
  phone: string;
  location: string;
  website: string;
  linkedin: string;
  summary: string;
  experience: ResumeEntry[];
  education: ResumeEntry[];
  projects: ResumeEntry[];
  skills: string;
  certifications: string;
}

const LATEX_ESCAPES: Record<string, string> = {
  '&': String.raw`\&`,
  '%': String.raw`\%`,
  '$': String.raw`\$`,
  '#': String.raw`\#`,
  _: String.raw`\_`,
  '{': String.raw`\{`,
  '}': String.raw`\}`,
  '~': String.raw`\textasciitilde{}`,
  '^': String.raw`\textasciicircum{}`,
  '\\': String.raw`\textbackslash{}`,
};

const SECTION_TITLES: Record<ResumeEntrySection, string> = {
  experience: 'EXPERIENCE',
  education: 'EDUCATION',
  projects: 'PROJECTS',
};

export function createEmptyResumeEntry(): ResumeEntry {
  return { organization: '', title: '', location: '', dates: '', details: '' };
}

export function createEmptyResumeDetails(): ResumeDetails {
  return {
    name: '',
    email: '',
    phone: '',
    location: '',
    website: '',
    linkedin: '',
    summary: '',
    experience: [],
    education: [],
    projects: [],
    skills: '',
    certifications: '',
  };
}

@Injectable({ providedIn: 'root' })
export class ResumeLatexService {
  validate(details: ResumeDetails): string[] {
    const errors: string[] = [];
    if (!details.name.trim()) errors.push('Enter your full name.');
    if (!(['experience', 'education', 'projects'] as const).some((section) =>
      details[section].some((entry) => this.entryHasContent(entry)))) {
      errors.push('Add at least one Experience, Education, or Projects entry.');
    }
    return errors;
  }

  escapeLatex(value: string): string {
    return value.replace(/[&%$#_{}~^\\]/g, (character) => LATEX_ESCAPES[character]);
  }

  generate(details: ResumeDetails): string {
    const lines = [
      String.raw`\documentclass[10pt]{article}`,
      String.raw`\usepackage[margin=0.65in]{geometry}`,
      String.raw`\usepackage[hidelinks]{hyperref}`,
      String.raw`\usepackage{enumitem}`,
      String.raw`\setlist[itemize]{leftmargin=*,nosep,topsep=2pt}`,
      String.raw`\setlength{\parindent}{0pt}`,
      String.raw`\setlength{\parskip}{2pt}`,
      String.raw`\pagestyle{empty}`,
      String.raw`\newcommand{\resumesection}[1]{\par\addvspace{7pt}\noindent\textbf{\large #1}\par\vspace{2pt}\hrule\vspace{4pt}}`,
      String.raw`\newcommand{\resumeentry}[4]{\noindent\textbf{#1}\hfill #2\\\textit{#3}\hfill\textit{#4}\par}`,
      String.raw`\begin{document}`,
      String.raw`\begin{center}`,
      String.raw`{\LARGE\textbf{${this.escapeLatex(details.name.trim() || 'Your Name')}}}`,
    ];

    const contact = [details.email, details.phone, details.location, details.website, details.linkedin]
      .map((item) => item.trim())
      .filter(Boolean);
    if (contact.length) {
      lines.push(String.raw`\\[3pt]`, String.raw`{\small ${contact.map((item) => this.escapeLatex(item)).join(String.raw`\quad\textbar\quad `)}}`);
    }
    lines.push(String.raw`\end{center}`, String.raw`\vspace{-6pt}`);

    if (details.summary.trim()) {
      lines.push(
        String.raw`\resumesection{SUMMARY}`,
        this.escapeLatex(details.summary.trim()).replace(/\r?\n/g, String.raw`\par `),
      );
    }

    for (const section of ['education', 'experience', 'projects'] as const) {
      const entries = details[section].filter((entry) => this.entryHasContent(entry));
      if (!entries.length) continue;

      lines.push(String.raw`\resumesection{${SECTION_TITLES[section]}}`);
      for (const entry of entries) {
        lines.push(
          String.raw`\resumeentry{${this.escapeLatex(entry.organization)}}{${this.escapeLatex(entry.location)}}{${this.escapeLatex(entry.title)}}{${this.escapeLatex(entry.dates)}}`,
        );
        const bullets = this.listItems(entry.details);
        if (bullets.length) {
          lines.push(String.raw`\begin{itemize}`);
          lines.push(...bullets.map((item) => String.raw`\item ${this.escapeLatex(item)}`));
          lines.push(String.raw`\end{itemize}`);
        }
      }
    }

    this.appendSimpleSection(lines, 'SKILLS', details.skills);
    this.appendSimpleSection(lines, 'CERTIFICATIONS', details.certifications);
    lines.push(String.raw`\end{document}`);
    return lines.join('\n');
  }

  private appendSimpleSection(lines: string[], title: string, value: string): void {
    const items = this.listItems(value);
    if (!items.length) return;
    lines.push(String.raw`\resumesection{${title}}`, String.raw`\begin{itemize}`);
    lines.push(...items.map((item) => String.raw`\item ${this.escapeLatex(item)}`));
    lines.push(String.raw`\end{itemize}`);
  }

  private listItems(value: string): string[] {
    return value
      .split(/\r?\n/)
      .map((line) => line.trim().replace(/^(?:[-*•]|\d+[.)])\s+/, '').trim())
      .filter(Boolean);
  }

  private entryHasContent(entry: ResumeEntry): boolean {
    return [entry.organization, entry.title, entry.location, entry.dates, entry.details].some((value) => value.trim());
  }
}
