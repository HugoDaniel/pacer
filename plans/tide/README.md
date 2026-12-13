# Tide · Scalar trigger age

Draft implementation brief · 12 December 2026 · Pacer base `2de6f5c` (0.2.0)

**Goal.** Let one scalar target read elapsed musical beats since the latest onset. On every active tick its value must match the existing four-component trigger's fourth component bit for bit. Existing scalar triggers continue to return phase. A skipped presentation, loop or backward seek must never change the answer for the same transport state.

## Start in this repository

Use Zig 0.16.0, Node with ES modules and the SJON checkout at `../SJON` required by `build.zig.zon`. An isolated worktree needs that dependency relative to its own root. Neither Tempura nor Animader is needed. From the Pacer root run

```sh
zig build cli
node plans/tide/check.mjs
# Run after implementing the new form. Expect failure on 0.2.0.
node plans/tide/check.mjs --age
```

Set `PACER` to override the CLI path. The default check compiles and packs both existing scores, evaluates 2,101 samples, checks writer counts, validates elapsed beats independently and seeks 18 s → 10 s → 18 s. The second command also compares every new scalar result against the packet. Packing only proves emission. Add runtime decoding and bitwise tests below.

## Contract and fixtures

These three minimal scores use Tide's actual exported conductor and the three explicit launches from Animader `c489e66`. They are host-registry inputs. The checker supplies the following target declarations.

| File | CLI target | Expected after the first onset |
|---|---|---|
| [packet.sjon](packet.sjon) | `--target jumpPacket:4` | `[phase, index, exactTickGate, beatsSince]` |
| [phase.sjon](phase.sjon) | `--target signal:1` | Legacy component zero, even when age differs |
| [proposed.sjon](proposed.sjon) | `--target signal:1` | Proposed explicit `:output age`, component three |

```sjon
(track :target signal (key :at 0b :value -1 :ease hold))
(trigger :target signal :at [23b 31b 39b] :output age)
```

The first writer establishes idle every sample. The trigger omits its write before the first onset of a traversal and overrides idle thereafter. Keep this omission observable on a trigger without a baseline. No global reset or event queue. Tempura supplies idle values, named origins, placements, sorting and repeat expansion. Animader folds writes, binds uniforms and chooses presentation samples. Pacer owns schedule evaluation, encoding, decoding and diagnostics.

The meter is 4/4 with 180180 ticks per beat. Tempo changes at 16b from 120 to 166 BPM. Convert B to seconds with `B/2` through 16 and `8 + (B-16) × 30/83` thereafter. Use exact ticks for onset tests. A 100 Hz sweep can miss every exact gate.

| Musical beat | Folded scalar phase | Folded scalar age | Why |
|---|---:|---:|---|
| 22 | −1 | −1 | Only idle |
| 23 | 0 | 0 | First onset, gate 1 |
| 23.5 | 0.0625 | 0.5 | Phase divides by eight |
| 31 | 0 | 0 | Second onset |
| 39 | 1 | 0 | Last onset, no successor |
| 40 | 1 | 1 | Still aging |
| 46 | 1 | 7 | Phase remains saturated |
| 22 after 46 | −1 | −1 | No retained value |

## Implementation order

Use the [repository plan conventions](../README.md). Begin each phase with a failing test. Keep unrelated packet and music behavior unchanged.

1. **Freeze compatibility first.** Save a legacy packet and scalar pack using the unmodified compiler in the normal test corpus. Establish exact tick values and writer omission. Add a failing case for the explicit mode. In the schema, `src/Compile.zig` and `src/TrackTable.zig` represent the output choice explicitly. Require arity one for age. Preserve legacy target arities and default packet-prefix behavior. Check unknown modes, wrong arity and malformed forms with located diagnostics.
2. **Project the existing result.** In `src/EvalCore.zig` reuse the existing latest-onset tick delta and conversion. Support explicit lists and periodic schedules including an offset. Before the first periodic hit an offset alone creates no hit. Preserve gating by scene, existing coincidence rules, author order, loop wrap, holds and pure evaluation. Never derive age from phase or elapsed wall seconds.
3. **Carry the mode through the wire.** Audit `src/Pacb.zig`, `src/PacbEncode.zig`, `src/Pacm.zig`, `src/rt_entry.zig` and the npm readers. Keep old packs readable and legacy output compatible. Version the new encoding so unsupported runtimes reject it before playing. Fail an explicit legacy-target pack request for age. Cover unknown discriminants, truncated data, incompatible arity, validation limits and metadata round-trip. Follow the repository's append-only diagnostic and ABI rules.
4. **Prove parity.** Compare native text, native packed, compiler WASM, playback WASM and JS-visible values for the same ticks. Test f32 bit patterns in the evaluator and decoder. Include one tick before/on/after each onset, off-grid hits, coincident quantized events, no previous hit, the end of a scene, reverse seeks, a skipped wake, repeated evaluation, periodic reset and a held tail. Empty authored schedules can lower to only the idle track.

### Variations to test without a sibling

Change all three lists to `[25b 33b 41b]`. At 24b the folded age is −1 and at 26b it is 1. In a separate case shorten the original list to `[23b 31b]`. At 40b age is 9. Repeat with no idle writer and assert absence before the first hit. Preserve target order when a later writer deliberately overrides the trigger.

## Completion and handoff

Run both local commands, `zig build verify` and `zig build audit-diagnostics` for new diagnostics. Add a corpus golden through the normal generator, review its diff, then run `npm run lint`, `npm run typecheck` and `npm test` under `npm/pacer`. Report versions and any unrun checks.

Deliver one accepted score, its expected values, an incompatible-runtime test, the output-mode capability/version rule, schema revision and matching compiler/runtime artifact identifiers. Tempura can then update its mirrored schema and emit `:output age` for supported targets. Animader owns package pins and end-to-end rendering. No changes in either consumer are part of this brief.

## Progress log

- Brief prepared against Pacer 0.2.0. Existing packet and scalar phase checks pass. The explicit age form is a pending implementation test.
- **Freeze — 2026-12-12, base `2de6f5c`, Zig 0.16.0, SJON 1.8.0, Node v26.15.0.** Legacy behaviour frozen with the unmodified 0.2.0 compiler before any source change: corpus cases `tide-packet` and `tide-phase` (goldens sampled one tick before / on / after each onset at exact ticks; writer omission pinned — one write before the first onset and after a reverse seek, two from the first onset on) and the 0.2.0 packs `tools/testdata/pacb/tide-packet.pacb` / `tide-phase.pacb` (`sha256 534c32e4…`, `a4ae2688…`). Baseline `zig build verify` exits 0 (186 node tests, 181 pass, 5 skipped: three need a pngine checkout, two the host-local pre-SNAM artifacts). `tools/testdata/pacb/tide-age.score.sjon` is the failing case for the explicit mode (`unknown_key: unknown keyword :output in form trigger`).
- **Implemented — 2026-12-12.** `:output` is a schema member-set key on `(trigger …)` (`packet`, the default, or `age`); the choice is a field on the compiled row (`TrackTable.TriggerOutput`), and `evalTrigger` projects the packet's fourth lane for `age` — one latest-onset delta and one conversion behind both spellings. `age` on a non-scalar target is `target_arity_mismatch` located on the value; an unknown, malformed or bare `:output` is a schema diagnostic located on the token. On the wire `'PACB'`'s `required_features` bit1 is set iff a trigger row carries a non-default output, the ordinal rides the trigger row's `+16` byte (`trig_output`), and `'PACM'` gains a `'TOUT'` tail section; the three spellings are cross-checked (`non_canonical`, `record_invalid`, `trigger_invalid`, `meta_incoherent`). A pack without an `age` row is byte-identical to its 0.2.0 encoding: both frozen packs re-encode to the same digests and the three `'PACM'` oracle blobs are unchanged. `tools/testdata/pacb/tide-age.pacb` (`sha256 5e0d7542…`, bit1 set) is frozen; the runtime rebuilt from `2de6f5c` (`pacer-rt.wasm` `sha256 81a3f6f7…`) refuses it at the header (status 1, reason 2) and stays transactional — `npm/pacer/test/compat-pre-tide.test.js`, a host-local artifact with honest skips. Gates: `zig build test` 913/914 (the pre-existing skip), `audit-diagnostics` 34/34, `audit-rt-imports` OK, `check.mjs` and `check.mjs --age` both pass over 2,101 samples. Zones: `PACB_CAP` 6,311,988 → 6,314,048 B, rt wasm 189,304 → 190,092 B.
- **Parity — 2026-12-12.** Corpus 46 → 57 cases through `zig build corpus -- --update`; the 46 committed goldens stayed byte-identical. `tide-age` is the accepted score (byte-identical to [proposed.sjon](proposed.sjon), sampled at tide-phase's times plus a forward seek and a repeated evaluation). The variations: `tide-age-shifted` (packet and scalar side by side, `[25b 33b 41b]`: idle only at 24b, 1 at 26b), `tide-age-shortened` (`[23b 31b]`: 9 at 40b), `tide-age-no-idle` (empty frames before the first hit and after a reverse seek), `tide-age-override` (a later trigger on the same target wins from 30b on; write order idle, age, phase), `tide-age-periodic` (offset, reset at each hit, loop wrap, a schedule that never hits), `tide-age-scened` (the window gate and its exclusive end), `tide-age-coincident` (explicit onsets on a periodic grid, then parting), and `diag-trigger-output-arity` / `-unknown` / `-bare` (one located diagnostic each). Every new golden was reviewed against arithmetic done outside pacer: the brief's table (age and phase columns), one tick before / on / after each onset, off-grid, the held tail, and the age word equal to the packet golden's fourth component at every shared time. `zig build parity`: 57 cases, 0 failed, 8 new binary replays, 0 skipped.
- **Delivered — 2026-12-12.** Accepted score: [proposed.sjon](proposed.sjon) = `corpus/tide-age/doc.sjon` = `tools/testdata/pacb/tide-age.score.sjon` (`sha256 37129908…`); its expected values are the table above, pinned word for word in `corpus/tide-age/expected.sjon`. Capability rule: a pack sets `'PACB'`'s `required_features` bit1 iff it carries an `:output age` row; a runtime that does not know the bit refuses the pack at the header (status 1, reason 2, transactional), and every other pack is byte-identical to what 0.2.0 produced — so `:output age` needs a runtime newer than 0.2.0, and nothing else changed for any runtime. Incompatible-runtime test: `npm/pacer/test/compat-pre-tide.test.js`. Schema revision: `schema/pacer.sjon` carries no `:version` by design, so the revision is the file's content as of `758bbf9` — `sha256 cebd0689…` — which adds the `trigger-output` value-kind (`packet` | `age`) and the optional key `:output` (default `packet`) on `(trigger …)`. Artifacts built from that source with Zig 0.16.0 and SJON 1.8.0: `pacer.wasm` `sha256 b72230b4…` (695,569 B) and `pacer-rt.wasm` `sha256 c1a05597…` (190,092 B); frozen packs `tide-packet` `534c32e4…`, `tide-phase` `a4ae2688…` (0.2.0, bit1 clear), `tide-age` `5e0d7542…` (bit1 set). Gates on Node v26.15.0: `check.mjs` and `check.mjs --age` pass over 2,101 samples; `zig build verify` exits 0 (57 corpus cases; 220 node tests, 215 pass, 5 skipped — three pngine bundle legs need a pngine checkout, two the host-local pre-SNAM artifacts); `zig build parity` 57/57; `zig build audit-diagnostics` 34/34; `npm run lint`, `npm run typecheck` and `npm test` pass. The pre-Tide legs of the compatibility test need a host-local artifact (reproduction commands are in the file header) and skip honestly without it; they ran here. The package version stays 0.2.0 — the release procedure's call, not this plan's.
- **Observation, out of scope.** Under the tempo map the `:end hold` clamp lands one tick before `:dur` (tick 9369359 of 9369360: `holdSeconds` returns `loop_secs`, whose one mul+floor rounds down), so the frozen tail age is 12.999994, not 13. Pre-existing 0.2.0 behaviour in the seconds-domain hold path, not trigger code; left untouched and pinned as is by both goldens.
- **Fixed — 2026-12-12, base `2bc5886`.** The observation above is closed, and it was wider than the tail age: under this map a held score could not reach `:dur` at all. `loop_secs` is `secondsFromTick(:dur)`, and the one mul+floor back is no inverse — it converts to tick 9369359 (the dyadic 120→240 map of `tempo-map-hold` happens to round-trip, which hid it) — so the converted clamp stopped every clock at or past the end one tick early: an onset on 52b never fired, a key on `:dur` never landed, and `beat` froze at 51.999996. `EvalCore.evalSeconds` now compares the clock with `loop_secs` and lands on `:dur` itself; an in-range clock keeps the plain seam bit for bit. `TimeMap.holdSeconds` is gone with its caller — its `@min` dropped a NaN operand, so a NaN clock returned the held frame where the function's own doc promised the conversion's guard; it now returns no frame, as on every other transport. Reds first, each `expected 9369360, found 9369359`: `Eval.zig` tests for the playhead (`tempo-map: a held score at or past its end sits ON the final tick`) and for this plan's form (`trigger :output age: an onset on the score's final beat fires through the seconds-domain hold`), the seam's part pinned in `TimeMap` (`loop_secs is no inverse of the seam`), and the corpus cases `tempo-map-hold-final-tick` (a `hold`-eased key on 13bar, the `beat`/`t` lanes, NaN out of range) and `tide-age-final-beat` (the conductor with a fourth onset at 52b, packet and scalar side by side). Goldens regenerated and reviewed against arithmetic done outside pacer: 57 → 59 cases, and of the committed goldens exactly two lines moved — the 30 s tail of `tide-age` and `tide-packet`, `414FFFFA` → `41500000` — `tide-phase` reads phase only. Gates on Zig 0.16.0, SJON 1.8.0, Node v26.15.0: `zig build test` 917 pass, 1 skip (the pre-existing one); `corpus` 59/0; `verify` exits 0 (224 node tests, 217 pass, 7 skipped — three need a pngine checkout, two the pre-SNAM and two the pre-Tide host-local artifacts, none present on this host); `parity` 59 cases, 0 failed, 0 skipped; `fuzz` 426 pass; `audit-diagnostics` 34/34; `check.mjs` and `check.mjs --age` pass over 2,101 samples; `npm run lint`, `npm run typecheck` and `npm test` pass. No wire surface moved: the frozen packs load unchanged, and `tools/testdata/pacb/tide-age.pacb` (packed by the 0.2.0 CLI) reads 13 at 30 s without repacking. A 0.2.0 runtime carries the old clamp and keeps the old landing.
