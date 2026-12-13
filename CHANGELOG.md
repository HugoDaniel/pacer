# Changelog

## 0.3.0

### Added

- **Scalar trigger age.** `(trigger … :output age)` lets one scalar target
  read elapsed musical beats since the latest onset — bit-identical to the
  fourth component of the four-lane trigger packet, and still omitted before
  the first onset of a traversal. The default, `:output packet`, is unchanged.
  `:output age` on a wider target is a located `target_arity_mismatch`
  diagnostic; an unknown or malformed `:output` is a schema diagnostic.

- **CLI compatibility check.** Use `pacer pack --target-runtime 0.2.0`
  to reject scalar age before writing a pack for an older player. A
  successful pack reports the PACB feature mask in `pack.required_features`.

### Compatibility

- A packed score with `:output age` sets `'PACB'`'s `required_features`
  bit1. Runtimes up to 0.2.0 refuse such a pack at the header (`status` 1,
  `reason` 2). Existing packet scores retain their 0.2.0 encoding.
  Score metadata gains an optional `'TOUT'` section.
  `meta.tracks[i].output` is `'packet'` or `'age'` for trigger tracks and
  `null` for every other source.

### Fixed

- **A held score under a tempo map now reaches its final tick.** With a
  `(tempo …)` map and `:end hold`, a clock at or past the score's end used
  to stop one tick short of `:dur` whenever the map's numbers are not
  exactly representable — 166 bpm is one such tempo. A keyframe or a trigger
  onset placed on `:dur` never landed through `eval`, the `beat` lane froze
  a tick early, and a scalar `:output age` read 12.999994 where the score
  says 13. The text driver and the playback runtime now land on `:dur`
  itself; every in-range time is unchanged bit for bit. Runtimes up to 0.2.0
  keep the old behaviour.
- A NaN clock on such a score returns no frame, as it does on every other
  transport. It used to return the held final frame.

## 0.1.0 — 2026-10-25

The first public release of Pacer: a deterministic animation and parameter
driver conducted by an SJON score.

### Shipped

- **Compiler and evaluator** (`pacer`). `Pacer.load` compiles score text
  against host target registries; `eval` / `evalTicks` / `evalBytes` sample
  the compiled score at host-supplied time. Controls, BPM overrides, metadata
  and expression failure counts are part of the same surface:
  `setControl` / `clearControl` / `registerControl`, `setBpm`, `meta`,
  `exprFailures`.
- **Playback runtime** (`@mr_hugo/pacer/rt`, `pacer-rt.wasm`). `PacerRt` evaluates a
  precompiled `'PACB'` cartridge with no parser or compiler compiled in. It
  exposes the same write frames, controls, BPM and metadata surface, plus
  transactional `load` status (`status` / `reason`).
- **Offline packing.** The native `pacer` CLI's `pack` verb compiles a score
  and its target registries into a `.pacb` file for `PacerRt`. The CLI also
  provides `check`, `ir` and `eval`.
- **Routing, clock and audio glue.** `@mr_hugo/pacer/route` splits write entries across
  visual (registry 0) and audio (registry 1) buses; `@mr_hugo/pacer/clock` samples a
  host master clock; `@mr_hugo/pacer/audio` provides the `AudioTargetHost` boundary and
  `clockOnlyHost` (alias `sointuHost`); `@mr_hugo/pacer/host-check` is the executable
  host conformance kit.
- **Both wasm assets.** `@mr_hugo/pacer/pacer.wasm` (text driver) and
  `@mr_hugo/pacer/pacer-rt.wasm` (playback runtime) are published as package subpaths.
- **Score language.** Keyframe tracks with composable easing, `:expr` tracks,
  `:pattern` tracks, trigger lanes, scenes, controls, transport emit lanes,
  tempo segments and compose-mode target declarations. See
  `docs/score-language.md` in the repository.

### Install

The package publishes publicly to npm as `@mr_hugo/pacer`. The unscoped name
`pacer` is already taken on npmjs, so the scope keeps this package distinct:

```sh
npm install @mr_hugo/pacer@0.1.0
```

The package is ESM-only and requires Node >= 20 or a browser with WebAssembly
support. It ships JavaScript source, generated `.d.ts` declarations and the
two wasm binaries. `Pacer.load` never fetches wasm for you: resolve the
`@mr_hugo/pacer/pacer.wasm` / `@mr_hugo/pacer/pacer-rt.wasm` subpaths and pass the bytes or a
compiled `WebAssembly.Module`.

### Building the CLI from source

`npm install @mr_hugo/pacer` does **not** install the native `pacer` CLI. The source
release lives at <https://github.com/HugoDaniel/pacer>. Build it from a Pacer
checkout with:

- Zig **0.16.0**
- sibling SJON **1.5.0 or newer** (release pin: `v1.5.0`, revision
  `97e12f39d9e63d028aa9b124660cc4cfed4cc726`)

```sh
git clone https://git.hugodaniel.com/hugo/SJON.git ../SJON
git -C ../SJON checkout 97e12f39d9e63d028aa9b124660cc4cfed4cc726
zig build cli          # → zig-out/bin/pacer
zig build verify       # Zig tests + golden corpus + node/wasm parity
```

Prebuilt native CLI downloads are not part of this release.

### Known limitations

- This is a 0.x release. The wire surfaces are append-only and gated, but the
  project makes no 1.0 stability claim.
- The published npm package contains no native binary and no CLI.
- The browser proof is headless Chromium through the sibling pngine checkout.
  Real Safari, real hidden-tab behaviour and PCM-content verification were not
  exercised in the recorded production-delivery evidence.
- Source builds need the sibling SJON checkout (1.5.0+). Browser/bundle gates
  additionally need the sibling pngine checkout and its Playwright install.
- The golden corpus and native/wasm parity prove deterministic writes, not
  rendering or audio output.

### Version note

The repository previously carried `0.2.0` version declarations. This release
moves the declarations, lockfile and package metadata to `0.1.0` together.
At preparation time, the release registry probe returned no published `0.1.0` or `0.2.0` package.
