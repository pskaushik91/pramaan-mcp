/**
 * Setup suggestions (SPEC §7.3). The server's help in building a Setup: it pairs the headers, scores key candidates
 * with the engine's own key forms and row filters, proposes a Setup, flags volatile columns and says how sure it is.
 * The suggestion is advice; the Setup that runs is always the one the agent sends. Counts use the engine's reading of
 * keys (`keyText`, `padLength`, `padKeyText`, `compositeKey`) over the rows the engine keeps (`dataRows`,
 * `applyFilters`); a test requires them to equal the engine's own preparation (`prepare`) for every proposed key.
 *
 * The decisions this module makes where SPEC §7.3 leaves room are listed in docs/phase-1-report.md §5: key
 * coverage, the three tiers of key candidates and their ranking, the reason codes, and the rules for possible pairs,
 * volatile columns and the aggregate alternative.
 */
import {
  applyFilters,
  compositeKey,
  dataRows,
  headerTexts,
  interpret,
  keyText,
  padKeyText,
  padLength,
  valuesMatch,
  type RowFilter,
  type Sheet,
  type Value,
} from '../vendor/pramaan/src/engine/index';
import { hasTimeOfDay } from './profile';
import { isExcluded, pairHeaders, type HeaderPair } from './setup-input';

export interface SuggestSide {
  sheet: Sheet;
  filters: readonly RowFilter[];
}

export interface SuggestOptions {
  excludeColumns?: readonly string[];
  /** The search for a composite key stops after this many milliseconds (SPEC §7.3: default 5 seconds). */
  timeLimitMs?: number;
  /** The clock, in milliseconds; a test replaces it. */
  clock?: () => number;
}

export interface Stats {
  rows: { comparison: number; reference: number };
  duplicateKeys: { comparison: number; reference: number };
  /** Rows whose key has a blank part (Pramaan §6.8: blank and partly blank keys). */
  blankKeys: { comparison: number; reference: number };
  /** Rows that belong to a key repeated on their side. */
  duplicateRows: { comparison: number; reference: number };
  foundOnBoth: number;
  onlyInComparison: number;
  onlyInReference: number;
  /** Keys found on both sides over the keys of both sides together (0 when there are none). */
  coverage: number;
}

export type Tier = 0 | 1 | 2;

export interface Candidate {
  /** Indexes into the paired, non-excluded columns, in Comparison column order. */
  pairs: number[];
  stats: Stats;
  tier: Tier;
  idLike: boolean;
}

export type ReasonCode =
  | 'key_unique_both'
  | 'key_duplicates'
  | 'key_blank'
  | 'coverage_high'
  | 'coverage_medium'
  | 'coverage_low'
  | 'possible_pairs'
  | 'search_stopped_early'
  | 'no_paired_headers'
  | 'no_key_columns';

export interface Reason {
  code: ReasonCode;
  side?: 'Comparison' | 'Reference';
}

export interface PossiblePair {
  comparison: number;
  reference: number;
  why: 'same_words' | 'contains' | 'shared_words' | 'similar_spelling';
}

export interface Volatile {
  /** The Comparison header. */
  column: number;
  differingKeys: number;
  ofKeys: number;
  looksLike: 'time_stamp' | 'generated_id';
}

export interface AggregateAlternative {
  sides: ('Comparison' | 'Reference')[];
  /** Indexes into the paired columns of the Compare Pairs the alternative keeps (each with `Sum`). */
  comparePairs: number[];
  /** Comparison column indexes of the paired columns left out because they are not numbers. */
  leftOut: number[];
}

export interface Suggestion {
  comparisonHeaders: string[];
  referenceHeaders: string[];
  /** Paired columns that are not excluded, in Comparison column order. */
  pairs: HeaderPair[];
  unpaired: { comparison: number[]; reference: number[] };
  possiblePairs: PossiblePair[];
  best: Candidate | null;
  alternatives: Candidate[];
  /** The Compare Pairs of the proposed Setup, as indexes into `pairs`. */
  comparePairs: number[];
  volatile: Volatile[];
  aggregate: AggregateAlternative | null;
  confidence: 'high' | 'medium' | 'low';
  reasons: Reason[];
  candidatesScored: number;
  stoppedEarly: boolean;
}

// ---- header similarity (SPEC §7.3 step 1) ----

/** Words of a header: split at separators and at lower-to-upper case changes (`customerId` gives `customer`, `id`), in lower case. */
export function words(header: string): string[] {
  return header
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word !== '')
    .map((word) => word.toLowerCase());
}

function editDistance(a: string, b: string): number {
  const previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diagonal = previous[0]!;
    previous[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const above = previous[j]!;
      previous[j] = Math.min(previous[j]! + 1, previous[j - 1]! + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
      diagonal = above;
    }
  }
  return previous[b.length]!;
}

const WHY_RANK = { same_words: 0, contains: 1, shared_words: 2, similar_spelling: 3 } as const;

/** Why two headers look alike, or null: the strongest of the four rules of SPEC §7.3 step 1. */
export function similarity(a: string, b: string): { why: PossiblePair['why']; distance: number } | null {
  const wa = words(a);
  const wb = words(b);
  if (wa.length === 0 || wb.length === 0) return null;
  const ja = wa.join('');
  const jb = wb.join('');
  const distance = editDistance(ja, jb);
  if (ja === jb) return { why: 'same_words', distance };
  if (Math.min(ja.length, jb.length) >= 3 && (ja.includes(jb) || jb.includes(ja))) return { why: 'contains', distance };
  const shared = new Set(wa.filter((word) => wb.includes(word))).size;
  if (shared > 0 && shared * 2 > Math.max(new Set(wa).size, new Set(wb).size)) return { why: 'shared_words', distance };
  if (Math.min(ja.length, jb.length) >= 4 && distance <= Math.floor(Math.max(ja.length, jb.length) / 4)) return { why: 'similar_spelling', distance };
  return null;
}

/** Possible pairs among the unpaired headers: one-to-one, strongest first, each listed in Comparison column order. */
export function possiblePairs(comparisonHeaders: readonly string[], referenceHeaders: readonly string[], unpaired: { comparison: number[]; reference: number[] }): PossiblePair[] {
  const candidates: (PossiblePair & { distance: number })[] = [];
  for (const c of unpaired.comparison) {
    for (const r of unpaired.reference) {
      const found = similarity(comparisonHeaders[c]!, referenceHeaders[r]!);
      if (found) candidates.push({ comparison: c, reference: r, why: found.why, distance: found.distance });
    }
  }
  candidates.sort((x, y) => WHY_RANK[x.why] - WHY_RANK[y.why] || x.distance - y.distance || x.comparison - y.comparison || x.reference - y.reference);
  const usedC = new Set<number>();
  const usedR = new Set<number>();
  const chosen: PossiblePair[] = [];
  for (const candidate of candidates) {
    if (usedC.has(candidate.comparison) || usedR.has(candidate.reference)) continue;
    usedC.add(candidate.comparison);
    usedR.add(candidate.reference);
    chosen.push({ comparison: candidate.comparison, reference: candidate.reference, why: candidate.why });
  }
  return chosen.sort((x, y) => x.comparison - y.comparison);
}

// ---- key scoring ----

const ID_WORD = /(?:^|[^\p{L}\p{N}])(?:id|ref|code|key|no|number|num)(?:[^\p{L}\p{N}]|$)|#|_id$/iu;
const ID_CAMEL = /[a-z0-9](?:Id|Ref|Code|Key|No)$/u;

/** Names that suggest an identifier (SPEC §7.3 step 2): ID, Ref, Code, Key, No, Number, `#`, `_id`. */
export function looksLikeIdentifier(header: string): boolean {
  const name = header.trim();
  return ID_WORD.test(name) || ID_CAMEL.test(name);
}

interface SideRows {
  rows: Value[][];
  date1904: boolean;
  /** Key texts per column, made when first needed. */
  texts: Map<number, string[]>;
}

function sideRows(side: SuggestSide, headers: readonly string[]): SideRows {
  const { rows } = dataRows(side.sheet);
  const kept = applyFilters(rows, headers, side.filters, side.sheet.date1904).kept;
  return { rows: kept.map((row) => row.cells), date1904: side.sheet.date1904, texts: new Map() };
}

function textsOf(side: SideRows, column: number): string[] {
  let texts = side.texts.get(column);
  if (!texts) {
    texts = side.rows.map((cells) => keyText(cells[column] ?? ({ type: 'blank' } as Value)));
    side.texts.set(column, texts);
  }
  return texts;
}

interface Counted {
  counts: Map<string, number>;
  blank: number;
}

function keysOf(side: SideRows, columns: readonly number[], lengths: readonly number[]): Counted {
  const counts = new Map<string, number>();
  let blank = 0;
  const parts = columns.map((column) => textsOf(side, column));
  for (let r = 0; r < side.rows.length; r++) {
    let hasBlank = false;
    const padded = parts.map((texts, i) => {
      const text = texts[r]!;
      if (text === '') hasBlank = true;
      return padKeyText(text, lengths[i]!);
    });
    if (hasBlank) blank++;
    const key = compositeKey(padded);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return { counts, blank };
}

/** The numbers a key makes on each side (SPEC §7.3 step 2), from the engine's key forms. */
export function scoreKey(comparison: SideRows, reference: SideRows, comparisonColumns: readonly number[], referenceColumns: readonly number[]): Stats {
  const lengths = comparisonColumns.map((c, i) => padLength(textsOf(comparison, c), textsOf(reference, referenceColumns[i]!)));
  const c = keysOf(comparison, comparisonColumns, lengths);
  const r = keysOf(reference, referenceColumns, lengths);
  let both = 0;
  for (const key of c.counts.keys()) if (r.counts.has(key)) both++;
  const repeated = (counted: Counted) => {
    let keys = 0;
    let rows = 0;
    for (const count of counted.counts.values()) {
      if (count > 1) {
        keys++;
        rows += count;
      }
    }
    return { keys, rows };
  };
  const dc = repeated(c);
  const dr = repeated(r);
  const union = c.counts.size + r.counts.size - both;
  return {
    rows: { comparison: comparison.rows.length, reference: reference.rows.length },
    duplicateKeys: { comparison: dc.keys, reference: dr.keys },
    blankKeys: { comparison: c.blank, reference: r.blank },
    duplicateRows: { comparison: dc.rows, reference: dr.rows },
    foundOnBoth: both,
    onlyInComparison: c.counts.size - both,
    onlyInReference: r.counts.size - both,
    coverage: union === 0 ? 0 : both / union,
  };
}

export function isUnique(stats: Stats): boolean {
  return stats.duplicateKeys.comparison === 0 && stats.duplicateKeys.reference === 0;
}

/** The tier of a candidate (decisions in docs/phase-1-report.md §5): 0 a usable unique key, 1 a unique single column found on few keys, 2 anything else. */
export function tierOf(stats: Stats, columns: number): Tier {
  const clean = isUnique(stats) && stats.blankKeys.comparison === 0 && stats.blankKeys.reference === 0;
  if (clean && stats.coverage >= 0.5) return 0;
  if (clean && columns === 1) return 1;
  return 2;
}

const bucket = (coverage: number): number => Math.round(coverage * 20);

/** Orders candidates: best first. */
export function compareCandidates(a: Candidate, b: Candidate): number {
  if (a.tier !== b.tier) return a.tier - b.tier;
  const orderOf = (x: Candidate) => x.pairs;
  const byOrder = () => {
    const [pa, pb] = [orderOf(a), orderOf(b)];
    for (let i = 0; i < Math.min(pa.length, pb.length); i++) if (pa[i] !== pb[i]) return pa[i]! - pb[i]!;
    return pa.length - pb.length;
  };
  if (a.tier === 0) return bucket(b.stats.coverage) - bucket(a.stats.coverage) || Number(b.idLike) - Number(a.idLike) || a.pairs.length - b.pairs.length || byOrder();
  if (a.tier === 1) return b.stats.coverage - a.stats.coverage || Number(b.idLike) - Number(a.idLike) || byOrder();
  const trouble = (x: Candidate) => x.stats.duplicateRows.comparison + x.stats.duplicateRows.reference + x.stats.blankKeys.comparison + x.stats.blankKeys.reference;
  return trouble(a) - trouble(b) || bucket(b.stats.coverage) - bucket(a.stats.coverage) || Number(b.idLike) - Number(a.idLike) || a.pairs.length - b.pairs.length || byOrder();
}

// ---- volatile columns (SPEC §7.3 step 4) ----

const UUID_VALUE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TIME_NAME = /(?:^|[^\p{L}\p{N}])(?:created|updated|modified|inserted|generated|timestamp|time ?stamp|date ?time|ts)(?:[^\p{L}\p{N}]|$)|_at$|[a-z]At$|(?:^|[^\p{L}\p{N}])(?:time|last[ _-]?run)$/iu;
const ID_NAME_GENERATED = /(?:^|[^\p{L}\p{N}])(?:uuid|guid|request[ _-]?id|trace[ _-]?id|session[ _-]?id|run[ _-]?(?:id|no|number)|batch[ _-]?id|job[ _-]?id|correlation[ _-]?id|nonce|token)(?:[^\p{L}\p{N}]|$)|(?:uuid|guid)$/iu;
/** Columns that differ on at least this share of the keys found on both sides are "almost every key". */
const VOLATILE_SHARE = 0.9;
/** Fewer matched keys than this say too little. */
const VOLATILE_MIN_KEYS = 3;

function nonBlankValues(side: SideRows, column: number): Value[] {
  return side.rows.map((cells) => cells[column] ?? ({ type: 'blank' } as Value)).filter((value) => interpret(value).kind !== 'blank');
}

function looksVolatile(header: string, values: readonly Value[]): 'time_stamp' | 'generated_id' | null {
  if (TIME_NAME.test(header.trim())) return 'time_stamp';
  const total = values.length;
  const texts = values.filter((value) => value.type === 'text') as Extract<Value, { type: 'text' }>[];
  if (total > 0 && values.filter(hasTimeOfDay).length * 2 >= total) return 'time_stamp';
  if (ID_NAME_GENERATED.test(header.trim())) return 'generated_id';
  if (total > 0 && texts.filter((value) => UUID_VALUE.test(value.text.trim())).length * 2 >= total) return 'generated_id';
  return null;
}

// ---- the suggestion ----

const SEARCH_POOL = 8;
const MAX_KEY_COLUMNS = 3;
const MAX_ALTERNATIVES = 3;

function combinations(pool: readonly number[], size: number): number[][] {
  const out: number[][] = [];
  const pick = (start: number, chosen: number[]) => {
    if (chosen.length === size) {
      out.push(chosen.slice());
      return;
    }
    for (let i = start; i < pool.length; i++) pick(i + 1, [...chosen, pool[i]!]);
  };
  pick(0, []);
  return out;
}

export function suggest(comparison: SuggestSide, reference: SuggestSide, options: SuggestOptions = {}): Suggestion {
  const clock = options.clock ?? (() => Date.now());
  const limit = options.timeLimitMs ?? 5000;
  const started = clock();
  const excludes = options.excludeColumns ?? [];

  const comparisonHeaders = headerTexts(comparison.sheet);
  const referenceHeaders = headerTexts(reference.sheet);
  const { paired, unpaired } = pairHeaders(comparisonHeaders, referenceHeaders);
  const pairs = paired.filter((pair) => !isExcluded(excludes, comparisonHeaders[pair.comparison]!, referenceHeaders[pair.reference]!));
  const possible = possiblePairs(comparisonHeaders, referenceHeaders, unpaired);

  const base: Suggestion = {
    comparisonHeaders,
    referenceHeaders,
    pairs,
    unpaired,
    possiblePairs: possible,
    best: null,
    alternatives: [],
    comparePairs: [],
    volatile: [],
    aggregate: null,
    confidence: 'low',
    reasons: [],
    candidatesScored: 0,
    stoppedEarly: false,
  };
  if (paired.length === 0) return { ...base, reasons: [{ code: 'no_paired_headers' }] };
  if (pairs.length === 0) return { ...base, reasons: [{ code: 'no_key_columns' }] };

  const cSide = sideRows(comparison, comparisonHeaders);
  const rSide = sideRows(reference, referenceHeaders);

  const candidates: Candidate[] = [];
  let scored = 0;
  const score = (indexes: number[]): Candidate => {
    scored++;
    const stats = scoreKey(cSide, rSide, indexes.map((i) => pairs[i]!.comparison), indexes.map((i) => pairs[i]!.reference));
    return { pairs: indexes, stats, tier: tierOf(stats, indexes.length), idLike: indexes.some((i) => looksLikeIdentifier(comparisonHeaders[pairs[i]!.comparison]!)) };
  };

  // Size 1: every paired column.
  const singles = pairs.map((_, i) => score([i]));
  candidates.push(...singles);

  // Sizes 2 and 3, of the best single columns, until a unique key is found or time runs out.
  let stoppedEarly = false;
  // A column that repeats on one side only is a key with duplicate rows to report (and the other side proves it can be
  // unique), so a longer key is looked for only when every single column repeats on both sides.
  const foundUnique = () => candidates.some((candidate) => candidate.tier <= 1) || singles.some((s) => s.stats.duplicateKeys.comparison === 0 || s.stats.duplicateKeys.reference === 0);
  const pool = [...singles].sort(compareCandidates).slice(0, SEARCH_POOL).map((candidate) => candidate.pairs[0]!).sort((a, b) => a - b);
  for (let size = 2; size <= MAX_KEY_COLUMNS && !foundUnique() && !stoppedEarly; size++) {
    for (const combo of combinations(pool, size)) {
      if (clock() - started >= limit) {
        stoppedEarly = true;
        break;
      }
      const candidate = score(combo);
      // A combination found on few keys explains nothing: it is unique only because its columns rarely repeat across the files.
      if (candidate.stats.coverage >= 0.5) candidates.push(candidate);
    }
  }

  candidates.sort(compareCandidates);
  const best = candidates[0]!;
  const alternatives = best.tier === 0 ? candidates.slice(1).filter((candidate) => candidate.tier === 0).slice(0, MAX_ALTERNATIVES) : [];
  const keyPairIndexes = new Set(best.pairs);
  const comparePairs = pairs.map((_, i) => i).filter((i) => !keyPairIndexes.has(i));

  // Volatile columns: differ on almost every key found on both sides, and look like time stamps or generated IDs.
  const volatile: Volatile[] = [];
  const keyC = best.pairs.map((i) => pairs[i]!.comparison);
  const keyR = best.pairs.map((i) => pairs[i]!.reference);
  const lengths = keyC.map((c, i) => padLength(textsOf(cSide, c), textsOf(rSide, keyR[i]!)));
  const index = (side: SideRows, columns: number[]): Map<string, number | null> => {
    const parts = columns.map((column) => textsOf(side, column));
    const map = new Map<string, number | null>();
    for (let r = 0; r < side.rows.length; r++) {
      const key = compositeKey(parts.map((texts, i) => padKeyText(texts[r]!, lengths[i]!)));
      map.set(key, map.has(key) ? null : r);
    }
    return map;
  };
  const cIndex = index(cSide, keyC);
  const rIndex = index(rSide, keyR);
  const matched: [number, number][] = [];
  for (const [key, c] of cIndex) {
    const r = rIndex.get(key);
    if (c !== null && c !== undefined && r !== null && r !== undefined) matched.push([c, r]);
  }
  if (matched.length >= VOLATILE_MIN_KEYS) {
    for (const i of comparePairs) {
      const pair = pairs[i]!;
      let differing = 0;
      for (const [c, r] of matched) {
        const same = valuesMatch(
          { value: rSide.rows[r]![pair.reference] ?? ({ type: 'blank' } as Value), date1904: rSide.date1904 },
          { value: cSide.rows[c]![pair.comparison] ?? ({ type: 'blank' } as Value), date1904: cSide.date1904 },
          { threshold: 0, ignoreSign: false },
        );
        if (!same) differing++;
      }
      if (differing / matched.length < VOLATILE_SHARE) continue;
      const looks = looksVolatile(comparisonHeaders[pair.comparison]!, nonBlankValues(cSide, pair.comparison));
      if (looks) volatile.push({ column: pair.comparison, differingKeys: differing, ofKeys: matched.length, looksLike: looks });
    }
  }

  // The aggregate alternative (SPEC §7.3 step 3): a side with no unique key whose compare columns are mostly numbers.
  let aggregate: AggregateAlternative | null = null;
  const sidesWithDuplicates = (['Comparison', 'Reference'] as const).filter((side) => best.stats.duplicateKeys[side === 'Comparison' ? 'comparison' : 'reference'] > 0);
  if (best.tier === 2 && sidesWithDuplicates.length > 0 && comparePairs.length > 0) {
    const numericOn = (side: SideRows, column: number): boolean => {
      const values = nonBlankValues(side, column);
      return values.length > 0 && values.filter((value) => interpret(value).kind === 'number').length * 2 >= values.length;
    };
    const numeric = comparePairs.filter((i) =>
      sidesWithDuplicates.every((side) => (side === 'Comparison' ? numericOn(cSide, pairs[i]!.comparison) : numericOn(rSide, pairs[i]!.reference))),
    );
    if (numeric.length * 2 > comparePairs.length) {
      aggregate = { sides: sidesWithDuplicates, comparePairs: numeric, leftOut: comparePairs.filter((i) => !numeric.includes(i)).map((i) => pairs[i]!.comparison) };
    }
  }

  // Confidence and its reasons (SPEC §7.3 step 5).
  const reasons: Reason[] = [];
  const s = best.stats;
  const clean = isUnique(s) && s.blankKeys.comparison === 0 && s.blankKeys.reference === 0;
  if (clean) reasons.push({ code: 'key_unique_both' });
  if (s.duplicateKeys.comparison > 0) reasons.push({ code: 'key_duplicates', side: 'Comparison' });
  if (s.duplicateKeys.reference > 0) reasons.push({ code: 'key_duplicates', side: 'Reference' });
  if (s.blankKeys.comparison > 0) reasons.push({ code: 'key_blank', side: 'Comparison' });
  if (s.blankKeys.reference > 0) reasons.push({ code: 'key_blank', side: 'Reference' });
  reasons.push({ code: s.coverage >= 0.9 ? 'coverage_high' : s.coverage >= 0.5 ? 'coverage_medium' : 'coverage_low' });
  if (possible.length > 0) reasons.push({ code: 'possible_pairs' });
  if (stoppedEarly) reasons.push({ code: 'search_stopped_early' });
  let confidence: Suggestion['confidence'] = 'low';
  if (best.tier === 0) confidence = s.coverage >= 0.9 && possible.length === 0 ? 'high' : 'medium';

  return { ...base, best, alternatives, comparePairs, volatile, aggregate, confidence, reasons, candidatesScored: scored, stoppedEarly };
}
