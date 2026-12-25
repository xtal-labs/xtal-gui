/** Word counts a recovery phrase can have. */
export const PHRASE_LENGTHS = [12, 24] as const;
export type PhraseLength = (typeof PHRASE_LENGTHS)[number];

export function splitPhrase(text: string): string[] {
  return text.toLowerCase().split(/[\s,]+/).filter(Boolean);
}

export function isPhraseLength(count: number): count is PhraseLength {
  return PHRASE_LENGTHS.some((length) => length === count);
}
