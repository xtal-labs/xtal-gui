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

### Wallet improvements

The bundled backend ships these wallet fixes since 1.0.0-rc.3:

- **Per-wallet gap limits** — every wallet picks a randomized address gap
  (256–768) at creation, shared across its mining, receiving and VM pools,
  and mining keys are no longer recycled when one goes missing.
- **Unlock refills every pool** — unlocking now replenishes the mining,
  receiving and VM address pools; previously only mining keys were topped
  up and the other pools could run dry while the wallet stayed unlocked.
- **View-only after signer expiry** — a wallet keeps working in view-only
  mode between signer expiry and the auto-lock task, and a delayed poll can
  no longer extend the unlock window.
- **VM transaction epochs** — VM transaction lookups resolve the epoch from
  the finalizing segment's carrier, fixing history lookups at epoch
  boundaries.

### Compatibility

The bundled node checks that a sender can cover the full gas budget and value
at each transaction's turn. An underfunded transaction invalidates the stem.
Older nodes may disagree with this decision. Coordinate the upgrade with
other miners and validators before testing.

The Windows MSI uses product version `0.99.4` for upgrade ordering.
The application reports `1.0.0-rc.4`.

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
