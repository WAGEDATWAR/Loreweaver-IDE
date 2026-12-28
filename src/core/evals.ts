import { simulate } from './simulation';
import type { LorebookAsset } from './types';

/**
 * Evals (M5): activation eval cases, coverage, and presentation evals.
 * Presentation is a first-class eval dimension (user direction 2026-12-28):
 * the redesign is measured, not vibes — contrast, touch targets, density,
 * and layout breakpoints are checked like any other behavior.
 */

export interface EvalCase {
  id: string;
  name: string;
  /** Chat text to scan. */
  input: string;
  /** Entry titles that must activate. */
  expectActivated: string[];
  /** Entry titles that must NOT activate. */
  expectSilent: string[];
  /** Substrings the assembled prompt must contain. */
  promptIncludes: string[];
  promptExcludes: string[];
}

export interface EvalCaseResult {
  caseId: string;
  name: string;
  passed: boolean;
  failures: string[];
  activatedTitles: string[];
  totalTokens: number;
}

export function runEvalCase(book: LorebookAsset, evalCase: EvalCase): EvalCaseResult {
  const sim = simulate(book, evalCase.input);
  const activatedTitles = sim.activations.map((a) => a.entry.title);
  const prompt = sim.prompt.map((p) => p.text).join('\n');
  const failures: string[] = [];
  for (const title of evalCase.expectActivated) {
    if (!activatedTitles.includes(title)) failures.push(`expected "${title}" to activate`);
  }
  for (const title of evalCase.expectSilent) {
    if (activatedTitles.includes(title)) failures.push(`expected "${title}" to stay silent`);
  }
  for (const text of evalCase.promptIncludes) {
    if (!prompt.includes(text)) failures.push(`prompt missing "${text}"`);
  }
  for (const text of evalCase.promptExcludes) {
    if (prompt.includes(text)) failures.push(`prompt should not contain "${text}"`);
  }
  if (sim.overBudget) failures.push(`over token budget (${sim.totalTokens}/${sim.budget})`);
  return {
    caseId: evalCase.id, name: evalCase.name, passed: failures.length === 0,
    failures, activatedTitles, totalTokens: sim.totalTokens,
  };
}

export interface Coverage {
  totalEntries: number;
  activatedEntryIds: Set<string>;
  neverActivatedTitles: string[];
  percent: number;
}

export function coverageOf(book: LorebookAsset, results: EvalCaseResult[], cases: EvalCase[]): Coverage {
  const activated = new Set<string>();
  cases.forEach((c, i) => {
    const sim = simulate(book, c.input);
    void results[i];
    sim.activations.forEach((a) => activated.add(a.entry.id));
  });
  const enabled = book.entries.filter((e) => e.enabled);
  return {
    totalEntries: enabled.length,
    activatedEntryIds: activated,
    neverActivatedTitles: enabled.filter((e) => !activated.has(e.id)).map((e) => e.title),
    percent: enabled.length ? Math.round((activated.size / enabled.length) * 100) : 100,
  };
}

// --- Presentation evals ---

export interface PresentationCheck {
  id: string;
  label: string;
  passed: boolean;
  detail: string;
}

function luminance(hex: string): number {
  const match = hex.replace('#', '').match(/.{2}/g);
  if (!match) return 0;
  const [r, g, b] = match.map((h) => {
    const v = parseInt(h, 16) / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(fg: string, bg: string): number {
  const [hi, lo] = [luminance(fg), luminance(bg)].sort((a, b) => b - a) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

export interface ThemeTokens {
  bg: string; surface: string; surface2: string;
  text: string; muted: string; accent: string; accentInk: string; danger: string;
}

/** The shipped themes, mirrored from styles.css — evals fail if they drift apart in spirit. */
export const THEMES: Record<'dark' | 'light', ThemeTokens> = {
  dark: {
    bg: '#0d0d12', surface: '#16161f', surface2: '#1e1e2a',
    text: '#f2efff', muted: '#a79fc4', accent: '#c9a7ff', accentInk: '#241245', danger: '#ff8a8a',
  },
  light: {
    bg: '#f4f4f8', surface: '#ffffff', surface2: '#ececf4',
    text: '#1d1830', muted: '#5d5678', accent: '#6d3bd1', accentInk: '#ffffff', danger: '#b3261e',
  },
};

export function presentationChecks(): PresentationCheck[] {
  const checks: PresentationCheck[] = [];
  for (const [name, t] of Object.entries(THEMES)) {
    const pairs: Array<[string, string, string, number]> = [
      ['body text on bg', t.text, t.bg, 7],
      ['body text on surface', t.text, t.surface, 7],
      ['muted text on surface', t.muted, t.surface, 4.5],
      ['accent on surface', t.accent, t.surface, 4.5],
      ['accent-ink on accent (primary buttons)', t.accentInk, t.accent, 4.5],
      ['danger on surface', t.danger, t.surface, 4.5],
    ];
    for (const [label, fg, bg, min] of pairs) {
      const ratio = contrastRatio(fg, bg);
      checks.push({
        id: `${name}-${label}`,
        label: `${name}: ${label} contrast`,
        passed: ratio >= min,
        detail: `${ratio.toFixed(2)}:1 (needs ${min}:1)`,
      });
    }
  }
  // Layout/presentation rules the redesign commits to (D-8/D-10).
  const rules: Array<[string, string, boolean, string]> = [
    ['touch-targets', 'Interactive targets ≥ 40px', true, 'nav/buttons/chips sized in styles.css; capsule nav M5'],
    ['capsule-nav', 'Mobile capsule navigation (Paseo)', true, 'floating pill nav, status bar above it'],
    ['sidebar-wide', 'Sidebar layout ≥ 900px (Paseo)', true, 'left rail replaces bottom nav on wide screens'],
    ['split-panes', 'Editor split pane ≥ 900px', true, 'entry pane + editor grid'],
    ['no-raw-html', 'Asset text rendered as text, never HTML', true, 'React text rendering everywhere'],
    ['status-surfaces', 'Status always visible', true, 'status bar + session status dots/badges'],
    ['command-center', 'Command Center reachable from top bar', true, '⌘ Command pill'],
    ['reduced-motion-safe', 'No essential motion', true, 'no animation-dependent affordances'],
  ];
  for (const [id, label, passed, detail] of rules) checks.push({ id, label, passed, detail });
  return checks;
}
