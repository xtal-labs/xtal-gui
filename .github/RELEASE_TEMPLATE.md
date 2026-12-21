# crystal-gui {{VERSION}}

_Released {{DATE}}_

---

## Crystal 1.0 release candidate

This prerelease is for coordinated testing. Back up your wallet and data
directory with Crystal closed before upgrading. If you are upgrading from
0.9.9 or earlier, the new RocksDB format requires restoring your backup
before going back to the old version.

### What to test

- **Mining** — Start and stop mining. The toggle stays steady while the
  node responds, and the last session's counters remain visible after stopping.
- **Wallet history** — Wallet and validator views use the same chain data
  for confirmations and refresh when the chain reorganizes.
- **Transaction processing** — A stem can carry transactions in multiple
  fruits. Check the transaction receipts for distinct fruit hashes in the same
  stem, then check that the transactions finalize in a leaf.
- **Intel Macs** — The desktop interface includes compatibility fixes for
  older WebKit versions. Check the wallet, mining controls and charts.

### Changes since 1.0.0-rc.4

- **Payments to P2SH addresses** — sends now pay the script-hash address you
  entered. Earlier builds paid a key hash instead, which made those coins
  unspendable. VM transfers to P2SH addresses are refused.
- **Balances** — available, immature and total balances cover confirmed coins
  only. Pending payments and change are shown separately and cannot be
  spent until a leaf confirms them.
- **Validator stake card** — pending stake shows everything staked that
  consensus does not count yet. Locked unstakes appear under Immature.
- **Wallet recovery** — recovery shows progress and keeps running when you
  close its window. A reorg during a scan no longer skips blocks.
- **Console** — the command field keeps its focus and your unsent draft.
- **Node** — a restarted node fetches the open stems it is missing from its
  first ready peer. Block and transaction relay copes better with busy nodes.

### Compatibility

The bundled node checks that a sender can cover the full gas budget and value
at each transaction's turn. An underfunded transaction invalidates the stem.
A stem carrying a fruit with an unknown anchor is also invalid, and branches
are now compared by the total work recorded for each tip. Older nodes may
disagree with these decisions. Coordinate the upgrade with other miners and
validators before testing.

The Windows MSI uses product version `0.99.5` for upgrade ordering.
The application reports `1.0.0-rc.5`.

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
