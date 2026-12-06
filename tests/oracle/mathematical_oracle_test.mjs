// Independent Mathematical Oracle Verification Suite for VIRTUSIM C++ Engine
// Usage: node tests/oracle/mathematical_oracle_test.mjs [--url http://127.0.0.1:18080]
// Zero dependency on internal C++ code: validates returned metrics against analytical queueing/paging/memory/migration formulas.

const urlIdx = process.argv.indexOf('--url');
const BASE = (urlIdx !== -1 ? process.argv[urlIdx + 1] : 'http://127.0.0.1:18080').replace(/\/$/, '');

let passed = 0;
let failed = 0;

function check(cond, name, detail = '') {
  if (cond) {
    console.log(`  PASS  ${name}`);
    passed++;
  } else {
    console.error(`  FAIL  ${name}${detail ? ` :: ${detail}` : ''}`);
    failed++;
  }
}

function approxEq(a, b, eps = 1e-4) {
  return Math.abs(a - b) <= eps;
}

async function req(method, p, body) {
  const res = await fetch(BASE + p, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const txt = await res.text();
  let json = null;
  try {
    json = txt ? JSON.parse(txt) : null;
  } catch {
    json = { raw: txt };
  }
  return { status: res.status, json };
}

function fifoOracle(trace, capacity) {
  const frames = [];
  let faults = 0;
  for (const p of trace) {
    if (!frames.includes(p)) {
      faults++;
      if (frames.length >= capacity) frames.shift();
      frames.push(p);
    }
  }
  return faults;
}

function lruOracle(trace, capacity) {
  const recent = [];
  let faults = 0;
  for (const p of trace) {
    const idx = recent.indexOf(p);
    if (idx !== -1) {
      recent.splice(idx, 1);
      recent.push(p);
    } else {
      faults++;
      if (recent.length >= capacity) recent.shift();
      recent.push(p);
    }
  }
  return faults;
}

function optOracle(trace, capacity) {
  const frames = [];
  let faults = 0;
  for (let i = 0; i < trace.length; i++) {
    const p = trace[i];
    if (frames.includes(p)) continue;
    faults++;
    if (frames.length < capacity) {
      frames.push(p);
      continue;
    }
    let victimIdx = 0;
    let farthest = -1;
    for (let f = 0; f < frames.length; f++) {
      const nextUse = trace.indexOf(frames[f], i + 1);
      if (nextUse === -1) {
        victimIdx = f;
        break;
      }
      if (nextUse > farthest) {
        farthest = nextUse;
        victimIdx = f;
      }
    }
    frames[victimIdx] = p;
  }
  return faults;
}

async function runOracles() {
  console.log(`\n=== VIRTUSIM Independent Mathematical Oracle Suite (${BASE}) ===\n`);

  // 1. CPU Scheduling Analytical Oracles (Single-core single-vCPU deterministic queueing)
  {
    // FCFS Oracle: bursts [6, 2, 4] arriving at t=0 -> completions [6, 8, 12], waits [0, 6, 8], turnarounds [6, 8, 12]
    await req('POST', '/api/v1/simulation/reset', { seed: 42 });
    await req('POST', '/api/v1/hosts', { name: 'oracle-h1', ramMiB: 8192, cores: 1 });
    await req('POST', '/api/v1/vms', { name: 'oracle-vm1', hostId: 1, vcpus: 1, ramMiB: 2048, startImmediately: true });
    await req('POST', '/api/v1/scheduler/config', { algorithm: 'FCFS', contextSwitchOverheadTicks: 0 });
    await req('POST', '/api/v1/workloads', { vmId: 1, name: 'j1', burstTicks: 6, arrivalTick: 0, priority: 1 });
    await req('POST', '/api/v1/workloads', { vmId: 1, name: 'j2', burstTicks: 2, arrivalTick: 0, priority: 1 });
    await req('POST', '/api/v1/workloads', { vmId: 1, name: 'j3', burstTicks: 4, arrivalTick: 0, priority: 1 });
    const s = (await req('POST', '/api/v1/simulation/step', { ticks: 12 })).json.state;
    check(approxEq(s.metrics.avgWaitingTicks, (0 + 6 + 8) / 3), 'Oracle-FCFS: avgWaitingTicks == 4.6667', `got ${s.metrics.avgWaitingTicks}`);
    check(approxEq(s.metrics.avgTurnaroundTicks, (6 + 8 + 12) / 3), 'Oracle-FCFS: avgTurnaroundTicks == 8.6667', `got ${s.metrics.avgTurnaroundTicks}`);
    check(approxEq(s.metrics.totalUtilizationPct, 100.0, 0.01), 'Oracle-FCFS: 100% core utilization', `got ${s.metrics.totalUtilizationPct}`);

    // SJF Oracle: same jobs [6, 2, 4] at t=0 -> runs [2, 4, 6] -> waits [0, 2, 6], turnarounds [2, 6, 12]
    await req('POST', '/api/v1/simulation/reset', { seed: 42 });
    await req('POST', '/api/v1/hosts', { name: 'oracle-h1', ramMiB: 8192, cores: 1 });
    await req('POST', '/api/v1/vms', { name: 'oracle-vm1', hostId: 1, vcpus: 1, ramMiB: 2048, startImmediately: true });
    await req('POST', '/api/v1/scheduler/config', { algorithm: 'SJF', contextSwitchOverheadTicks: 0 });
    await req('POST', '/api/v1/workloads', { vmId: 1, name: 'j1', burstTicks: 6, arrivalTick: 0, priority: 1 });
    await req('POST', '/api/v1/workloads', { vmId: 1, name: 'j2', burstTicks: 2, arrivalTick: 0, priority: 1 });
    await req('POST', '/api/v1/workloads', { vmId: 1, name: 'j3', burstTicks: 4, arrivalTick: 0, priority: 1 });
    const sjf = (await req('POST', '/api/v1/simulation/step', { ticks: 12 })).json.state;
    check(approxEq(sjf.metrics.avgWaitingTicks, (0 + 2 + 6) / 3), 'Oracle-SJF: avgWaitingTicks == 2.6667 (optimal non-preemptive)', `got ${sjf.metrics.avgWaitingTicks}`);
    check(approxEq(sjf.metrics.avgTurnaroundTicks, (2 + 6 + 12) / 3), 'Oracle-SJF: avgTurnaroundTicks == 6.6667', `got ${sjf.metrics.avgTurnaroundTicks}`);

    // Conservation laws across all 6 algorithms on contention-lab
    await req('POST', '/api/v1/simulation/preset', { preset: 'contention-lab', seed: 99 });
    const cmp = (await req('POST', '/api/v1/experiments/compare', { ticks: 60, quantumTicks: 2, contextSwitchOverheadTicks: 1, seed: 99, saveToDb: false })).json;
    let allConserved = true;
    for (const run of cmp.runs) {
      for (const w of run.workloads) {
        if (w.state === 'completed') {
          const tt = w.completionTick - w.arrivalTick;
          if (w.turnaroundTicks !== tt) allConserved = false;
        }
      }
      if (run.metrics.completedWorkloads < 1) allConserved = false;
    }
    check(cmp.runs.length === 6 && allConserved, 'Oracle-CPU-6Algo: turnaround = completion - arrival conserved across all 6 schedulers');
  }

  // 2. Memory & EPT Translation Oracle
  {
    await req('POST', '/api/v1/simulation/preset', { preset: 'default-lab', seed: 42 });
    await req('POST', '/api/v1/memory/config', { reset: true });
    await req('POST', '/api/v1/memory/config', {
      addressBits: 48,
      pageSizeBytes: 4096,
      pageTableLevels: 4,
      tlbCapacity: 2,
      tlbHitLatencyNs: 2,
      pageWalkLevelLatencyNs: 15,
      pageFaultPenaltyNs: 500,
      autoAllocateOnFault: false,
    });
    await req('POST', '/api/v1/memory/map', {
      vmId: 1, vpn: 10, gpfn: 10, hpfn: 100,
      guestValid: true, eptValid: true, read: true, write: true, execute: false,
      eptRead: true, eptWrite: false, eptExecute: false,
    });
    const a1 = (await req('POST', '/api/v1/memory/translate', { vmId: 1, gva: 10 * 4096 + 16, accessType: 'READ' })).json;
    const a2 = (await req('POST', '/api/v1/memory/translate', { vmId: 1, gva: 10 * 4096 + 32, accessType: 'READ' })).json;
    const a3 = (await req('POST', '/api/v1/memory/translate', { vmId: 1, gva: 10 * 4096 + 48, accessType: 'WRITE' })).json;
    check(a1.translation.tlbHit === false && a1.translation.pageFault === false, 'Oracle-MMU: Cold translation misses TLB cleanly');
    check(a2.translation.tlbHit === true && a2.translation.latencyNs === 3, 'Oracle-MMU: Warm translation hits TLB (2 ns TLB + 1 ns HPA compose = 3 ns)', `got ${a2.translation.latencyNs}`);
    check(a3.translation.eptViolation === true, 'Oracle-MMU: EPT write violation caught when eptWrite=false');
    const mm = a3.memory.metrics;
    check(mm.totalAccesses === mm.tlbHits + mm.tlbMisses && approxEq(mm.tlbHitRatio, mm.tlbHits / mm.totalAccesses),
      'Oracle-MMU: totalAccesses == tlbHits + tlbMisses & exact hitRatio');
  }

  // 3. Paging Replacement Oracles & Belady's Anomaly (on clean unseeded VM 3)
  {
    const beladyTrace = [1, 2, 3, 4, 1, 2, 5, 1, 2, 3, 4, 5];
    const expFifo3 = fifoOracle(beladyTrace, 3);
    const expFifo4 = fifoOracle(beladyTrace, 4);
    const expLru4 = lruOracle(beladyTrace, 4);
    const expOpt4 = optOracle(beladyTrace, 4);

    await req('POST', '/api/v1/paging/config', { reset: true });
    await req('POST', '/api/v1/paging/config', { frameCount: 3, algorithm: 'FIFO' });
    await req('POST', '/api/v1/paging/quota', { vmId: 3, maxFrames: 3 });
    const p3 = (await req('POST', '/api/v1/paging/trace', { vmId: 3, sequence: beladyTrace })).json;

    await req('POST', '/api/v1/paging/config', { reset: true });
    await req('POST', '/api/v1/paging/config', { frameCount: 4, algorithm: 'FIFO' });
    await req('POST', '/api/v1/paging/quota', { vmId: 3, maxFrames: 4 });
    const p4 = (await req('POST', '/api/v1/paging/trace', { vmId: 3, sequence: beladyTrace })).json;

    await req('POST', '/api/v1/paging/config', { reset: true });
    await req('POST', '/api/v1/paging/config', { frameCount: 4, algorithm: 'OPT' });
    await req('POST', '/api/v1/paging/quota', { vmId: 3, maxFrames: 4 });
    const cmp = (await req('POST', '/api/v1/paging/compare', { vmId: 3, sequence: beladyTrace })).json;

    const engFifo3 = p3.paging.metrics.pageFaults;
    const engFifo4 = p4.paging.metrics.pageFaults;
    check(engFifo3 === expFifo3 && expFifo3 === 9, `Oracle-Paging-Belady: FIFO(3 frames) == ${expFifo3} faults`, `got ${engFifo3}`);
    check(engFifo4 === expFifo4 && expFifo4 === 10 && engFifo4 > engFifo3,
      `Oracle-Paging-Belady: FIFO(4 frames) == ${expFifo4} faults (> ${engFifo3}, anomaly reproduced)`, `got ${engFifo4}`);
    const optRun = cmp.report.runs.find((r) => r.algorithm === 'OPT');
    const lruRun = cmp.report.runs.find((r) => r.algorithm === 'LRU');
    check(optRun?.pageFaults === expOpt4 && lruRun?.pageFaults === expLru4,
      `Oracle-Paging-OPT/LRU: OPT=${expOpt4}, LRU=${expLru4} exact match`,
      `got Opt=${optRun?.pageFaults} LRU=${lruRun?.pageFaults}`);
  }

  // 4. Live VM Migration Conservation Oracle
  {
    await req('POST', '/api/v1/simulation/preset', { preset: 'default-lab', seed: 42 });
    const pre = await req('POST', '/api/v1/migration/start', {
      vmId: 1,
      destHostId: 2,
      mode: 'LIVE_PRECOPY',
      bandwidthMiBPerSec: 1200,
      dirtyPageRateMiBPerSec: 150,
      stopAndCopyThresholdMiB: 200,
      runToCompletion: false,
      saveToDb: false,
    });
    check(pre.status === 200, 'Oracle-Migration: LIVE_PRECOPY session initialized cleanly', JSON.stringify(pre.json));
    const stepped = await req('POST', '/api/v1/migration/step', { steps: 30 });
    const sess = stepped.json.session;
    const hosts = stepped.json.state.hosts;
    const vm1 = stepped.json.state.vms.find((v) => v.id === 1);
    const sumAlloc = hosts.reduce((acc, h) => acc + h.allocatedRamMiB, 0);
    const expectedVmRam = stepped.json.state.vms.reduce((acc, v) => acc + v.ramMiB, 0);
    check(sess.state === 'COMPLETED' && vm1.hostId === 2, 'Oracle-Migration: LIVE_PRECOPY converges and switches VM ownership to host 2', JSON.stringify(sess));
    check(sumAlloc === expectedVmRam, 'Oracle-Migration: Cluster allocated RAM conserved without double-counting', `sum=${sumAlloc} exp=${expectedVmRam}`);
  }

  // 5. Storage I/O & Network VLAN Oracles
  {
    const st1 = await req('POST', '/api/v1/storage/io', { diskId: 1, write: true, sizeKiB: 64, sequential: false });
    check(st1.status === 200 && st1.json.ioRecord.latencyUs > 0 && st1.json.ioRecord.iops > 0,
      'Oracle-Storage: Non-zero realistic I/O latency & IOPS accounting', JSON.stringify(st1.json));

    await req('POST', '/api/v1/network/reset');
    const sw = await req('POST', '/api/v1/network/switches', {
      name: 'vsw-oracle',
      hostId: 1,
      vlanIsolationEnabled: true,
      linkBandwidthMbps: 1000,
    });
    const switchId = sw.json.switchId;
    const n1 = await req('POST', '/api/v1/network/vnics', { name: 'eth-o1', vmId: 1, hostId: 1, switchId, vlanId: 100 });
    const n2 = await req('POST', '/api/v1/network/vnics', { name: 'eth-o2', vmId: 2, hostId: 1, switchId, vlanId: 200 });
    const pkt = await req('POST', '/api/v1/network/packets', { sourceNicId: n1.json.nicId, destNicId: n2.json.nicId, packetBytes: 512 });
    check(pkt.status === 200 && pkt.json.packet.delivered === false && /vlan/i.test(pkt.json.packet.dropReason || ''),
      'Oracle-Network: 802.1Q VLAN isolation drops cross-VLAN frame', JSON.stringify(pkt.json));
  }

  // 6. Security Boundary & Quota Oracle
  {
    await req('POST', '/api/v1/security/boundary', { vmId: 1, securityDomainId: 400, hpaStartFrame: 8192, hpaEndFrame: 8447, isolated: true });
    const denied = (await req('POST', '/api/v1/security/access', { sourceVmId: 1, resourceType: 'MEMORY', requestedValue: 100, operation: 'READ' })).json;
    check(denied.result.allowed === false, 'Oracle-Security: Out-of-bounds HPA frame access strictly denied by EPT/MMU guard');
  }

  console.log(`\nOracle Summary: ${passed} passed, ${failed} failed\n`);
  if (failed > 0) process.exit(1);
}

runOracles().catch((err) => {
  console.error(err);
  process.exit(1);
});
