import { diff } from 'diff-match-patch-es';
import { hash as getHash } from 'ohash';

import type { HighlighterGeneric, ThemedToken } from 'shiki/core';
import type { KeyedToken, KeyedTokensInfo, MagicMoveDifferOptions, MatchedRanges } from './types';

type ArgumentsType<F extends Function> = F extends (...args: infer A) => any ? A : never;

export function createMagicMoveMachine(
  codeToKeyedTokens: (code: string, lineNumbers?: boolean) => KeyedTokensInfo,
  options: MagicMoveDifferOptions = {},
) {
  const EMPTY = toKeyedTokens('', []);
  let previous = EMPTY;
  let current = EMPTY;

  function commit(
    code: string,
    override?: MagicMoveDifferOptions,
  ): { current: KeyedTokensInfo; previous: KeyedTokensInfo } {
    previous = current;

    // override options
    const mergedOptions = override ? { ...options, ...override } : options;

    // create keyed tokens
    const newTokens = codeToKeyedTokens(code, mergedOptions.lineNumbers);

    // diff the code and match the keys
    // destructured values are assigned to `previous` and `current`
    ({ from: previous, to: current } = syncTokenKeys(previous, newTokens, mergedOptions));

    return { previous, current };
  }

  return {
    get previous() {
      return previous;
    },
    get current() {
      return current;
    },
    commit,
  };
}

export function codeToKeyedTokens<BundledLangKeys extends string, BundledThemeKeys extends string>(
  highlighter: HighlighterGeneric<BundledLangKeys, BundledThemeKeys>,
  code: string,
  options: ArgumentsType<HighlighterGeneric<BundledLangKeys, BundledThemeKeys>['codeToTokens']>[1],
  lineNumbers = false,
): KeyedTokensInfo {
  // turn code string into tokens
  const result = highlighter.codeToTokens(code, options);

  return {
    // pass code and tokens to `toKeyedTokens`
    ...toKeyedTokens(
      code,
      result.tokens,
      // salt for the hash
      JSON.stringify([options.lang, 'themes' in options ? options.themes : options.theme]),
      lineNumbers,
    ),
    // other properties used for rendering
    bg: result.bg,
    fg: result.fg,
    rootStyle: result.rootStyle,
    themeName: result.themeName,
    lang: options.lang,
  };
}

export function toKeyedTokens(
  code: string,
  tokens: ThemedToken[][],
  salt = '',
  lineNumbers = false,
): KeyedTokensInfo {
  // unique hash
  const hash = getHash(code + salt);

  // keep track of last token position
  let lastOffset = 0;

  const keyed = tokens
    // add newline character for every line and flatten array
    .flatMap((line) => {
      // get last token from line
      const lastEl = line[line.length - 1];

      if (!lastEl) {
        // increment for empty line
        lastOffset += 1;
      } else {
        // calculate position of last token
        lastOffset = lastEl.offset + lastEl.content.length;
      }

      // add newline to end of line with the right offset
      // `\n` is later turned into `<br>`
      const tokens = [...line, { content: '\n', offset: lastOffset }] as KeyedToken[];

      return tokens;
    })
    // add key to every token
    .map((token, idx) => {
      (token as KeyedToken).key ||= `${hash}-${idx}`;
      return token;
    });

  return {
    code,
    hash,
    tokens: keyed,
    lineNumbers,
  };
}

export function syncTokenKeys(
  from: KeyedTokensInfo,
  to: KeyedTokensInfo,
  options: MagicMoveDifferOptions = {},
) {
  // get matched range
  const matches = findTextMatches(from.code, to.code, options);

  matches.forEach((match) => {
    // get `from` tokens based on the matched range
    const tokensFrom = from.tokens.filter(
      (t) => t.offset >= match.from[0] && t.offset + t.content.length <= match.from[1],
    );
    // get `to` tokens based on the matched range
    const tokensTo = to.tokens.filter(
      (t) => t.offset >= match.to[0] && t.offset + t.content.length <= match.to[1],
    );

    let idxFrom = 0;
    let idxTo = 0;

    // token matching algorithm
    while (idxFrom < tokensFrom.length && idxTo < tokensTo.length) {
      // skip if no token
      if (!tokensFrom[idxFrom] || !tokensTo[idxTo]) break;

      if (tokensFrom[idxFrom].content === tokensTo[idxTo].content) {
        // if match assign the FROM token key to the TO token key
        tokensTo[idxTo].key = tokensFrom[idxFrom].key;
        idxFrom++;
        idxTo++;
      } else if (tokensFrom[idxFrom + 1]?.content === tokensTo[idxTo].content) {
        // skip try next
        idxFrom++;
      } else if (tokensFrom[idxFrom].content === tokensTo[idxTo + 1]?.content) {
        // skip try next
        idxTo++;
      } else {
        // no match next
        idxFrom++;
        idxTo++;
      }
    }
  });

  return { from, to };
}

export function findTextMatches(
  a: string,
  b: string,
  options: MagicMoveDifferOptions = {},
): MatchedRanges[] {
  // 0 = no change, 1 = insertion, -1 = deletion
  let delta = diff(a, b);

  // you can pass a custom diffing function
  delta = options.diffCleanup?.(delta) || delta;

  // used to calculate the offset ranges for matches
  let aContent = '';
  let bContent = '';

  // matched ranges
  const matched: MatchedRanges[] = [];

  for (const [operation, text] of delta) {
    if (operation === 0) {
      // add match with offset
      matched.push({
        from: [aContent.length, aContent.length + text.length],
        to: [bContent.length, bContent.length + text.length],
        content: text,
      });
      // add to both columns
      aContent += text;
      bContent += text;
    } else if (operation === -1) {
      // if deletion add to A column
      aContent += text;
    } else if (operation === 1) {
      // if insertion add to B column
      bContent += text;
    }
  }

  if (aContent !== a || bContent !== b) throw new Error('Content mismatch');

  return matched;
}
