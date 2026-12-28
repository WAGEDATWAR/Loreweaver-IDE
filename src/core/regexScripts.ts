/** SillyTavern-style regex scripts (extensions.regex_scripts on cards). */
export interface RegexScript {
  id: string;
  scriptName: string;
  findRegex: string;
  replaceString: string;
  trimStrings: string[];
  /** 0 = user input, 1 = AI output, 2 = slash command, 3 = world info, 5 = reasoning */
  placement: number[];
  disabled: boolean;
  markdownOnly: boolean;
  promptOnly: boolean;
  runOnEdit: boolean;
  substituteRegex: number;
  minDepth?: number | null;
  maxDepth?: number | null;
}

export const PLACEMENT_LABEL: Record<number, string> = {
  0: 'User input', 1: 'AI output', 2: 'Slash command', 3: 'World info', 5: 'Reasoning',
};

export function parseRegexScripts(raw: unknown): RegexScript[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((s): s is Record<string, unknown> => typeof s === 'object' && s !== null)
    .map((s, i) => ({
      id: typeof s['id'] === 'string' ? s['id'] : `regex-${i}`,
      scriptName: String(s['scriptName'] ?? `Script ${i + 1}`),
      findRegex: String(s['findRegex'] ?? ''),
      replaceString: String(s['replaceString'] ?? ''),
      trimStrings: Array.isArray(s['trimStrings']) ? s['trimStrings'].map(String) : [],
      placement: Array.isArray(s['placement']) ? s['placement'].map(Number) : [1],
      disabled: Boolean(s['disabled']),
      markdownOnly: Boolean(s['markdownOnly']),
      promptOnly: Boolean(s['promptOnly']),
      runOnEdit: Boolean(s['runOnEdit']),
      substituteRegex: Number(s['substituteRegex'] ?? 0),
      minDepth: typeof s['minDepth'] === 'number' ? s['minDepth'] : null,
      maxDepth: typeof s['maxDepth'] === 'number' ? s['maxDepth'] : null,
    }));
}

export function compileFind(findRegex: string): RegExp | null {
  const match = findRegex.match(/^\/(.*)\/([a-z]*)$/s);
  try {
    if (match) return new RegExp(match[1]!, match[2]!.includes('g') ? match[2]! : `${match[2]}g`);
    return new RegExp(findRegex, 'g');
  } catch {
    return null;
  }
}

export interface RegexRunResult {
  output: string;
  applied: Array<{ scriptName: string; replacements: number }>;
  errors: Array<{ scriptName: string; message: string }>;
}

/** Run enabled scripts for a placement over sample text (the regex bench). */
export function runRegexScripts(
  scripts: RegexScript[], text: string, placement: number,
  macros: Record<string, string> = {},
): RegexRunResult {
  let output = text;
  const applied: RegexRunResult['applied'] = [];
  const errors: RegexRunResult['errors'] = [];
  for (const script of scripts) {
    if (script.disabled || !script.placement.includes(placement) || !script.findRegex) continue;
    let find = script.findRegex;
    if (script.substituteRegex > 0) {
      for (const [name, value] of Object.entries(macros)) {
        find = find.split(`{{${name}}}`).join(value);
      }
    }
    const re = compileFind(find);
    if (!re) {
      errors.push({ scriptName: script.scriptName, message: `Invalid regex: ${script.findRegex}` });
      continue;
    }
    let replacements = 0;
    output = output.replace(re, (...args: unknown[]) => {
      replacements += 1;
      const groups = args.slice(1, -2) as Array<string | undefined>;
      let result = script.replaceString.replace(/\$(\d+)/g, (_, n: string) =>
        groups[Number(n) - 1] ?? '');
      for (const trim of script.trimStrings) result = result.split(trim).join('');
      return result;
    });
    applied.push({ scriptName: script.scriptName, replacements });
  }
  return { output, applied, errors };
}
