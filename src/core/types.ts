export const SCHEMA_VERSION = 5 as const;

export type AssetKind =
  | 'lorebook' | 'character' | 'persona' | 'scenario' | 'promptPreset'
  | 'regexPack' | 'template' | 'styleGuide' | 'sourceCorpus' | 'collection';

export type EntryKind =
  | 'character' | 'place' | 'faction' | 'item' | 'event' | 'concept' | 'rule' | 'other';

export type EntryPosition =
  | 'before_char' | 'after_char' | 'before_an' | 'after_an'
  | 'at_depth' | 'em_top' | 'em_bottom' | 'outlet';

export type SelectiveLogic = 'and_any' | 'and_all' | 'not_any' | 'not_all';
export type InjectionRole = 'system' | 'user' | 'assistant';

export interface Provenance {
  source?: string;
  sourceFormat?: string;
  importedAt?: number;
  cutoff?: string;
  citations?: string[];
}

export interface EntryRelation { type: string; targetEntryId: string; note?: string }

export interface LoreEntry {
  id: string;
  kind: EntryKind;
  title: string;
  keys: string[];
  secondaryKeys: string[];
  tags: string[];
  content: string;
  notes: string;
  enabled: boolean;
  constant: boolean;
  selective: boolean;
  selectiveLogic: SelectiveLogic;
  caseSensitive: boolean;
  matchWholeWords: boolean;
  order: number;
  position: EntryPosition;
  depth?: number;
  role?: InjectionRole;
  probability: number;
  useProbability: boolean;
  tokenLimit: number;
  charLimit: number;
  color: string;
  group?: string;
  groupWeight?: number;
  groupScoring?: boolean;
  excludeRecursion?: boolean;
  preventRecursion?: boolean;
  delayUntilRecursion?: number;
  sticky?: number;
  cooldown?: number;
  delay?: number;
  scanDepth?: number;
  outletName?: string;
  relations: EntryRelation[];
  provenance?: Provenance;
  extensions: Record<string, unknown>;
  createdAt: number;
  updatedAt: number;
}

interface AssetBase {
  id: string;
  kind: AssetKind;
  name: string;
  description: string;
  tags: string[];
  provenance?: Provenance;
  extensions: Record<string, unknown>;
  createdAt: number;
  updatedAt: number;
}

export interface LorebookAsset extends AssetBase {
  kind: 'lorebook';
  tokenBudget: number;
  entries: LoreEntry[];
}

export interface CharacterAsset extends AssetBase {
  kind: 'character';
  nickname: string;
  personality: string;
  scenario: string;
  firstMessage: string;
  alternateGreetings: string[];
  groupOnlyGreetings: string[];
  exampleMessages: string;
  systemPrompt: string;
  postHistoryInstructions: string;
  creator: string;
  creatorNotes: string;
  characterVersion: string;
  depthPrompt: { prompt: string; depth: number; role: InjectionRole };
  talkativeness: number;
  avatarDataUrl: string;
  linkedBookIds: string[];
}

export interface GenericAsset extends AssetBase {
  kind: Exclude<AssetKind, 'lorebook' | 'character'>;
  body: string;
  data: Record<string, unknown>;
}

export type Asset = LorebookAsset | CharacterAsset | GenericAsset;

export type ProjectRole =
  | 'primaryCharacter' | 'attachedBook' | 'persona' | 'scenario'
  | 'preset' | 'regexPack' | 'styleGuide' | 'source' | 'member';

export interface ProjectMember { assetId: string; role: ProjectRole; weight?: number }
export type BuildTarget = 'sillytavern' | 'chub' | 'risu' | 'charx' | 'native';

export interface Project {
  id: string;
  name: string;
  description: string;
  members: ProjectMember[];
  buildTargets: BuildTarget[];
  spoilerCutoff?: string;
  /** Workspace context given to agents (tone, canon rules, goals). */
  context?: string;
  createdAt: number;
  updatedAt: number;
}

export type SessionKind = 'agent' | 'playtest' | 'editing';
export interface SessionMessage {
  role: 'user' | 'assistant' | 'system-note';
  content: string;
  createdAt: number;
}

export interface SessionRecord {
  id: string;
  kind: SessionKind;
  title: string;
  projectId?: string;
  assetIds: string[];
  status: 'active' | 'paused' | 'done';
  summary: string;
  createdAt: number;
  updatedAt: number;
  /** Agent session fields (M4). Proposals are stored serialized. */
  providerId?: string;
  model?: string;
  recipeId?: string;
  messages?: SessionMessage[];
  proposalsJson?: string;
}

export interface ProviderSettings {
  /** Non-secret only. API keys live in the Android Keystore vault (M4), never here. */
  modelByRole: Partial<Record<'planner' | 'writer' | 'auditor' | 'extractor' | 'playtest', string>>;
  baseUrlOverride?: string;
}

export interface SavedFilter {
  id: string;
  name: string;
  query: string;
  kind: AssetKind | 'all';
  tag?: string;
}

export interface WorkspaceSnapshot {
  id: string;
  label: string;
  createdAt: number;
  workspace: Workspace;
}

export interface Workspace {
  version: typeof SCHEMA_VERSION;
  assets: Asset[];
  projects: Project[];
  sessions: SessionRecord[];
  activeProjectId?: string;
  settings: {
    theme: 'dark' | 'light';
    providers: Record<string, ProviderSettings>;
    savedFilters?: SavedFilter[];
  };
}
