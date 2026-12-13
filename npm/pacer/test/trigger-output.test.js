// Trigger `:output` — the scalar age (plan 16, Tide) — through the JS surface.
//
// Part 1, unit: the 'TOUT' trigger-output section in the shared meta.js
// leaf, over hand-built blobs (no wasm). The JS decoder must hold the SAME
// strict contracts the Zig decoders pin (src/Pacm.zig / src/Abi.zig): one
// 'TOUT'; a count that accounts exactly for its 8-byte records and is never
// zero; each record naming a REAL trigger row, strictly ascending, carrying
// a KNOWN non-default output with zero pad. Every refusal is a TypeError
// from a bounds check — never an accidental DataView RangeError.
//
// Part 2, wasm: the bit-identity claim across every JS-visible executor for
// the frozen Tide packs (tools/testdata/pacb/tide-*.pacb — the CLI's own
// output; tide-packet and tide-phase were packed by the 0.2.0 CLI, before
// `:output` existed). The compiler wasm reading the SOURCE
// (`Pacer.evalTicks`), the playback wasm reading the PACK (`PacerRt.evalTicks`)
// and the raw 'PACW' bytes agree bit for bit, and the age row's single lane
// IS the packet row's fourth component on every sampled tick — including
// the window before the first onset, where the trigger writes nothing in
// either spelling.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Pacer } from '../src/index.js';
import { decodeMeta } from '../src/meta.js';
import { PacerRt } from '../src/rt.js';

// ---------------------------------------------------------------------------
// Part 1 — 'TOUT' in meta.js
// ---------------------------------------------------------------------------

const PACM_MAGIC = 0x4d434150; // 'PACM' read little-endian
const TOUT_ID = 0x54554f54; // 'TOUT' read little-endian
const PACM_HEADER_LEN = 40;
const PACM_TRACK_LEN = 24;
const TOUT_REC_LEN = 8;
const SOURCE_KEYS = 0;
const SOURCE_TRIGGER = 2;

/** A 'PACM' blob: one scalar track record per `sources` entry, then the frames. */
function pacmBlob(sources, frames = []) {
  const total =
    PACM_HEADER_LEN +
    sources.length * PACM_TRACK_LEN +
    frames.reduce((n, f) => n + 8 + f.payload.length, 0);
  const buf = new ArrayBuffer(total);
  const dv = new DataView(buf);
  dv.setUint32(0, PACM_MAGIC, true);
  dv.setUint32(4, 1, true);
  dv.setFloat64(8, 120, true);
  dv.setUint16(24, 4, true);
  dv.setUint32(28, sources.length, true);
  let off = PACM_HEADER_LEN;
  sources.forEach((source, i) => {
    dv.setUint16(off, i, true); // target_id
    dv.setUint8(off + 3, 1); // ncomp
    dv.setUint8(off + 4, source);
    off += PACM_TRACK_LEN;
  });
  for (const f of frames) {
    dv.setUint32(off, f.id, true);
    dv.setUint32(off + 4, f.payload.length, true);
    new Uint8Array(buf, off + 8, f.payload.length).set(f.payload);
    off += 8 + f.payload.length;
  }
  return buf;
}

/** One 'TOUT' payload: [count u32] + one { track u32, output u8, pad×3 } per pair. */
function toutPayload(records) {
  const payload = new Uint8Array(4 + records.length * TOUT_REC_LEN);
  const dv = new DataView(payload.buffer);
  dv.setUint32(0, records.length, true);
  records.forEach(([track, output], i) => {
    dv.setUint32(4 + i * TOUT_REC_LEN, track, true);
    dv.setUint8(4 + i * TOUT_REC_LEN + 4, output);
  });
  return payload;
}

/** The same payload with its count field overwritten (a count lie). */
function counted(payload, count) {
  new DataView(payload.buffer).setUint32(0, count, true);
  return payload;
}

const NO_DOC = new Uint8Array(0);
const decodeView = (buf, ptr, len) => decodeMeta(buf, ptr, len, NO_DOC, () => null);
const decode = (buf) => decodeView(buf, 0, buf.byteLength);
const toutFrame = (payload) => [{ id: TOUT_ID, payload }];

test('TOUT present: a named trigger row reads its output; other rows the default or null', () => {
  const meta = decode(
    pacmBlob([SOURCE_KEYS, SOURCE_TRIGGER, SOURCE_TRIGGER], toutFrame(toutPayload([[1, 1]]))),
  );
  assert.deepEqual(
    meta.tracks.map((t) => t.output),
    [null, 'age', 'packet'],
  );
});

test('TOUT absent: every trigger row is a packet trigger; non-triggers have no output choice', () => {
  const sources = [SOURCE_KEYS, SOURCE_TRIGGER, SOURCE_TRIGGER];
  const bare = decode(pacmBlob(sources));
  assert.deepEqual(
    bare.tracks.map((t) => t.output),
    [null, 'packet', 'packet'],
  );
  // …with sections the glue does not know before and after where it would ride.
  const unknown = { id: 0x5a5a5a5a, payload: new Uint8Array([1, 2, 3]) };
  const framed = decode(pacmBlob([SOURCE_TRIGGER], [unknown, unknown]));
  assert.deepEqual(
    framed.tracks.map((t) => t.output),
    ['packet'],
  );
});

test('every TOUT shape that breaks the reader contract is refused with a TypeError', () => {
  const sources = [SOURCE_KEYS, SOURCE_TRIGGER, SOURCE_TRIGGER]; // rows 1 and 2 are triggers
  const refuses = (buf, why) => {
    assert.throws(() => decode(buf), TypeError, why);
  };

  // (a) No room for a count; and a count of zero — the degenerate spelling of
  // the section the compiler OMITS when nothing is aged.
  refuses(pacmBlob(sources, toutFrame(new Uint8Array([0, 0, 0]))), 'a payload too short');
  refuses(pacmBlob(sources, toutFrame(toutPayload([]))), 'a present-but-empty section');

  // (b) Count lies over ONE well-formed record — up, down, and the u32
  // extreme (the product never wraps into acceptance) — and a count that
  // under-reports two records.
  for (const count of [2, 0, 0xffffffff]) {
    const payload = counted(toutPayload([[1, 1]]), count);
    refuses(pacmBlob(sources, toutFrame(payload)), `count ${count} over one record`);
  }
  const under = counted(
    toutPayload([
      [1, 1],
      [2, 1],
    ]),
    1,
  );
  refuses(pacmBlob(sources, toutFrame(under)), 'a count under-reporting two records');

  // (c) The output byte: the default spelled as a record, and every ordinal
  // past `age`.
  for (const output of [0, 2, 0xff]) {
    refuses(pacmBlob(sources, toutFrame(toutPayload([[1, output]]))), `output ${output}`);
  }

  // (d) Each pad byte, alone.
  for (const pad of [5, 6, 7]) {
    const payload = toutPayload([[1, 1]]);
    payload[pad] = 1;
    refuses(pacmBlob(sources, toutFrame(payload)), `pad byte ${pad} set`);
  }

  // (e) The row: past the table and the u32 extreme; and a REAL row that is
  // not a trigger (row 0 is the keys row).
  for (const track of [3, 0xffffffff]) {
    refuses(pacmBlob(sources, toutFrame(toutPayload([[track, 1]]))), `track ${track}`);
  }
  refuses(pacmBlob(sources, toutFrame(toutPayload([[0, 1]]))), 'naming the keys row');

  // (f) Order — descending, and a duplicate — over rows that are both real
  // triggers.
  for (const records of [
    [
      [2, 1],
      [1, 1],
    ],
    [
      [1, 1],
      [1, 1],
    ],
  ]) {
    refuses(pacmBlob(sources, toutFrame(toutPayload(records))), 'not strictly ascending');
  }

  // (g) A duplicate 'TOUT'.
  const one = toutPayload([[1, 1]]);
  refuses(
    pacmBlob(sources, [
      { id: TOUT_ID, payload: one },
      { id: TOUT_ID, payload: one },
    ]),
    'a duplicate',
  );

  // (h) A tail frame cut inside its payload: the frame length says 12, fewer
  // remain — refused by the overrun check, a TypeError every time. A cut
  // inside the frame header is the generic walk's pre-existing class (any
  // throw); either way nothing decodes. Removing the WHOLE frame is not a
  // cut at all: the stream is self-delimiting, so that prefix is the valid
  // section-less blob.
  const whole = new Uint8Array(pacmBlob(sources, toutFrame(toutPayload([[1, 1]]))));
  const frameLen = 8 + 4 + TOUT_REC_LEN;
  for (let cut = 1; cut < frameLen; cut++) {
    const len = whole.length - cut;
    if (cut <= 4 + TOUT_REC_LEN) {
      assert.throws(() => decodeView(whole.buffer, 0, len), TypeError, `payload cut ${cut}`);
    } else {
      assert.throws(() => decodeView(whole.buffer, 0, len), `header cut ${cut}`);
    }
  }
  // …the section-less prefix decodes as the default, and so does the whole.
  const before = new Uint8Array(whole.buffer.slice(0, whole.length - frameLen));
  assert.equal(decode(before.buffer).tracks[1].output, 'packet');
  assert.equal(decode(whole.buffer).tracks[1].output, 'age');
});

// ---------------------------------------------------------------------------
// Part 2 — the frozen Tide packs through the real wasm executors
// ---------------------------------------------------------------------------

const compilerWasm = new WebAssembly.Module(
  readFileSync(fileURLToPath(new URL('../../../zig-out/bin/pacer.wasm', import.meta.url))),
);
const rtWasm = new WebAssembly.Module(
  readFileSync(fileURLToPath(new URL('../../../zig-out/bin/pacer-rt.wasm', import.meta.url))),
);
// The one inert import both drivers supply.
const IMPORTS = { env: { sjon_host_invoke_plugin: () => 0 } };

const frozen = (file) =>
  readFileSync(fileURLToPath(new URL(`../../../tools/testdata/pacb/${file}`, import.meta.url)));

const TIDE = {
  packet: {
    source: frozen('tide-packet.score.sjon'),
    pacb: frozen('tide-packet.pacb'),
    host: [{ name: 'jumpPacket', ncomp: 4 }],
  },
  phase: {
    source: frozen('tide-phase.score.sjon'),
    pacb: frozen('tide-phase.pacb'),
    host: [{ name: 'signal', ncomp: 1 }],
  },
  age: {
    source: frozen('tide-age.score.sjon'),
    pacb: frozen('tide-age.pacb'),
    host: [{ name: 'signal', ncomp: 1 }],
  },
};

const BEAT = 720720n / 4n; // a 4/4 quarter on the PPC tick grid
const f32 = new DataView(new ArrayBuffer(4));

/** The f32 bit pattern of a JS number — the wire's own width. */
const bits = (v) => {
  f32.setFloat32(0, v, true);
  return f32.getUint32(0, true);
};

/** A frame's shape: target, bus, arity, and every lane's bits. */
const shape = (frame) =>
  frame === null
    ? null
    : frame.map((e) => [e.targetId, e.registry, e.ncomp, ...Array.from(e.value, bits)]);

/** The raw 'PACW' bytes an executor writes at `tick` (null: nothing). */
function rawTicks(instance, tick) {
  const e = instance.exports;
  const evalTicks = e.drv_evalTicks ?? e.prt_evalTicks;
  const writesPtr = e.drv_writesPtr ?? e.prt_writesPtr;
  const len = evalTicks(tick);
  return len === 0 ? null : new Uint8Array(e.memory.buffer, writesPtr(), len).slice();
}

/** The compiler wasm over a frozen SOURCE (the text arm), plus its raw instance. */
async function textArm(pack) {
  const instance = await WebAssembly.instantiate(compilerWasm, IMPORTS);
  const driver = new Pacer(instance, [pack.host]);
  assert.equal(driver.reload(pack.source).ok, true);
  return { driver, instance };
}

/** The playback wasm over a frozen PACK (the binary arm), plus its raw instance. */
async function binaryArm(pack) {
  const instance = await WebAssembly.instantiate(rtWasm, IMPORTS);
  const driver = new PacerRt(instance, [pack.host]);
  assert.equal(driver.load(pack.pacb).ok, true);
  assert.equal(driver.status, 0);
  return { driver, instance };
}

// One tick before / on / after each onset (23b, 31b, 39b), the gaps between
// them, the hold tail past :dur 13bar, and a reverse seek back before the
// first onset — the write-omission window, re-entered cold.
const STRUCTURAL_TICKS = [
  0n,
  22n * BEAT,
  ...[23n, 31n, 39n].flatMap((b) => [b * BEAT - 1n, b * BEAT, b * BEAT + 1n]),
  26n * BEAT,
  33n * BEAT,
  40n * BEAT,
  45n * BEAT,
  60n * BEAT,
  22n * BEAT,
  // Off-grid: never a multiple of a beat, of a 16th, or of the frame grid.
  23n * BEAT + 12345n,
  31n * BEAT - 12345n,
  39n * BEAT + BEAT / 2n,
  47n * BEAT + BEAT / 1000n,
];
// A dense stride with a period that shares no factor with the grid, so no
// sample lands on a beat by construction.
const DENSE_TICKS = [];
for (let t = 0n; t <= 60n * BEAT; t += 9973n) DENSE_TICKS.push(t);
const TICKS = [...new Set([...STRUCTURAL_TICKS, ...DENSE_TICKS])];

test('text ≡ packed ≡ raw PACW, bit for bit, for the three frozen Tide packs', async () => {
  for (const [name, pack] of Object.entries(TIDE)) {
    const text = await textArm(pack);
    const binary = await binaryArm(pack);
    for (const tick of TICKS) {
      const why = `${name} @ ${tick}`;
      // The JS-visible frames agree in shape and in every lane's bits.
      assert.deepEqual(
        shape(binary.driver.evalTicks(tick)),
        shape(text.driver.evalTicks(tick)),
        why,
      );
      // …and so do the raw 'PACW' bytes they were decoded from.
      const textBytes = rawTicks(text.instance, tick);
      assert.deepEqual(rawTicks(binary.instance, tick), textBytes, why);
      // Repeated evaluation is pure: the same tick gives the same bytes again.
      assert.deepEqual(rawTicks(text.instance, tick), textBytes, `${why} (again)`);
    }
  }
});

test('the scalar age IS the packet’s fourth component, bit for bit, on every sampled tick', async () => {
  const packet = (await binaryArm(TIDE.packet)).driver;
  const age = (await ageArms()).rt.driver;
  for (const tick of TICKS) {
    const packetFrame = packet.evalTicks(tick);
    const ageFrame = age.evalTicks(tick);
    // Before the first onset (and after a reverse seek back there) the
    // trigger's write is omitted in BOTH spellings; from 23b on both write.
    const writes = tick >= 23n * BEAT ? 2 : 1;
    assert.equal(packetFrame.length, writes, `packet frame count @ ${tick}`);
    assert.equal(ageFrame.length, writes, `age frame count @ ${tick}`);
    assert.equal(packetFrame[0].ncomp, 4);
    assert.equal(ageFrame[0].ncomp, 1);
    // The idle writers agree on the age lane: the packet's vec4 is
    // [0 -1 0 -1], so its fourth lane is the scalar's own −1…
    assert.equal(bits(packetFrame[0].value[3]), bits(ageFrame[0].value[0]), `idle @ ${tick}`);
    if (writes === 1) continue;
    // …and so do the triggers, on every tick: one lane against the fourth.
    assert.equal(packetFrame[1].ncomp, 4);
    assert.equal(ageFrame[1].ncomp, 1);
    assert.equal(bits(ageFrame[1].value[0]), bits(packetFrame[1].value[3]), `age @ ${tick}`);
  }
});

/** Every executor of the accepted score, loaded once: text, playback, raw. */
async function ageArms() {
  const text = await textArm(TIDE.age);
  const rt = await binaryArm(TIDE.age);
  return { text, rt };
}

test('the scalar age reads the expected values at the structural ticks, cold or warm', async () => {
  const { rt } = await ageArms();
  const triggerAt = (tick) => {
    const frame = rt.driver.evalTicks(tick);
    assert.equal(bits(frame[0].value[0]), bits(-1), `idle writer @ ${tick}`);
    return frame.length === 2 ? frame[1] : null;
  };
  const ageAt = (tick) => triggerAt(tick)?.value[0];

  // Before the first onset of a traversal the write is omitted — only the
  // idle writer's −1 is on the wire, at 0 and after a reverse seek alike.
  for (const tick of [0n, 22n * BEAT, 23n * BEAT - 1n, 22n * BEAT]) {
    // (the last is the reverse seek: back before the first onset, cold)
    assert.equal(triggerAt(tick), null, `omitted @ ${tick}`);
  }
  // On each onset the age is 0; between, whole beats since the latest one.
  assert.equal(ageAt(23n * BEAT), 0);
  assert.equal(ageAt(24n * BEAT), 1);
  assert.equal(ageAt(26n * BEAT), 3);
  assert.equal(ageAt(31n * BEAT), 0);
  assert.equal(ageAt(33n * BEAT), 2);
  assert.equal(ageAt(39n * BEAT), 0);
  assert.equal(ageAt(40n * BEAT), 1);
  assert.equal(ageAt(48n * BEAT), 9);
  // Off-grid onsets measure from their own tick, in musical beats: one tick
  // past an onset is 1/180180 of a beat, narrowed once to f32.
  assert.equal(bits(ageAt(23n * BEAT + 1n)), bits(Math.fround(1 / 180180)));
  assert.equal(ageAt(23n * BEAT + BEAT / 2n), 0.5);
  // …never from phase or wall seconds: the score changes tempo at 4bar, yet
  // 2 beats after the 39b onset read 2 under either tempo.
  assert.equal(ageAt(41n * BEAT), 2);
  // Purity: the answers do not depend on the order the ticks are asked in.
  const warm = new Map(TICKS.map((tick) => [tick, shape(rt.driver.evalTicks(tick))]));
  const shuffled = TICKS.toReversed();
  for (const tick of shuffled) {
    assert.deepEqual(shape(rt.driver.evalTicks(tick)), warm.get(tick), `shuffled @ ${tick}`);
  }
});

test('meta reports the output on the trigger row through both wasm runtimes', async () => {
  for (const [name, pack] of Object.entries(TIDE)) {
    const want = name === 'age' ? 'age' : 'packet';
    const text = await textArm(pack);
    const binary = await binaryArm(pack);
    for (const meta of [text.driver.meta, binary.driver.meta]) {
      assert.deepEqual(
        meta.tracks.map((t) => [t.source, t.output]),
        [
          ['keys', null],
          ['trigger', want],
        ],
        `${name}: ${meta === text.driver.meta ? 'text' : 'packed'}`,
      );
    }
  }
});

test('the arity rule and the unknown mode are located diagnostics through the JS surface', async () => {
  const score = (ncomp, output) => {
    const idle = ncomp === 1 ? '-1' : '[0 -1 0 -1]';
    return `(transport :bpm 120)
(track :target wide
  (key :at 0b :value ${idle} :ease hold))
(trigger :target wide :at [23b] ${output})`;
  };
  const wide = [[{ name: 'wide', ncomp: 4 }]];
  const scalar = [[{ name: 'wide', ncomp: 1 }]];
  const only = (driver, source) => {
    assert.equal(driver.ok, false);
    assert.equal(driver.diagnostics.length, 1);
    const [diag] = driver.diagnostics;
    return [diag, source.slice(diag.start, diag.end)];
  };

  // `:output age` on a four-lane target: one pacer diagnostic, located on
  // the VALUE.
  const [arity, aritySpan] = only(
    await Pacer.load(compilerWasm, score(4, ':output age'), { registries: wide }),
    score(4, ':output age'),
  );
  assert.equal(arity.source, 'pacer');
  assert.equal(aritySpan, 'age');
  assert.match(arity.message, /writes one lane/);

  // The same trigger as a packet IS legal on the wide target, and the age
  // one on a scalar: the rule is about the pairing, not the target.
  assert.equal(
    (await Pacer.load(compilerWasm, score(4, ':output packet'), { registries: wide })).ok,
    true,
  );
  const aged = await Pacer.load(compilerWasm, score(1, ':output age'), { registries: scalar });
  assert.equal(aged.ok, true);
  assert.equal(aged.meta.tracks[1].output, 'age');

  // An unknown mode, a malformed one, and a bare keyword are each ONE
  // schema (SJON) diagnostic, located on the offending token.
  for (const [output, span] of [
    [':output foo', 'foo'],
    [':output 3', '3'],
    [':output', ':output'],
  ]) {
    const [diag, got] = only(
      await Pacer.load(compilerWasm, score(1, output), { registries: scalar }),
      score(1, output),
    );
    assert.equal(diag.source, 'sjon', output);
    assert.equal(got, span, output);
  }
});
