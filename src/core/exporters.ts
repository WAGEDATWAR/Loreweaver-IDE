import { strToU8, zipSync, unzipSync, strFromU8 } from 'fflate';
import type { CharacterAsset, LorebookAsset, LoreEntry } from './types';

const POSITION_NUMBER: Record<string, number> = {
  before_char: 0, after_char: 1, before_an: 2, after_an: 3, at_depth: 4,
  em_top: 5, em_bottom: 6, outlet: 7,
};
const LOGIC_NUMBER: Record<string, number> = { and_any: 0, not_all: 1, not_any: 2, and_all: 3 };
const ROLE_NUMBER: Record<string, number> = { system: 0, user: 1, assistant: 2 };

/** One entry in SillyTavern World Info wire shape, preserving unknown source fields. */
export function entryToWire(e: LoreEntry, uid: number): Record<string, unknown> {
  const sourceFields = (e.extensions['sourceFields'] as Record<string, unknown> | undefined) ?? {};
  const defaults: Record<string, unknown> = {
    selectiveLogic: 0, addMemo: false, excludeRecursion: false, preventRecursion: false,
    delayUntilRecursion: false, depth: 4, group: '', groupOverride: false, groupWeight: 100,
    automationId: '', role: 0, vectorized: false, sticky: 0, cooldown: 0, delay: 0,
    matchPersonaDescription: false, matchCharacterDescription: false,
    matchCharacterPersonality: false, matchCharacterDepthPrompt: false,
    matchScenario: false, matchCreatorNotes: false,
  };
  return {
    ...defaults,
    ...sourceFields,
    uid,
    key: e.keys,
    keysecondary: e.secondaryKeys,
    comment: e.title,
    content: e.content,
    constant: e.constant,
    selective: e.selective,
    selectiveLogic: LOGIC_NUMBER[e.selectiveLogic] ?? 0,
    order: e.order,
    position: POSITION_NUMBER[e.position] ?? 0,
    disable: !e.enabled,
    probability: e.probability,
    useProbability: e.useProbability,
    depth: e.depth ?? 4,
    role: ROLE_NUMBER[e.role ?? 'system'] ?? 0,
    group: e.group ?? '',
    groupWeight: e.groupWeight ?? 100,
    groupScoring: e.groupScoring ?? false,
    excludeRecursion: e.excludeRecursion ?? false,
    preventRecursion: e.preventRecursion ?? false,
    delayUntilRecursion: e.delayUntilRecursion ?? 0,
    sticky: e.sticky ?? 0,
    cooldown: e.cooldown ?? 0,
    delay: e.delay ?? 0,
    scanDepth: e.scanDepth ?? null,
    caseSensitive: e.caseSensitive,
    matchWholeWords: e.matchWholeWords,
  };
}

/** SillyTavern World Info export: entries keyed by uid. */
export function exportSillyTavernBook(book: LorebookAsset): Record<string, unknown> {
  const entries: Record<string, unknown> = {};
  book.entries.forEach((e, i) => { entries[String(i)] = entryToWire(e, i); });
  return { name: book.name, description: book.description, scan_depth: 4, token_budget: book.tokenBudget || 2048, recursive_scanning: false, entries };
}

/** character_book (lorebook_v3) export: array entries with insertion_order. */
export function exportCharacterBook(book: LorebookAsset): Record<string, unknown> {
  return {
    name: book.name,
    description: book.description,
    scan_depth: 4,
    token_budget: book.tokenBudget || 2048,
    recursive_scanning: false,
    extensions: {},
    entries: book.entries.map((e, i) => ({
      keys: e.keys,
      secondary_keys: e.secondaryKeys,
      name: e.title,
      comment: e.title,
      content: e.content,
      constant: e.constant,
      selective: e.selective,
      insertion_order: e.order,
      priority: e.order,
      enabled: e.enabled,
      position: e.position === 'after_char' ? 'after_char' : 'before_char',
      use_regex: e.keys.some((k) => k.startsWith('/') && k.endsWith('/')),
      id: i,
      case_sensitive: e.caseSensitive,
      match_whole_words: e.matchWholeWords,
      extensions: {},
    })),
  };
}

/** Character card JSON V2 (chara_card_v2) or V3 (chara_card_v3), embedding linked books. */
export function exportCardJson(
  card: CharacterAsset,
  linkedBooks: LorebookAsset[],
  spec: 'v2' | 'v3' = 'v3',
): Record<string, unknown> {
  const book = linkedBooks[0];
  const data: Record<string, unknown> = {
    name: card.name,
    description: card.description,
    personality: card.personality,
    scenario: card.scenario,
    first_mes: card.firstMessage,
    mes_example: card.exampleMessages,
    creator_notes: card.creatorNotes,
    system_prompt: card.systemPrompt,
    post_history_instructions: card.postHistoryInstructions,
    alternate_greetings: card.alternateGreetings,
    tags: card.tags,
    creator: card.creator,
    character_version: card.characterVersion,
    extensions: {
      ...(((card.extensions['cardExtensions'] as Record<string, unknown> | undefined) ?? {})),
      talkativeness: card.talkativeness,
      depth_prompt: { prompt: card.depthPrompt.prompt, depth: card.depthPrompt.depth, role: card.depthPrompt.role },
    },
  };
  if (spec === 'v3') {
    data['nickname'] = card.nickname;
    data['group_only_greetings'] = card.groupOnlyGreetings;
    data['creation_date'] = Math.floor(card.createdAt / 1000);
    data['modification_date'] = Math.floor(Date.now() / 1000);
  }
  if (book) data['character_book'] = exportCharacterBook(book);
  return {
    spec: spec === 'v3' ? 'chara_card_v3' : 'chara_card_v2',
    spec_version: spec === 'v3' ? '3.0' : '2.0',
    data,
  };
}

// --- PNG tEXt chunks (ccv3 / chara) ---

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(strToU8(type), 4);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

export function readPngTextChunks(png: Uint8Array): Record<string, string> {
  const result: Record<string, string> = {};
  let offset = 8;
  while (offset + 12 <= png.length) {
    const view = new DataView(png.buffer, png.byteOffset + offset, 8);
    const length = view.getUint32(0);
    const type = strFromU8(png.subarray(offset + 4, offset + 8));
    if (type === 'tEXt') {
      const data = png.subarray(offset + 8, offset + 8 + length);
      const nul = data.indexOf(0);
      if (nul > 0) result[strFromU8(data.subarray(0, nul))] = strFromU8(data.subarray(nul + 1));
    }
    if (type === 'IEND') break;
    offset += 12 + length;
  }
  return result;
}

/** Embed card JSON into a PNG as ccv3 (V3) + chara (V2) base64 tEXt chunks. */
export function embedCardInPng(
  png: Uint8Array,
  card: CharacterAsset,
  linkedBooks: LorebookAsset[],
): Uint8Array {
  const v3 = btoa(unescape(encodeURIComponent(JSON.stringify(exportCardJson(card, linkedBooks, 'v3')))));
  const v2 = btoa(unescape(encodeURIComponent(JSON.stringify(exportCardJson(card, linkedBooks, 'v2')))));
  const inserts = [
    chunk('tEXt', strToU8(`ccv3\0${v3}`)),
    chunk('tEXt', strToU8(`chara\0${v2}`)),
  ];
  // Insert before IEND, dropping existing ccv3/chara chunks.
  const parts: Uint8Array[] = [png.subarray(0, 8)];
  let offset = 8;
  while (offset + 12 <= png.length) {
    const view = new DataView(png.buffer, png.byteOffset + offset, 8);
    const length = view.getUint32(0);
    const type = strFromU8(png.subarray(offset + 4, offset + 8));
    const raw = png.subarray(offset, offset + 12 + length);
    if (type === 'IEND') { parts.push(...inserts, raw); break; }
    if (type === 'tEXt') {
      const data = png.subarray(offset + 8, offset + 8 + length);
      const keyword = strFromU8(data.subarray(0, Math.max(0, data.indexOf(0))));
      if (keyword === 'ccv3' || keyword === 'chara') { offset += 12 + length; continue; }
    }
    parts.push(raw);
    offset += 12 + length;
  }
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const p of parts) { out.set(p, pos); pos += p.length; }
  return out;
}

export function extractCardFromPng(png: Uint8Array): unknown | null {
  const chunks = readPngTextChunks(png);
  const encoded = chunks['ccv3'] ?? chunks['chara'];
  if (!encoded) return null;
  try {
    return JSON.parse(decodeURIComponent(escape(atob(encoded))));
  } catch {
    return null;
  }
}

// --- CHARX (zip with card.json) ---

export function exportCharx(card: CharacterAsset, linkedBooks: LorebookAsset[]): Uint8Array {
  const files: Record<string, Uint8Array> = {
    'card.json': strToU8(JSON.stringify(exportCardJson(card, linkedBooks, 'v3'), null, 2)),
  };
  const avatar = card.avatarDataUrl.match(/^data:image\/(png|webp|jpeg|jpg);base64,(.+)$/s);
  if (avatar) {
    const ext = avatar[1] === 'jpeg' ? 'jpg' : avatar[1]!;
    files[`avatar.${ext}`] = Uint8Array.from(atob(avatar[2]!), (c) => c.charCodeAt(0));
  }
  return zipSync(files);
}

export function extractCardFromCharx(bytes: Uint8Array): unknown | null {
  try {
    const files = unzipSync(bytes);
    const name = Object.keys(files).find((n) => /(^|\/)(ccv3|chara|card)\.json$/i.test(n));
    if (!name) return null;
    const card = JSON.parse(strFromU8(files[name]!)) as Record<string, unknown>;
    const avatarName = Object.keys(files).find((n) => /(^|\/)avatar\.(png|webp|jpe?g)$/i.test(n));
    if (avatarName) {
      const ext = avatarName.split('.').pop()!.toLowerCase();
      const mime = ext === 'jpg' ? 'jpeg' : ext;
      let binary = '';
      for (const b of files[avatarName]!) binary += String.fromCharCode(b);
      card['__avatarDataUrl'] = `data:image/${mime};base64,${btoa(binary)}`;
    }
    return card;
  } catch {
    return null;
  }
}

/** Chub lorebook export: uid-keyed entries with dual-spelled fields. */
export function exportChubBook(book: LorebookAsset): Record<string, unknown> {
  const entries: Record<string, unknown> = {};
  book.entries.forEach((e, i) => {
    entries[String(i)] = {
      uid: i,
      key: e.keys, keys: e.keys,
      keysecondary: e.secondaryKeys, secondary_keys: e.secondaryKeys,
      comment: e.title, name: e.title,
      content: e.content,
      constant: e.constant, selective: e.selective,
      order: e.order, insertion_order: e.order,
      position: POSITION_NUMBER[e.position] ?? 0,
      disable: !e.enabled, enabled: e.enabled,
      probability: e.probability, useProbability: e.probability < 100,
      caseSensitive: e.caseSensitive, case_sensitive: e.caseSensitive,
      matchWholeWords: e.matchWholeWords, match_whole_words: e.matchWholeWords,
    };
  });
  return { name: book.name, description: book.description, entries };
}

/** Risu lorebook export: array entries, minimal field set. */
export function exportRisuBook(book: LorebookAsset): Record<string, unknown> {
  return {
    name: book.name,
    description: book.description,
    entries: book.entries.map((e, i) => ({
      uid: i,
      key: e.keys,
      keysecondary: e.secondaryKeys,
      comment: e.title,
      content: e.content,
      disable: !e.enabled,
      constant: e.constant,
      selective: e.selective,
      order: e.order,
      position: POSITION_NUMBER[e.position] ?? 0,
      probability: Math.max(0, Math.min(100, Math.trunc(e.probability))),
      useProbability: e.probability < 100,
      caseSensitive: e.caseSensitive,
      matchWholeWords: e.matchWholeWords,
      extensions: {},
    })),
  };
}
