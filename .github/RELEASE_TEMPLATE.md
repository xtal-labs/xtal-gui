# crystal-gui {{VERSION}}

_Released {{DATE}}_

---

## ✨ What's Changed

### Bundled backend: xtal 0.9.10

The desktop app embeds the node library, so the backend changes below also
apply when synchronizing and mining through Crystal's GUI.

- The bundled RocksDB engine moves from 8.10.0 to 11.8.1. If you may need
  to downgrade, stop the node and back up its data directory before upgrading.
  Older releases cannot read the new table format. Restore the backup before
  running an older release.

#### Fee-based fruit selection and spend admission arbitration

- Miner stem template selection drops the floating-point hybrid score for an
  exact integer fee-bid ordering: intrinsic gas priced at the effective gas
  price, full gas-limit prepayment required for calls and deploys, and sender
  balances checked against outgoing XTAL including earlier picks.
- A CAGE deposit in a floating fruit now claims its outpoint in the fruit
  store, and admission is arbitrated in both directions: a UTXO-based leaf
  spend is rejected while an owner-authorized deposit still holds the claim,
  and a fruit whose claimed output is already owned by a pooled spend or
  already consumed is refused. Each claim is revalidated against the live
  UTXO's script rather than trusted from the fruit signature. One
  spend-admission guard serializes competing admissions, so a race admits
  exactly one side.
- Leaf commit drains the committed undo set through the new conflict eviction
  before a miner can sample that parent. Abandoned deposit transactions
  return to the pool; genuinely consumed ones do not.

#### Prepaid cross-shard gas settles from admission to expiry

- Transfers now pay intrinsic gas for their payload at admission, before the
  sender's nonce advances; calls and transfers with a gas limit below
  intrinsic fail at the pool and the builder. Storage-deletion refunds are
  capped on committed local work only.
- At the first leaf of epoch E+3, undelivered messages emitted in E are
  refunded to their origin caller on that branch.
- A fruit whose receipts exceed its fuel budget invalidates the whole carrier
  stem. Sponsored calls keep a zero price, cannot emit prepaid messages, and
  must be carried by their contract's host shard.

#### A transaction leaves the mempool only when a stem runs it

- Transactions now stay pooled until a stem confirms them, fixing the stall
  where a racing fruit's stem ran some of a fruit's transactions first and
  every later transaction queued on the gap. The fruit-death path hands back
  what an orphaned stem ran.

#### Miner, chain and network performance

- Miners cache parent-bound fruit samples and execute candidates in nonce
  order, filling each type slot from executable candidates.
- The severed-anchor sweep is bounded to live epochs.
- Floating fruits are tracked separately from stem carrier batches, with
  sender nonce reservations reconciled as the canonical chain connects or
  rolls back.
- Missing carrier fruits are recovered before switching forks; seed dedupe
  and connection hygiene tighten peering.

### Release packaging

- Desktop and frontend versions are aligned at **0.9.10**. The release builds
  against the pinned xtal 0.9.10 backend revision containing these fixes.
- Restart the updated app to use the corrected fee, gas and mempool behavior.
- No new activation epoch: the settlement and selection rules take effect as
  each node upgrades, so operators should upgrade miners and validators in a
  coordinated manner.

---

## 📦 Which file should I download?

Scroll down to **Assets** and pick the file that matches your computer:

| Your computer | Download the file ending in… |
|---|---|
| 🪟 **Windows** | `x64-setup.exe` |
| 🍎 **Mac** — Apple Silicon (M1 chip or newer, ~2020+) | `aarch64.dmg` |
| 🍎 **Mac** — Intel (older models) | `x64.dmg` |
| 🐧 **Linux** — Ubuntu / Debian | `amd64.deb` |
| 🐧 **Linux** — Fedora / RHEL | `x86_64.rpm` |
| 🐧 **Linux** — any other distro | `amd64.AppImage` |

**Not sure which Mac you have?** Click the Apple menu → **About This Mac**.
If the chip starts with "Apple M", download the Apple Silicon version.

**On an ARM Linux machine** (e.g. Raspberry Pi)? Pick the `arm64` / `aarch64`
version of the same package type instead.

---

## 🚀 Installing

### 🪟 Windows

Run the downloaded `.exe` and follow the installer. Windows may show a
"Windows protected your PC" warning because the app isn't code-signed yet —
click **More info**, then **Run anyway**. (An `.msi` installer is also
available if you prefer one.)

### 🍎 Mac

Open the `.dmg` and drag **Crystal** into **Applications**. Because the app
isn't code-signed yet, macOS may report it as "damaged" the first time you
open it. Fix it with this one Terminal command:

```bash
sudo xattr -cr /Applications/Crystal.app
```

### 🐧 Linux

- **Ubuntu / Debian:** `sudo apt install ./Crystal_*.deb`
- **Fedora / RHEL:** `sudo dnf install ./Crystal-*.rpm`
- **AppImage:** make it executable, then run it:
  `chmod +x Crystal_*.AppImage && ./Crystal_*.AppImage`

> ⚠️ Windows and Mac builds are currently unsigned; signed builds will ship in
> a future release once certificates are obtained.

---

<details>
<summary>🔐 <b>Verify your download</b> (optional — for checking your file wasn't corrupted or tampered with)</summary>

```
{{CHECKSUMS}}
```

On Linux or Mac, run this in the folder containing your download and
`checksums.txt`:

```bash
sha256sum -c checksums.txt
```

On Windows (PowerShell) — set `$file` to the exact name of the file you downloaded:

```powershell
$file = "Crystal_<ver>_x64-setup.exe"   # replace <ver> with the version, e.g. 0.2.0
$expected = (Get-Content checksums.txt | Select-String ([regex]::Escape($file))).ToString().Split()[0]
$actual = (Get-FileHash $file -Algorithm SHA256).Hash
if ($expected -eq $actual) { "✓ Checksum verified" } else { "✗ Checksum mismatch" }
```

</details>

---

_For questions or issues, please open a [GitHub issue](https://github.com/xtal-labs/xtal-gui/issues)._
