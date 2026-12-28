import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import {
  AccountList,
  ROW_BATCH,
  listedEntries,
  mountedEntries,
  type AccountListEntry,
} from "../src/components/Wallet/AccountList";

const entry = (
  address: string,
  balance: string | null,
  order: number,
  locked = "0"
): AccountListEntry => ({ address, balance, locked, order });
const names = (list: AccountListEntry[]) => list.map((item) => item.address);

// Balance order in both directions, ties kept in catalog order.
const few = [
  entry("a", "5", 0),
  entry("b", "9", 1),
  entry("c", "5", 2),
  entry("d", "0", 3),
  entry("e", "0", 4, "7"),
];
assert.deepEqual(names(listedEntries(few, "desc", false, null).listed), ["b", "a", "c", "d", "e"]);
assert.deepEqual(names(listedEntries(few, "asc", false, null).listed), ["d", "e", "a", "c", "b"]);

// Amounts above 2^53 compare exactly, and never as strings.
const large = [
  entry("x", "9007199254740993", 0),
  entry("y", "10000000000000000", 1),
  entry("z", "9007199254740992", 2),
];
assert.deepEqual(names(listedEntries(large, "desc", false, null).listed), ["y", "x", "z"]);

// Hiding empty entries keeps locked funds and the selected address.
const hidden = listedEntries(few, "desc", true, null);
assert.deepEqual(names(hidden.listed), ["b", "a", "c", "e"]);
assert.equal(hidden.hasEmpty, true);
assert.deepEqual(names(listedEntries(few, "desc", true, "d").listed), ["b", "a", "c", "d", "e"]);
assert.equal(listedEntries(few.slice(0, 3), "desc", false, null).hasEmpty, false);

// A wallet that mined for years: thousands of addresses, one batch mounted.
const total = 4757;
const many = Array.from({ length: total }, (_, i) => entry(`addr${i}`, String(total - i), i));
const { listed } = listedEntries(many, "desc", false, null);
assert.equal(listed.length, total);
assert.equal(mountedEntries(listed, ROW_BATCH, null).length, ROW_BATCH);
assert.equal(mountedEntries(listed, 2 * ROW_BATCH, null).length, 2 * ROW_BATCH);

// The selected address is mounted wherever it falls, after the rows before it.
const far = mountedEntries(listed, ROW_BATCH, "addr4000");
assert.equal(far.length, ROW_BATCH + 1);
assert.equal(far.at(-1)?.address, "addr4000");
assert.equal(mountedEntries(listed, ROW_BATCH, "addr3").length, ROW_BATCH);

// A list shorter than a batch is mounted whole.
assert.equal(mountedEntries(listed.slice(0, 10), ROW_BATCH, null).length, 10);

const render = (entries: AccountListEntry[], selected: string | null = null) =>
  renderToString(
    createElement(AccountList, {
      title: "ADDRESSES",
      entries,
      allLabel: "All addresses",
      totalBalance: "0",
      selected,
      onSelect: () => {},
      sortOrder: "desc",
      onSortOrderChange: () => {},
      hideEmpty: false,
      onHideEmptyChange: () => {},
      selectedHint: "",
      unselectedHint: "",
      emptyText: "No addresses yet",
    })
  ).replace(/<!-- -->/g, "");
const rowCount = (html: string) => html.match(/role="radio"/g)?.length ?? 0;

// The panel mounts the "all" row and one batch, and says how many there are.
const html = render(many);
assert.equal(rowCount(html), 1 + ROW_BATCH);
assert.ok(html.includes(`Showing ${ROW_BATCH} of ${total.toLocaleString()}`));
assert.ok(html.includes("addr0") && !html.includes("addr4000"));
assert.equal(rowCount(render(many, "addr4000")), 1 + ROW_BATCH + 1);

// A short list shows every row and no count.
const short = render(few);
assert.equal(rowCount(short), 1 + few.length);
assert.ok(!short.includes("Showing"));
assert.ok(render([]).includes("No addresses yet"));

console.log("account list tests passed");
