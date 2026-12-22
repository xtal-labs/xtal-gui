import assert from "node:assert/strict";
import { leavesUntilMature } from "../src/lib/maturity";

const params = { coinbaseMaturityLeaves: 100, unstakeLockLeaves: 6 };
const tx = (txType: string, confirmations: number) => ({ txType, confirmations });

// The containing leaf is the first confirmation, so it has not aged yet.
assert.equal(leavesUntilMature(tx("coinbase", 1), params), 100);
assert.equal(leavesUntilMature(tx("coinbase", 100), params), 1);
assert.equal(leavesUntilMature(tx("coinbase", 101), params), null);
assert.equal(leavesUntilMature(tx("vm_withdrawal", 59), params), 42);

// Unstake returns wait out their own, shorter lock.
assert.equal(leavesUntilMature(tx("unstake", 1), params), 6);
assert.equal(leavesUntilMature(tx("unstake", 6), params), 1);
assert.equal(leavesUntilMature(tx("unstake", 7), params), null);

// Pending rows, other types and unloaded parameters show no countdown.
assert.equal(leavesUntilMature(tx("coinbase", 0), params), null);
assert.equal(leavesUntilMature(tx("unstake", 0), params), null);
assert.equal(leavesUntilMature(tx("standard", 1), params), null);
assert.equal(leavesUntilMature(tx("stake", 1), params), null);
assert.equal(leavesUntilMature(tx("coinbase", 1), null), null);

console.log("maturity tests passed");
