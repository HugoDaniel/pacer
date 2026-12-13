// The frozen-old-reader compat proof for the trigger-output extension (plan
// 16, Tide), in the direction the extension exists for: a runtime that
// PREDATES `:output` must refuse a pack carrying it BEFORE playing — it must
// never read an `age` row as a packet — while every older pack stays
// first-class on the new runtime. Old reader on new bytes, actually run,
// not simulated.
//
//   (a) always runs: the packs the 0.2.0 CLI froze (tide-packet, tide-phase
//       — `required_features` bit1 clear) load on the NEW runtime, report
//       `output: 'packet'`, and evaluate what the compiler wasm derives from
//       the same source, bit for bit;
//   (b) always runs: the NEW runtime's own header gate — a
//       `required_features` bit it does not know refuses with status 1 /
//       reason 2 and leaves the live score untouched (the mechanism leg (c)
//       rides on, exercised without the old artifact);
//   (c) needs the frozen artifact: the 0.2.0 runtime REFUSES tide-age.pacb —
//       status 1, reason 2 (`unsupported_features`) — and stays
//       transactional around a live score; the same old runtime still loads
//       the pack its own generation froze;
//   (d) needs the frozen artifact: the FROZEN 0.2.0 meta.js decodes the age
//       pack's served 'PACM' with 'TOUT' skipped by length — the old decoder,
//       old behavior: no `output` field — while the new decoder reads 'age'
//       off the same bytes.
//
// The artifacts are host-local by design (`.agent/` is git-excluded; the
// wasm is never committed). Reproduce from the pinned release commit
// (2de6f5c, "Release 0.2.0"; `pacer-rt.wasm` sha256
// 81a3f6f7a24a3ece30a055539ce026d9843d29de75f2118ff68458c712328b19):
//
//   git archive 2de6f5c | tar -x -C <dir>/pacer
//   ln -s <path-to-SJON> <dir>/SJON
//   (cd <dir>/pacer && zig build wasm-rt)
//   cp <dir>/pacer/zig-out/bin/pacer-rt.wasm .agent/artifacts/pacer-rt-pre-Tide.wasm
//   git show 2de6f5c:npm/pacer/src/meta.js > .agent/artifacts/meta-pre-Tide.mjs
//
// An absent artifact is an HONEST skip that prints its resolved path; when
// present, every leg here must actually PASS.

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Pacer } from '../src/index.js';
import { decodeMeta } from '../src/meta.js';
import { encodeTargets } from '../src/pact.js';
import { PacerRt } from '../src/rt.js';

const oldRtPath = fileURLToPath(
  new URL('../../../.agent/artifacts/pacer-rt-pre-Tide.wasm', import.meta.url),
);
const oldMetaPath = fileURLToPath(
  new URL('../../../.agent/artifacts/meta-pre-Tide.mjs', import.meta.url),
);
const newRtModule = new WebAssembly.Module(
  readFileSync(fileURLToPath(new URL('../../../zig-out/bin/pacer-rt.wasm', import.meta.url))),
);
const compilerModule = new WebAssembly.Module(
  readFileSync(fileURLToPath(new URL('../../../zig-out/bin/pacer.wasm', import.meta.url))),
);

const oldRtModule = existsSync(oldRtPath) ? new WebAssembly.Module(readFileSync(oldRtPath)) : null;
const oldDecodeMeta = existsSync(oldMetaPath)
  ? (await import(pathToFileURL(oldMetaPath).href)).decodeMeta
  : null;

const IMPORTS = { env: { sjon_host_invoke_plugin: () => 0 } };
const BEAT = 720720n / 4n; // the PPC tick grid, 4/4 meter
// `required_features`: bit0 = pattern tracks, bit1 = the trigger-output
// extension (the newest this runtime knows), bit2 = unknown.
const FEATURE_TRIGGER_OUTPUT = 0x2;
const UNKNOWN_FEATURE = 0x4;
const REASON_UNSUPPORTED_FEATURES = 2;
const REASON_NON_CANONICAL = 4;

const frozen = (file) =>
  readFileSync(fileURLToPath(new URL(`../../../tools/testdata/pacb/${file}`, import.meta.url)));

const PACKET = {
  name: 'tide-packet',
  source: frozen('tide-packet.score.sjon'),
  pacb: frozen('tide-packet.pacb'),
  registries: [[{ name: 'jumpPacket', ncomp: 4 }]],
};
const PHASE = {
  name: 'tide-phase',
  source: frozen('tide-phase.score.sjon'),
  pacb: frozen('tide-phase.pacb'),
  registries: [[{ name: 'signal', ncomp: 1 }]],
};
const AGE = {
  name: 'tide-age',
  source: frozen('tide-age.score.sjon'),
  pacb: frozen('tide-age.pacb'),
  registries: [[{ name: 'signal', ncomp: 1 }]],
};

// Before the first onset, on it, the gaps, the hold tail, and back.
const SWEEP = [
  0n,
  22n * BEAT,
  23n * BEAT,
  23n * BEAT + 1n,
  26n * BEAT,
  31n * BEAT,
  40n * BEAT,
  60n * BEAT,
  22n * BEAT,
];

/** A frame copied off a driver's reused entry pool. */
const snapshot = (frame) =>
  frame.map((e) => ({
    targetId: e.targetId,
    registry: e.registry,
    ncomp: e.ncomp,
    value: Array.from(e.value),
  }));

const sweepOf = (driver) => SWEEP.map((tick) => snapshot(driver.evalTicks(tick)));

test('(a) 0.2.0 packs stay first-class on the new runtime: output packet, frames ≡ the compiler wasm', async () => {
  for (const pack of [PACKET, PHASE]) {
    const rt = await PacerRt.load(newRtModule, pack.pacb, { registries: pack.registries });
    assert.equal(rt.status, 0, pack.name);
    assert.deepEqual(
      rt.meta.tracks.map((t) => [t.source, t.output]),
      [
        ['keys', null],
        ['trigger', 'packet'],
      ],
      pack.name,
    );
    const text = await Pacer.load(compilerModule, pack.source, { registries: pack.registries });
    assert.equal(text.ok, true, pack.name);
    const want = sweepOf(text);
    assert.deepEqual(sweepOf(rt), want, pack.name);
  }
});

test('(b) the new runtime’s header gate: an unknown feature bit is status 1 / reason 2, the live score untouched', async () => {
  const rt = await PacerRt.load(newRtModule, PHASE.pacb, { registries: PHASE.registries });
  assert.equal(rt.status, 0);
  const held = sweepOf(rt);

  // The age pack with the bit ABOVE the trigger-output bit set: the
  // spelling of "a pack from a newer producer".
  const pack = new Uint8Array(AGE.pacb);
  const features = new DataView(pack.buffer);
  features.setUint32(8, FEATURE_TRIGGER_OUTPUT | UNKNOWN_FEATURE, true);
  assert.equal(rt.load(pack).ok, false);
  assert.equal(rt.status, 1);
  assert.equal(rt.reason, REASON_UNSUPPORTED_FEATURES);
  assert.deepEqual(sweepOf(rt), held);

  // The lie in the other direction — an `age` row under a CLEAR bit, the
  // pack a pre-`:output` runtime would have accepted and played as a
  // packet — is non-canonical for this one. Transactional too.
  features.setUint32(8, 0, true);
  assert.equal(rt.load(pack).ok, false);
  assert.equal(rt.status, 1);
  assert.equal(rt.reason, REASON_NON_CANONICAL);
  assert.deepEqual(sweepOf(rt), held);

  // Restored, the same bytes load and the row is the scalar age.
  features.setUint32(8, FEATURE_TRIGGER_OUTPUT, true);
  assert.equal(rt.load(pack).ok, true);
  assert.equal(rt.status, 0);
  assert.equal(rt.meta.tracks[1].output, 'age');
  const frame = rt.evalTicks(26n * BEAT);
  assert.equal(frame.length, 2); // the idle writer, then the trigger
  assert.equal(frame[1].value[0], 3); // 3 beats after the 23b onset
});

/** A raw instance armed with `pack`'s host join — no glue, exports only. */
async function rawInstance(wasmModule, pack) {
  const instance = await WebAssembly.instantiate(wasmModule, IMPORTS);
  const e = instance.exports;
  new Uint8Array(e.memory.buffer).set(encodeTargets(pack.registries.flat()), e.prt_targetsPtr());
  return e;
}

/** The rt.js load sequence on a raw instance: the load's status. */
function rawLoad(e, pack) {
  new Uint8Array(e.memory.buffer).set(pack.pacb, e.prt_pacbPtr());
  return e.prt_load(pack.pacb.length, encodeTargets(pack.registries.flat()).length);
}

/** The raw 'PACW' bytes a raw instance writes at `tick`. */
const rawFrame = (e, tick) => {
  const len = e.prt_evalTicks(tick);
  return len === 0 ? null : new Uint8Array(e.memory.buffer, e.prt_writesPtr(), len).slice();
};

test('(c) the 0.2.0 runtime refuses the age pack at the header — reason 2 — and stays transactional', async (t) => {
  if (!oldRtModule) {
    return t.skip(`frozen artifact absent: ${oldRtPath}`);
  }
  // Off the old module's own exports, with no glue in between: its
  // generation's pack loads…
  const e = await rawInstance(oldRtModule, PHASE);
  assert.equal(rawLoad(e, PHASE), 0);
  const held = SWEEP.map((tick) => rawFrame(e, tick));
  assert.equal(held[0].length, 16 + 16); // 'PACW' header + one scalar entry

  // …and the age pack is refused AT THE HEADER: `required_features` bit1 is
  // unknown to a runtime that predates `:output`, so no record is read and
  // no frame of it is ever played.
  assert.equal(rawLoad(e, AGE), 1);
  assert.equal(e.prt_loadError(), REASON_UNSUPPORTED_FEATURES);

  // The refusal is transactional at the export level: the held score is
  // still the one live, frame for frame.
  assert.deepEqual(
    SWEEP.map((tick) => rawFrame(e, tick)),
    held,
  );

  // The same through the public glue, as a host sees it.
  const rt = await PacerRt.load(oldRtModule, PHASE.pacb, { registries: PHASE.registries });
  assert.equal(rt.status, 0);
  const before = sweepOf(rt);
  assert.equal(rt.load(AGE.pacb).ok, false);
  assert.equal(rt.status, 1);
  assert.equal(rt.reason, REASON_UNSUPPORTED_FEATURES);
  assert.equal(rt.meta.tracks[1].output, 'packet'); // the held score's meta, not a half-load
  assert.deepEqual(sweepOf(rt), before);
});

test('(d) the frozen 0.2.0 meta.js skips TOUT by length; the new decoder reads the age off the same bytes', async (t) => {
  if (!oldDecodeMeta) {
    return t.skip(`frozen artifact absent: ${oldMetaPath}`);
  }
  // The served bytes come from the NEW runtime — the old one refuses the
  // pack by design (leg c) — exactly as an old editor would read a pack a
  // newer producer handed it alongside a newer runtime.
  const e = await rawInstance(newRtModule, AGE);
  assert.equal(rawLoad(e, AGE), 0);
  const served = new Uint8Array(e.memory.buffer).slice(
    e.prt_metaPtr(),
    e.prt_metaPtr() + e.prt_metaLen(),
  );
  const NO_DOC = new Uint8Array(0);

  // The FROZEN old decoder: sections decode, the unknown 'TOUT' is skipped
  // by length, and no track carries an `output` — the old decoder, old
  // behavior.
  const oldView = oldDecodeMeta(served.buffer, 0, served.length, NO_DOC, () => null);
  assert.equal(oldView.tracks.length, 2);
  assert.equal(oldView.tracks[1].source, 'trigger');
  assert.equal(Object.hasOwn(oldView.tracks[1], 'output'), false);

  // The NEW decoder over the SAME bytes reads the mode.
  const newView = decodeMeta(served.buffer, 0, served.length, NO_DOC, () => null);
  assert.deepEqual(
    newView.tracks.map((track) => track.output),
    [null, 'age'],
  );
  // …and nothing else differs between the two generations' views.
  const { tracks: newTracks, ...newRest } = newView;
  const { tracks: oldTracks, ...oldRest } = oldView;
  assert.deepEqual(newRest, oldRest);
  assert.deepEqual(
    newTracks.map(({ output, ...track }) => track),
    oldTracks,
  );
});
