// End-to-end smoke test for the real VIRTUSIM server process (REST + WebSocket).
// Requires Node >= 22 (global fetch + WebSocket). Usage:
//   node tests/e2e/smoke.mjs [path\to\virtusim_server.exe]
//   node tests/e2e/smoke.mjs --url http://127.0.0.1:18080
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const urlFlagIdx = process.argv.indexOf('--url');
const externalUrl = urlFlagIdx !== -1 ? process.argv[urlFlagIdx + 1] : null;
const exe = !externalUrl ? (process.argv[2] ?? path.join(root, 'build', 'backend', 'Debug', 'virtusim_server.exe')) : null;
const PORT = 18181;
const BASE = externalUrl ? externalUrl.replace(/\/$/, '') : `http://127.0.0.1:${PORT}`;
const WS_URL = BASE.replace(/^http/, 'ws') + '/ws';

if (exe && !existsSync(exe)) {
  console.error(`server binary not found: ${exe}`);
  process.exit(2);
}

let failures = 0;
let passed = 0;
const check = (cond, label) => {
  console.log(`${cond ? '  PASS' : '  FAIL'}  ${label}`);
  if (cond) passed++;
  else failures++;
};

const server = exe ? spawn(exe, ['--port', String(PORT), '--no-db', '--seed', '42'], { stdio: ['ignore', 'pipe', 'pipe'] }) : null;
if (server) server.stderr.on('data', () => {});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function req(method, p, body) {
  const res = await fetch(BASE + p, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: await res.json() };
}

try {
  // Wait for the server to accept connections.
  let up = false;
  for (let i = 0; i < 50 && !up; i++) {
    try {
      up = (await fetch(`${BASE}/api/v1/health`)).ok;
    } catch {
      await sleep(100);
    }
  }
  check(up, 'server starts and /health responds');
  if (externalUrl) {
    await req('POST', '/api/v1/simulation/reset', { seed: 42 });
  }

  const health = await req('GET', '/api/v1/health');
  check(health.json.simulated === true && health.json.protocol === 1, 'health declares simulated protocol v1');

  // Open WebSocket and collect messages.
  const ws = new WebSocket(WS_URL);
  const msgs = [];
  ws.onmessage = (m) => msgs.push(JSON.parse(m.data));
  await new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = rej;
  });
  await sleep(150);
  check(msgs[0]?.type === 'hello' && msgs[1]?.type === 'snapshot', 'WS sends hello then snapshot on connect');

  // Vertical slice over real HTTP (original 14 checks preserved).
  const h = await req('POST', '/api/v1/hosts', { name: 'host-a', ramMiB: 16384 });
  check(h.status === 201 && h.json.host.cores.length === 4, 'POST /hosts -> 201 with 4 cores');
  const v = await req('POST', '/api/v1/vms', { name: 'web-01', hostId: 1, vcpus: 2, ramMiB: 2048 });
  check(v.status === 201 && v.json.vm.vcpus.length === 2, 'POST /vms -> 201 with 2 vCPUs');
  const w = await req('POST', '/api/v1/workloads', { vmId: 1, name: 'compile', burstTicks: 3 });
  check(w.status === 201 && w.json.workload.state === 'pending', 'POST /workloads -> 201 pending');
  const s = await req('POST', '/api/v1/simulation/step', { ticks: 1 });
  check(s.status === 200 && s.json.state.clock.tick === 1, 'POST /simulation/step advances to tick 1');
  check(s.json.state.hosts[0].cores[0].state === 'executing' && s.json.state.hosts[0].cores[0].vcpuId === 1, 'core0 executing vcpu 1');

  await sleep(200);
  const events = msgs.filter((m) => m.type === 'event').map((m) => m.event);
  const seqs = events.map((e) => e.seq);
  check(seqs.length >= 8 && seqs.every((q, i) => i === 0 || q === seqs[i - 1] + 1), `WS events contiguous (seq ${seqs[0]}..${seqs.at(-1)})`);
  check(events.some((e) => e.type === 'VCPU_DISPATCHED' && e.coreId === 1), 'WS delivered VCPU_DISPATCHED for core 1');
  check(msgs.at(-1)?.type === 'snapshot' && msgs.at(-1).state.lastSeq === seqs.at(-1), 'final WS snapshot lastSeq matches last event');

  // Backfill + error paths.
  const page = await req('GET', '/api/v1/events?since=4');
  check(page.status === 200 && page.json.events[0].seq === 5, 'GET /events?since=4 backfills from seq 5');
  const bad = await req('POST', '/api/v1/vms', { name: 'x', hostId: 9, vcpus: 2, ramMiB: 512 });
  check(bad.status === 404 && bad.json.error.code === 'NOT_FOUND', 'unknown host -> 404 NOT_FOUND');
  const nf = await req('GET', '/api/v1/nope');
  check(nf.status === 404 && nf.json.error.code === 'ROUTE_NOT_FOUND', 'unknown route -> structured 404');

  // WS client messages.
  msgs.length = 0;
  ws.send(JSON.stringify({ type: 'ping', nonce: 9 }));
  ws.send(JSON.stringify({ type: 'resync' }));
  await sleep(150);
  check(msgs.some((m) => m.type === 'pong' && m.nonce === 9), 'WS ping -> pong');
  check(msgs.some((m) => m.type === 'snapshot'), 'WS resync -> snapshot');

  // Determinism across a reset with the same seed.
  const digestA = (await req('POST', '/api/v1/simulation/step', { ticks: 5 })).json.state.digest;
  await req('POST', '/api/v1/simulation/reset', { seed: 42 });
  await req('POST', '/api/v1/hosts', { name: 'host-a', ramMiB: 16384 });
  await req('POST', '/api/v1/vms', { name: 'web-01', hostId: 1, vcpus: 2, ramMiB: 2048 });
  await req('POST', '/api/v1/workloads', { vmId: 1, name: 'compile', burstTicks: 3 });
  await req('POST', '/api/v1/simulation/step', { ticks: 1 });
  const digestB = (await req('POST', '/api/v1/simulation/step', { ticks: 5 })).json.state.digest;
  check(digestA === digestB, `replay after reset gives identical digest (${digestA})`);

  // ---- Step 2 Extended Checks ----------------------------------------------
  // Dynamic vCPU creation + configuration
  const addVc = await req('POST', '/api/v1/vms/1/vcpus', { priority: 2, weight: 200 });
  check(addVc.status === 201 && addVc.json.vcpu.index === 2, 'POST /vms/1/vcpus adds vcpu2');
  const cfgVc = await req('POST', '/api/v1/vcpus/3/config', { priority: 1, weight: 250, affinityCores: [1, 2] });
  check(cfgVc.status === 200 && cfgVc.json.vcpu.weight === 250, 'POST /vcpus/3/config updates priority/weight/affinity');

  // Seeded batch workload generation
  const gen = await req('POST', '/api/v1/workloads/generate', { vmId: 1, count: 4, minBurstTicks: 2, maxBurstTicks: 5 });
  check(gen.status === 201 && gen.json.workloads.length === 4, 'POST /workloads/generate creates 4 seeded workloads');

  // Scheduler configuration (all 6 policies including SRTF)
  for (const alg of ['FCFS', 'RoundRobin', 'Priority', 'SJF', 'SRTF', 'WeightedFair']) {
    const sc = await req('POST', '/api/v1/scheduler/config', { algorithm: alg, quantumTicks: 2, preemptive: true });
    check(sc.status === 200 && sc.json.schedulerConfig.algorithm === alg, `POST /scheduler/config sets ${alg}`);
  }

  // Simulation lifecycle control + stepping
  check((await req('POST', '/api/v1/simulation/control', { action: 'start' })).status === 200, 'POST /simulation/control start');
  await req('POST', '/api/v1/simulation/step', { ticks: 10 });
  check((await req('POST', '/api/v1/simulation/control', { action: 'pause' })).status === 200, 'POST /simulation/control pause');
  check((await req('POST', '/api/v1/simulation/control', { action: 'resume' })).status === 200, 'POST /simulation/control resume');

  // Timeline & metrics endpoints
  const tl = await req('GET', '/api/v1/timeline');
  check(tl.status === 200 && Array.isArray(tl.json.timeline) && tl.json.timeline.length > 0, 'GET /timeline returns core intervals');
  const met = await req('GET', '/api/v1/metrics');
  check(met.status === 200 && met.json.simulated === true && met.json.completedWorkloads >= 1, 'GET /metrics returns engine metrics');

  // SQLite experiment save / list / get / compare / delete
  const saved = await req('POST', '/api/v1/experiments', { name: 'e2e-wfq-exp' });
  check(saved.status === 201 && saved.json.experiment.name === 'e2e-wfq-exp', 'POST /experiments saves experiment');
  const expId = saved.json.experiment.id;
  const list = await req('GET', '/api/v1/experiments');
  check(list.status === 200 && list.json.experiments.some((e) => e.id === expId), 'GET /experiments lists saved experiment');
  const loaded = await req('GET', `/api/v1/experiments/${expId}`);
  check(loaded.status === 200 && loaded.json.experiment.id === expId, 'GET /experiments/:id loads full experiment');

  const cmp = await req('POST', '/api/v1/experiments/compare', { ticks: 25, quantumTicks: 2, saveToDb: false });
  check(cmp.status === 200 && cmp.json.runs.length === 6, 'POST /experiments/compare runs all 6 algorithms deterministically');

  const del = await req('DELETE', `/api/v1/experiments/${expId}`);
  check(del.status === 200 && del.json.deletedExperimentId === expId, 'DELETE /experiments/:id removes experiment');

  // ---- 11-Domain Extended Checks (CPU Hyp / Memory / Paging / Migration / Storage / Network / Security) ----
  check((await req('POST', '/api/v1/cpu/hypervisor', { hypervisorType: 'type1', mode: 'hardware_assisted', instruction: 'CPUID' })).status === 200, 'POST /cpu/hypervisor sets Type-1 + VT-x');
  check((await req('POST', '/api/v1/vms/1/snapshot', { label: 'e2e-snap' })).status === 201, 'POST /vms/1/snapshot captures VM snapshot');
  check((await req('POST', '/api/v1/memory/experiment', { experimentId: 'huge_pages_vs_4kb', saveToDb: false })).status === 200, 'POST /memory/experiment huge_pages_vs_4kb');
  const pgCmp = await req('POST', '/api/v1/paging/compare', { vmId: 1, sequence: [1, 2, 3, 4, 1, 2, 5] });
  check(pgCmp.status === 200 && pgCmp.json.report.runs.length === 4, 'POST /paging/compare benchmarks 4 replacement policies');
  check((await req('POST', '/api/v1/paging/ksm')).status === 200, 'POST /paging/ksm deduplicates frames');

  check((await req('POST', '/api/v1/hosts', { name: 'host-b', ramMiB: 16384 })).status === 201, 'POST /hosts adds host-b');
  const stIo = await req('POST', '/api/v1/storage/io', { diskId: 1, write: true, sizeKiB: 16, batchOps: 4 });
  check(stIo.status === 200 && stIo.json.ioRecord.ioPath === 'VIRTIO_VRING_DMA', 'POST /storage/io dispatches Virtio DMA');
  const netPkt = await req('POST', '/api/v1/network/packets', { sourceNicId: 1, destNicId: 3, packetBytes: 1500 });
  check(netPkt.status === 200 && netPkt.json.packet.dropReason === 'VLAN_ISOLATION_MISMATCH', 'POST /network/packets enforces VLAN isolation');

  const rec = await req('GET', '/api/v1/migration/recommend?vmId=1');
  check(rec.status === 200 && rec.json.candidates.length === 1 && rec.json.candidates[0].eligible, 'GET /migration/recommend scores host-b');
  const mig = await req('POST', '/api/v1/migration/start', { vmId: 1, sourceHostId: 1, destHostId: 2, mode: 'POST_COPY', runToCompletion: true });
  check(mig.status === 200 && mig.json.session.state === 'COMPLETED', 'POST /migration/start POST_COPY completes & syncs boundaries');
  const secDeny = await req('POST', '/api/v1/security/access', { sourceVmId: 1, targetVmId: 2, resourceType: 'STORAGE_ACCESS', requestedValue: 1, operation: 'RAW_READ' });
  check(secDeny.status === 200 && secDeny.json.result.allowed === false, 'POST /security/access denies cross-VM STORAGE_ACCESS');

  ws.close();
} catch (err) {
  console.error(err);
  failures++;
} finally {
  if (server) server.kill();
}

console.log(failures === 0 ? `\nE2E SMOKE: ALL ${passed} CHECKS PASSED` : `\nE2E SMOKE: ${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
