# Crash Notes

## Stadium crash — 2026-12-19 (open, non-repro)

- **Status:** Open / non-reproducible (observed once).
- **Location/context:** North side of Staunton Stadium (`Clnm_stadium` area), driving ~75 mph with a 3-star wanted level.
- **Exe:** `gta3.exe` (local copy, 2,383,872 bytes, 2026-05-04).
- **Exception:** `0xC0000005` access violation reading `0x3DCF9FF0`.
- **Fault:** `gta3.exe + 0xE675A` (`0x004E675A`).
- **Reported caller/backtrace:** `0x005A41FA` (`gta3.exe + 0x1A41FA`) — likely a stale/misread stack frame (see notes).

### Disassembly (confirmed from local `gta3.exe`)

`0x004E6750`:
```
83 4B 30 01           or    dword ptr [ebx+0x30], 1
8B 43 14              mov   eax, [ebx+0x14]
D9 43 20              fld   dword ptr [ebx+0x20]
D8 58 20              fcomp dword ptr [eax+0x20]   ; <-- AV (reads eax+0x20)
DF E0                 fnstsw ax
...
```

Registers at crash: `EAX=0x3DCF9FD0` (faulting read `EAX+0x20 = 0x3DCF9FF0`), `EBX=0x29CD97C0`, `ECX=0x00710B28`, `EDX=0x0D2AF004`, `ESI=0x00650494`, `EDI=0x140D1E74`, `EBP=0x140D1E60`.

### Analysis / likely cause

- `EBX` appears to be a valid heap object (a car/ped-AI path-following node/struct: flag word at `+0x30`, float at `+0x20`, linked pointer at `+0x14`).
- The pointer at `EBX+0x14` is corrupted: it contains `0x3DCF9FD0` (IEEE-754 `~0.10156f`), i.e. a float value, not a pointer. Dereferencing it (`[eax+0x20]`) causes the AV.
- **Cause class:** memory corruption (use-after-free / stale pointer / out-of-bounds write) in car/ped AI path-following code; the bad write source is unknown (not the faulting instruction).
- The containing function starts around `0x004E6450` (ret 4) in GTA3 car/ped AI path/node logic (node advance / curve-follow comparison). Exact GTA3/re3 symbol not resolved locally (no GTA3 map/PDB in workspace; local ReVC checkout is VC/`miami`).
- `0x005A41FA` is inside `CGeneral::GetRandomNumber()` (LCG at `0x5A41D0`), so the reported backtrace frame is not trustworthy.

### Ruled out / context

- **Radio.asi:** likely not involved (no Radio.asi frame; radio code does not touch car path nodes).
- No matching address/exception string found in local logs (`cleo.log` / `scrlog.log` were empty of this address).
- Context fits a timing/pool-state-sensitive AI edge case (high speed + wanted level + busy traffic near Stadium). Did not reproduce on a later pass under similar conditions.

### Next steps (if it recurs)

1. Map `0x004E6450` / `0x004E675A` to the GTA III 1.0/re3 symbol to identify the exact function/struct.
2. Reproduce under a debugger and data-breakpoint/watch `node+0x14` for the write of `0x3DCF9FD0`.
3. Sanity-check `III.VC.SA.LimitAdjuster.ini` pool/path-related limits and any CLEO/scripted car AI near Aspatria/Stadium (note: stadium lot cars were added as static CarGenerators in `utils/lot_cars.txt`, not an obvious direct corrupter).
4. Treat as latent vanilla/AI edge case unless a reproducible pattern emerges.
