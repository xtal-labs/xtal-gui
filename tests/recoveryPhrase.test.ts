import assert from "node:assert/strict";
import { test } from "node:test";
import { isPhraseLength, splitPhrase } from "../src/lib/recoveryPhrase";

const phrase = (count: number) => Array(count).fill("Abandon").join(" ");

test("a pasted phrase keeps every word", () => {
  assert.equal(splitPhrase(phrase(24)).length, 24);
  assert.deepEqual(splitPhrase("  Zoo,\nabout\tWord "), ["zoo", "about", "word"]);
});

test("only 12 and 24 words make a phrase", () => {
  const accepted = [11, 12, 13, 23, 24, 25].filter((count) => isPhraseLength(splitPhrase(phrase(count)).length));
  assert.deepEqual(accepted, [12, 24]);
});
