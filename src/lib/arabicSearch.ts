/**
 * VYRA Arabic & English Search Normalization, Tokenization, Fuzzy Matching & Ranking Engine.
 * IMPORTANT: Normalization ONLY affects the local search index and query matching.
 * Original stored message text is always preserved verbatim.
 */

const ARABIC_DIACRITICS_REGEX = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06DC\u06DF-\u06E4\u06E7\u06E8\u06EA-\u06ED]/g;
const TATWEEL_REGEX = /\u0640/g;
const ZERO_WIDTH_REGEX = /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;
const ARABIC_CHAR_REGEX = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/;
const TOKEN_SPLIT_REGEX = /[^\p{L}\p{N}_@./:-]+/u;

const EASTERN_ARABIC_DIGITS: Record<string, string> = {
  '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4',
  '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
  '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4',
  '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9',
};

/**
 * Normalize Arabic and English text strictly for indexing and matching.
 * Handles:
 * - Arabic diacritics (tashkeel) and tatweel removal
 * - Alef variants (أ، إ، آ، ٱ -> ا)
 * - Hamza carrier folding (ؤ -> و، ئ -> ي، ء kept removed when trailing/standalone)
 * - Taa Marbuta (ة -> ه)
 * - Alef Maqsura (ى -> ي)
 * - Eastern Arabic & Persian numerals -> Western ASCII digits (0-9)
 * - English lowercasing and punctuation cleanup
 */
export function normalizeText(input: string, mode: 'auto' | 'ar' | 'en' = 'auto'): string {
  if (!input) return '';

  let text = input
    .normalize('NFKC')
    .replace(ZERO_WIDTH_REGEX, '')
    .replace(TATWEEL_REGEX, '');

  if (mode !== 'en') {
    text = text
      .replace(ARABIC_DIACRITICS_REGEX, '')
      .replace(/[\u0622\u0623\u0625\u0671\u0672\u0673\u0675]/g, 'ا') // Alef variations
      .replace(/\u0624/g, 'و') // Waw with hamza
      .replace(/\u0626/g, 'ي') // Yeh with hamza
      .replace(/\u0629/g, 'ه') // Taa Marbuta -> Haa
      .replace(/\u0649/g, 'ي') // Alef Maqsura -> Yeh
      .replace(/\u06CC/g, 'ي') // Farsi Yeh -> Arabic Yeh
      .replace(/\u06A9/g, 'ك') // Farsi Kaf -> Arabic Kaf
      .replace(/\u0621/g, '');  // Standalone hamza folding for common spelling variance
  }

  // Fold Eastern Arabic & Persian numerals to standard digits
  text = text.replace(/[٠-٩۰-۹]/g, (ch) => EASTERN_ARABIC_DIGITS[ch] ?? ch);

  // Lowercase Latin characters and collapse whitespace
  text = text.toLowerCase().replace(/\s+/g, ' ').trim();

  return text;
}

/**
 * Tokenize normalized text preserving mixed Arabic + English tokens, usernames, URLs, and numbers.
 * Also strips leading Arabic definite article `ال` as an auxiliary stem token when helpful.
 */
export function tokenizeText(input: string, mode: 'auto' | 'ar' | 'en' = 'auto'): string[] {
  const normalized = normalizeText(input, mode);
  if (!normalized) return [];

  const rawTokens = normalized
    .split(TOKEN_SPLIT_REGEX)
    .map((t) => t.replace(/^[-_./:]+|[-_./:]+$/g, ''))
    .filter((t) => t.length >= 1);

  const tokens = new Set<string>();
  for (const token of rawTokens) {
    tokens.add(token);
    // Strip leading @ for username/bot lookup
    if (token.startsWith('@') && token.length > 2) {
      tokens.add(token.slice(1));
    }
    // Strip leading / for bot command lookup
    if (token.startsWith('/') && token.length > 2) {
      tokens.add(token.slice(1));
    }
    // Common Arabic definite article stemming (`الرسالة` -> `رساله`)
    if (ARABIC_CHAR_REGEX.test(token) && token.startsWith('ال') && token.length >= 4) {
      tokens.add(token.slice(2));
    }
    // Handle common Arabic prefix `وال` / `بال` / `لل`
    if (ARABIC_CHAR_REGEX.test(token) && /^(وال|بال|فال|كال)/.test(token) && token.length >= 5) {
      tokens.add(token.slice(3));
      tokens.add(token.slice(1));
    } else if (ARABIC_CHAR_REGEX.test(token) && token.startsWith('لل') && token.length >= 4) {
      tokens.add(token.slice(2));
    }
  }

  return Array.from(tokens);
}

/**
 * Parse a search query into exact phrases (wrapped in double quotes) and individual terms.
 */
export interface ParsedQuery {
  raw: string;
  normalized: string;
  phrases: string[];
  terms: string[];
  rawTerms: string[];
}

export function parseSearchQuery(rawQuery: string, mode: 'auto' | 'ar' | 'en' = 'auto'): ParsedQuery {
  const raw = rawQuery.trim();
  const phrases: string[] = [];
  let remaining = raw;

  const phraseRegex = /"([^"]+)"/g;
  let match: RegExpExecArray | null;
  while ((match = phraseRegex.exec(raw)) !== null) {
    const normalizedPhrase = normalizeText(match[1], mode);
    if (normalizedPhrase) {
      phrases.push(normalizedPhrase);
    }
  }
  remaining = remaining.replace(phraseRegex, ' ').trim();

  const normalized = normalizeText(remaining, mode);
  const rawTerms = normalized
    .split(TOKEN_SPLIT_REGEX)
    .map((t) => t.replace(/^[-_./:]+|[-_./:]+$/g, ''))
    .filter((t) => t.length >= 1);

  const terms = Array.from(new Set(rawTerms));

  return {
    raw,
    normalized: normalizeText(raw, mode),
    phrases,
    terms,
    rawTerms,
  };
}

/**
 * Detect whether a text segment is predominantly RTL (Arabic/Hebrew/Persian).
 */
export function detectDirection(text: string): 'rtl' | 'ltr' {
  if (!text) return 'ltr';
  let arabicCount = 0;
  let latinCount = 0;
  for (let i = 0; i < Math.min(text.length, 160); i++) {
    const ch = text[i];
    if (ARABIC_CHAR_REGEX.test(ch)) arabicCount++;
    else if (/[a-zA-Z]/.test(ch)) latinCount++;
  }
  return arabicCount > latinCount ? 'rtl' : 'ltr';
}

/**
 * Fast bounded Damerau-Levenshtein distance for typo tolerance.
 * Returns maxDist + 1 if distance exceeds maxDist.
 */
export function boundedEditDistance(a: string, b: string, maxDist = 2): number {
  const lenA = a.length;
  const lenB = b.length;
  if (Math.abs(lenA - lenB) > maxDist) return maxDist + 1;
  if (a === b) return 0;
  if (lenA === 0) return lenB;
  if (lenB === 0) return lenA;

  const dp: number[][] = Array.from({ length: lenA + 1 }, () =>
    new Array<number>(lenB + 1).fill(0)
  );

  for (let i = 0; i <= lenA; i++) dp[i][0] = i;
  for (let j = 0; j <= lenB; j++) dp[0][j] = j;

  for (let i = 1; i <= lenA; i++) {
    let rowMin = maxDist + 1;
    for (let j = 1; j <= lenB; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(
        dp[i - 1][j] + 1,      // deletion
        dp[i][j - 1] + 1,      // insertion
        dp[i - 1][j - 1] + cost // substitution
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + 1); // transposition
      }
      dp[i][j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return maxDist + 1;
  }

  return dp[lenA][lenB];
}

export function getTypoToleranceBudget(termLength: number): number {
  if (termLength <= 2) return 0;
  if (termLength <= 5) return 1;
  return 2;
}

export interface RankEvaluation {
  score: number;
  matched: boolean;
  matchedTerms: string[];
  reasons: string[];
}

/**
 * Deterministic, explainable ranking engine.
 * Combines:
 * - Exact whole-field match
 * - Exact phrase match
 * - Exact token matches
 * - Prefix / partial matches
 * - Bounded typo tolerance matches
 * - Recency boost (without ever exposing unauthorized data)
 * - Optional field relevance weights (sender, title/conversation)
 */
export function evaluateTextMatch(params: {
  query: ParsedQuery;
  primaryText: string;
  secondaryText?: string;
  timestampMs: number;
  typoTolerance: boolean;
  mode?: 'auto' | 'ar' | 'en';
  filterBoost?: number;
  precomputedTokens?: string[];
  nowMs?: number;
}): RankEvaluation {
  const {
    query,
    primaryText,
    secondaryText = '',
    timestampMs,
    typoTolerance,
    mode = 'auto',
    filterBoost = 0,
    precomputedTokens,
    nowMs = Date.now(),
  } = params;

  if (!query.raw) {
    // Browse mode with filters: rank by recency + explicit filter boost
    const ageDays = Math.max(0, (nowMs - timestampMs) / 86_400_000);
    const recencyScore = Math.max(1, 25 - Math.log2(1 + ageDays) * 4);
    return {
      score: Math.round((recencyScore + filterBoost) * 10) / 10,
      matched: true,
      matchedTerms: [],
      reasons: filterBoost > 0 ? ['Filter match', 'Recency'] : ['Recency'],
    };
  }

  const normPrimary = normalizeText(primaryText, mode);
  const normSecondary = normalizeText(secondaryText, mode);
  const combinedNorm = normSecondary ? `${normPrimary} ${normSecondary}` : normPrimary;
  const tokens = precomputedTokens ?? tokenizeText(combinedNorm, mode);
  const tokenSet = new Set(tokens);

  let score = 0;
  const matchedTerms = new Set<string>();
  const reasons = new Set<string>();

  // 1. Exact full query match against primary text
  if (query.normalized && normPrimary === query.normalized) {
    score += 120;
    matchedTerms.add(query.normalized);
    reasons.add('Exact match');
  } else if (query.normalized && query.normalized.length >= 2 && normPrimary.includes(query.normalized)) {
    score += 55;
    matchedTerms.add(query.normalized);
    reasons.add('Phrase match');
  }

  // 2. Quoted exact phrases (ALL must match when provided)
  for (const phrase of query.phrases) {
    if (normPrimary.includes(phrase)) {
      score += 75;
      matchedTerms.add(phrase);
      reasons.add('Exact phrase');
    } else if (normSecondary.includes(phrase)) {
      score += 40;
      matchedTerms.add(phrase);
      reasons.add('Exact phrase (meta)');
    } else {
      return { score: 0, matched: false, matchedTerms: [], reasons: [] };
    }
  }

  // 3. Individual terms
  let matchedCount = 0;
  for (const term of query.terms) {
    const cleanTerm = term.replace(/^[@/]/, '');
    let termHit = false;

    if (tokenSet.has(term) || tokenSet.has(cleanTerm)) {
      score += 36;
      termHit = true;
      matchedTerms.add(term);
      reasons.add('Token match');
    } else if (
      normPrimary.includes(cleanTerm) ||
      tokens.some((tok) => tok.startsWith(cleanTerm) && cleanTerm.length >= 2)
    ) {
      score += 22;
      termHit = true;
      matchedTerms.add(term);
      reasons.add('Partial match');
    } else if (normSecondary.includes(cleanTerm)) {
      score += 14;
      termHit = true;
      matchedTerms.add(term);
      reasons.add('Context match');
    } else if (typoTolerance && cleanTerm.length >= 3) {
      const budget = getTypoToleranceBudget(cleanTerm.length);
      let bestDist = budget + 1;
      let bestTok = '';
      for (const tok of tokens) {
        if (tok.length < 2) continue;
        const d = boundedEditDistance(cleanTerm, tok, budget);
        if (d < bestDist) {
          bestDist = d;
          bestTok = tok;
          if (d === 1) break;
        }
      }
      if (bestDist <= budget && bestTok) {
        score += bestDist === 1 ? 16 : 9;
        termHit = true;
        matchedTerms.add(bestTok);
        reasons.add('Typo match');
      }
    }

    if (termHit) matchedCount++;
  }

  // Require all phrases, and for multi-word queries require a majority of terms to match so unrelated 1-token hits stay out
  if (query.terms.length > 0) {
    if (matchedCount === 0) {
      return { score: 0, matched: false, matchedTerms: [], reasons: [] };
    }
    const minRequired = query.terms.length >= 2 ? Math.ceil(query.terms.length * 0.6) : 1;
    if (matchedCount < minRequired) {
      return { score: 0, matched: false, matchedTerms: [], reasons: [] };
    }
    if (query.terms.length > 1 && matchedCount < query.terms.length) {
      score *= matchedCount / query.terms.length;
    }
  }

  // 4. Recency boost (capped so relevance always leads)
  const ageDays = Math.max(0, (nowMs - timestampMs) / 86_400_000);
  const recencyBoost = Math.max(0, 12 - Math.log2(1 + ageDays) * 2.2);
  if (recencyBoost >= 6) reasons.add('Recent');

  score += recencyBoost + filterBoost;

  return {
    score: Math.round(score * 10) / 10,
    matched: score > 0,
    matchedTerms: Array.from(matchedTerms),
    reasons: Array.from(reasons),
  };
}

export interface HighlightSegment {
  text: string;
  highlighted: boolean;
}

/**
 * Splits original (un-normalized!) display text into safe segments so React renders
 * <mark> elements around Arabic/English normalized matches without ever mutating
 * stored text or using dangerouslySetInnerHTML.
 */
export function buildHighlightSegments(
  originalText: string,
  queryRaw: string,
  mode: 'auto' | 'ar' | 'en' = 'auto'
): HighlightSegment[] {
  if (!originalText) return [];
  const parsed = parseSearchQuery(queryRaw, mode);
  const needles = [...parsed.phrases, ...parsed.terms]
    .map((n) => n.replace(/^[@/]/, '').trim())
    .filter((n) => n.length >= 2);

  if (needles.length === 0) {
    return [{ text: originalText, highlighted: false }];
  }

  // Build char-index mapping from normalized string back to original UTF-16 offsets
  let normChars = '';
  const mapStart: number[] = [];
  const mapEnd: number[] = [];

  for (let i = 0; i < originalText.length; i++) {
    const ch = originalText[i];
    const normCh = normalizeText(ch, mode);
    if (!normCh) {
      // Diacritic / tatweel attaches to previous char end offset
      if (mapEnd.length > 0) mapEnd[mapEnd.length - 1] = i + 1;
      continue;
    }
    for (let k = 0; k < normCh.length; k++) {
      normChars += normCh[k];
      mapStart.push(i);
      mapEnd.push(i + 1);
    }
  }

  const ranges: Array<[number, number]> = [];
  for (const needle of needles) {
    let pos = 0;
    while (pos < normChars.length) {
      const idx = normChars.indexOf(needle, pos);
      if (idx === -1) break;
      const startOrig = mapStart[idx];
      const endOrig = mapEnd[idx + needle.length - 1];
      if (startOrig !== undefined && endOrig !== undefined && endOrig > startOrig) {
        ranges.push([startOrig, endOrig]);
      }
      pos = idx + needle.length;
    }
  }

  if (ranges.length === 0) {
    return [{ text: originalText, highlighted: false }];
  }

  // Merge overlapping ranges
  ranges.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const merged: Array<[number, number]> = [];
  for (const r of ranges) {
    if (merged.length === 0 || r[0] > merged[merged.length - 1][1]) {
      merged.push([r[0], r[1]]);
    } else {
      merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], r[1]);
    }
  }

  const segments: HighlightSegment[] = [];
  let cursor = 0;
  for (const [start, end] of merged) {
    if (start > cursor) {
      segments.push({ text: originalText.slice(cursor, start), highlighted: false });
    }
    segments.push({ text: originalText.slice(start, end), highlighted: true });
    cursor = end;
  }
  if (cursor < originalText.length) {
    segments.push({ text: originalText.slice(cursor), highlighted: false });
  }
  return segments;
}

/**
 * Truncate preview text centered around the first match occurrence.
 */
export function buildSnippet(originalText: string, queryRaw: string, maxLen = 180): string {
  if (!originalText) return '';
  if (originalText.length <= maxLen) return originalText;
  const parsed = parseSearchQuery(queryRaw);
  const firstNeedle = parsed.phrases[0] ?? parsed.terms[0] ?? '';
  if (!firstNeedle) return `${originalText.slice(0, maxLen).trim()}…`;

  const norm = normalizeText(originalText);
  const idx = norm.indexOf(firstNeedle.replace(/^[@/]/, ''));
  if (idx === -1 || idx < maxLen * 0.4) {
    return `${originalText.slice(0, maxLen).trim()}…`;
  }
  const approxRatio = idx / Math.max(1, norm.length);
  const approxOrig = Math.floor(approxRatio * originalText.length);
  const start = Math.max(0, approxOrig - Math.floor(maxLen * 0.35));
  const end = Math.min(originalText.length, start + maxLen);
  return `${start > 0 ? '…' : ''}${originalText.slice(start, end).trim()}${end < originalText.length ? '…' : ''}`;
}
