import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const path = name => fileURLToPath(new URL(name, import.meta.url));
const cli = process.env.PACER || path('../../zig-out/bin/pacer');
const candidate = process.argv.includes('--age');
const dir = mkdtempSync(join(tmpdir(), 'tide-pacer-'));
function run(command, ...args) {
  return execFileSync(cli, [command, ...args], { encoding: 'utf8', maxBuffer: 8 << 20 });
}
function sample(name, target) {
  const args = [path(name + '.sjon'), '--target', target];
  const output = join(dir, name + '.pacb');
  run('check', ...args);
  run('pack', ...args, '--out', output);
  assert.ok(statSync(output).size > 0);
  const frames = JSON.parse(run('eval', ...args, '--from', '0', '--to', '21', '--fps', '100')).frames;
  assert.equal(frames.length, 2101);
  const reversed = JSON.parse(run('eval', ...args, '--at', '18', '--at', '10', '--at', '18')).frames;
  assert.deepEqual(reversed, [frames[1800], frames[1000], frames[1800]]);
  return frames;
}
try {
  const packets = sample('packet', 'jumpPacket:4');
  const phases = sample('phase', 'signal:1');
  const ages = candidate && sample('proposed', 'signal:1');
  const onsets = [23, 31, 39].map(beat => beat * 180180);
  for (const [i, frame] of packets.entries()) {
    const tick = i <= 800 ? i * 36036 / 10 : 16 * 180180 + (i - 800) * 83 * 180180 / 3000;
    assert.ok(Math.abs(frame.tick - tick) <= 1, 'conductor at sample ' + i);
    const last = onsets.filter(x => x <= frame.tick).at(-1);
    const writes = last === undefined ? 1 : 2;
    const packet = frame.writes.at(-1).value;
    assert.deepEqual(frame.writes[0].value, [0, -1, 0, -1]);
    assert.equal(frame.writes.length, writes);
    const age = last === undefined ? -1 : (frame.tick - last) / 180180;
    assert.ok(Math.abs(packet[3] - age) < 0.000005, 'age at sample ' + i);
    for (const [rows, component] of candidate ? [[phases, 0], [ages, 3]] : [[phases, 0]]) {
      const row = rows[i];
      assert.equal(row.tick, frame.tick);
      assert.equal(row.writes.length, writes);
      assert.deepEqual(row.writes[0].value, [-1]);
      if (writes === 2) assert.deepEqual(row.writes[1].value, [packet[component]]);
    }
  }
  console.log('PASS 2101 samples, reverse seek and pack', candidate ? 'including scalar age' : 'for packet and legacy phase');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
