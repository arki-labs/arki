/**
 * Splitting prose into lines, words, sentences, and paragraphs. Regular expressions only, so
 * results are identical in every runtime and never depend on the machine locale.
 */

import { sentenceEnds } from './internal/sentences.js';
import { wordBounds } from './internal/words.js';

const LINE_BREAK = /\r\n|[\n\r\u{85}\u{2028}\u{2029}]/u;
/** A run of terminal punctuation; what follows is inspected by hand, so long runs stay linear. */
const HAS_WORD_CHARACTER = /[\p{L}\p{N}]/u;

/** Splits on CRLF, LF, CR, NEL, LS, and PS. `lines('')` is `['']`; trailing empty lines are kept. */
export function lines(text: string): string[] {
  return text.split(LINE_BREAK);
}

/**
 * Prose words: runs of letters, numbers, and marks. `don't`, `re-enter`, and
 * `3.14` are each one word. Scripts without word spacing yield one word per run.
 */
export function words(text: string): string[] {
  const found: string[] = [];
  for (const [start, end] of wordBounds(text)) found.push(text.slice(start, end));
  return found;
}

/** Number of prose words, using exactly `words()`. */
export function wordCount(text: string): number {
  let count = 0;
  const scan = wordBounds(text);
  while (scan.next().done !== true) count += 1;
  return count;
}

/**
 * Sentences: text up to and including `.`, `!`, `?`, or `…` followed by whitespace or the end.
 * A trailing fragment without terminal punctuation is a sentence if it contains a letter or digit.
 * Abbreviations such as `Mr.` are not special-cased; `3.14` stays together.
 */
export function sentences(text: string): string[] {
  const result: string[] = [];
  let start = 0;
  for (const { next } of sentenceEnds(text)) {
    pushSentence(result, text.slice(start, next));
    start = next;
  }
  pushSentence(result, text.slice(start));
  return result;
}

function pushSentence(target: string[], candidate: string): void {
  const sentence = candidate.trim();
  if (HAS_WORD_CHARACTER.test(sentence)) target.push(sentence);
}

/** Number of sentences, using exactly `sentences()`. */
export function sentenceCount(text: string): number {
  return sentences(text).length;
}

/**
 * Paragraphs: non-blank lines, trimmed. Blank-line-separated and single-newline-separated text give
 * the same result unless a paragraph is hard-wrapped, which is rare in web inputs.
 */
export function paragraphs(text: string): string[] {
  return lines(text)
    .map(line => line.trim())
    .filter(line => line !== '');
}

/** Number of paragraphs, using exactly `paragraphs()`. */
export function paragraphCount(text: string): number {
  return paragraphs(text).length;
}
