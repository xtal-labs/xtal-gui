import assert from "node:assert/strict";
import { test } from "node:test";
import bs58 from "bs58";
import { blake3 } from "@noble/hashes/blake3.js";
import { encodeBase58Address, parseAddressInput } from "../src/lib/address";

const hash = new Uint8Array(20).fill(0x34);
const hex = "34".repeat(20);

function p2shAddress(): string {
  const payload = new Uint8Array([0x06, ...hash]);
  const checksum = blake3(blake3(payload)).slice(0, 4);
  return bs58.encode(new Uint8Array([...payload, ...checksum]));
}

test("parsing keeps the Base58 address kind", () => {
  assert.deepEqual(parseAddressInput(p2shAddress()), { pkh: hex, format: "base58", kind: "p2sh" });
  assert.deepEqual(parseAddressInput(encodeBase58Address(hash)), {
    pkh: hex,
    format: "base58",
    kind: "p2pkh",
  });
});

test("hex inputs name key hashes", () => {
  assert.equal(parseAddressInput(hex)?.kind, "p2pkh");
  assert.equal(parseAddressInput(`0x${hex}`)?.kind, "p2pkh");
});
