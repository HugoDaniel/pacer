# Pacer 0.3.0 release candidate

Prepared locally on 12 December 2026 for maintainer review. Publication, tagging and downstream package updates are pending.

## Scope

This candidate includes [scalar trigger age](tide/README.md), exact final-tick evaluation for tempo-mapped holds and [pack compatibility checks](../docs/cli.md#pack). The underlying changes are on local main through `0fe6285b0b48c64091829f79f96755b0a4f9b3c9`. The version, preflight and documentation changes sit on top of that commit. Use the reviewed candidate commit for any release tag.

- A scalar trigger defaults to phase. Add `:output age` for elapsed beats and supply an earlier idle track when the target needs a value before the first onset.
- An age pack sets bit 1 of `pack.required_features`. The 0.2.0 runtime rejects it with status 1 and reason 2. `pacer pack --target-runtime 0.2.0` rejects the score before replacing the output. The compatibility flag checks the file format. Timing is a property of the installed runtime.
- A mapped hold at or beyond the endpoint now samples the exact duration tick. Existing compatible packs receive the fix when played by the updated runtime. Loop and in-range behavior stay unchanged.

## Inputs and evidence

The verification tree was populated from the base commit and the release changes, excluding local build output. Zig 0.16.0, Node 26.15.0, npm 11.21.3, macOS arm64. SJON 1.8.0 at `523cc36800f97bb949fa22cc1fc03ca771ae5ae7`. The browser and bundle tests used the local PNGine checkout at `362b06e3c6c207c4832e92a4f59eb6052cacd31f`. Compatibility tests used the pre-SNAM reader rebuilt from `77d8c11` and the 0.2.0 reader shipped with Animader 0.9.0.

| Check | Result |
|---|---|
| `zig build test` | 919 passed, one OpenBSD-only mid-write test skipped on macOS |
| `zig build verify cli` | 36/36 steps, 804/804 Zig tests and 224/224 Node tests |
| `zig build audit-diagnostics audit-rt-imports fuzz parity` | 35/35 diagnostics, runtime imports passed, 426/426 fuzz tests, 59/59 corpus cases |
| `node plans/tide/check.mjs`, then with `--age` | 2,101 samples, pack and reverse seeks passed in both modes |
| npm clean install, lint, typecheck, test | Passed, 224 tests with zero skips |
| G5 preparation, server and browser | 10/10 server tests and 10/10 browser tests. Playwright's default Chromium 1208 was absent. The suite passed using the installed Chrome 159 channel. |
| Installed tarballs outside the checkout | All public exports, strict TypeScript imports and output types, Node and headless Chrome text/packed comparisons passed. No page or console errors. |
| Release checks | Two independent runtime package builds produced byte-identical tarballs. Checked all 35 entries and both WASM files against the installed package. npm publish dry runs passed for both tarballs. |

The installed smoke test uses [the final-beat fixture](../corpus/tide-age-final-beat/doc.sjon). Both drivers return age zero at exactly 52b and at 30 seconds, then return to idle on a backward seek. A 0.2.0 target request reports `pack_runtime_unsupported` and preserves the existing pack byte for byte.

## Candidate files

The local evidence directory is `.agent/release/0.3.0/`. It holds both tarballs, `SHA256SUMS`, package inventories, build logs and consumer probes. The native Darwin arm64 package was staged separately with Animader's platform package helper. Only that native target was qualified here.

| File | SHA-256 |
|---|---|
| `mr_hugo-pacer-0.3.0.tgz` | `ff9fba02ed5e2b2a28b80119332251de0a3e32b60c36a881459139f0066a37b0` |
| `mr_hugo-pacer-darwin-arm64-0.3.0.tgz` | `62b99c7987acffa239a1aaf8f847c1edd794e7b5214e396d07e914c68ac8bc57` |
| `pacer.wasm` | `5f6449aae818b84897eea478d6ded3acb6f1fe6197d314872500a29e862158a9` |
| `pacer-rt.wasm` | `237155c0c9990bd6b00e19a9885b887f5ace5625452a338d89f125bc15ceb1d9` |
| `schema/pacer.sjon` | `cebd068949e6d79887e2e71aa6512ef0726707c53199f6de1c3a45e0b7514ad6` |

## Remaining release steps

1. Review and commit the candidate. Confirm registry and tag availability again before publication. Verify the tarball checksums from the evidence directory with `shasum -a 256 -c SHA256SUMS`.
2. Coordinate native platform publication with Animader. Use the reviewed runtime tarball for npm and verify the installed registry bytes and integrity after publication. Tag the same source revision on the release remote.
3. Refresh Tempura's Pacer schema mirror and development driver pin. In Animader, pin the matching JS, compiler, playback WASM and native CLI versions for each supported target. Keep the explicit Tide packet fixture for regression comparisons.
