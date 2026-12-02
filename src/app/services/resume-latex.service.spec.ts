import { createEmptyResumeDetails, ResumeLatexService } from './resume-latex.service';

describe('ResumeLatexService', () => {
  const service = new ResumeLatexService();

  it('requires a name and at least one populated experience, education, or project entry', () => {
    const details = createEmptyResumeDetails();
    expect(service.validate(details)).toEqual([
      'Enter your full name.',
      'Add at least one Experience, Education, or Projects entry.',
    ]);

    details.name = 'Jordan Lee';
    details.education.push({ organization: 'Westlake University', title: 'BSc Computer Science', location: '', dates: '2020', details: '' });
    expect(service.validate(details)).toEqual([]);
  });

  it('omits empty optional sections and formats only populated form fields', () => {
    const details = createEmptyResumeDetails();
    details.name = 'Jordan Lee';
    details.experience.push({
      organization: 'Example Co',
      title: 'Software Engineer',
      location: 'Toronto',
      dates: '2022 - Present',
      details: '- Improved reliability\n* Mentored four engineers',
    });
    details.skills = 'TypeScript\nAngular';
    const source = service.generate(details);

    expect(source).toContain(String.raw`\resumesection{EXPERIENCE}`);
    expect(source).toContain(String.raw`\resumeentry{Example Co}{Toronto}{Software Engineer}{2022 - Present}`);
    expect(source).toContain(String.raw`\item Improved reliability`);
    expect(source).toContain(String.raw`\resumesection{SKILLS}`);
    expect(source).not.toContain(String.raw`\resumesection{EDUCATION}`);
    expect(source).not.toContain(String.raw`\resumesection{PROJECTS}`);
    expect(source).not.toContain(String.raw`\resumesection{CERTIFICATIONS}`);
  });

  it('escapes every special character required by the LaTeX template', () => {
    expect(service.escapeLatex('&%$#_{}~^\\')).toBe(String.raw`\&\%\$\#\_\{\}\textasciitilde{}\textasciicircum{}\textbackslash{}`);
  });
});
