import type { Host, PhysicalCore, Snapshot, VirtualCpu, VirtualMachine, Workload } from '../api/types';

export const fmtMs = (us: number) => `${(us / 1000).toFixed(3)} ms`;
export const fmtPct = (x: number) => `${(x * 100).toFixed(1)}%`;
export const fmtMiB = (m: number) => (m >= 1024 ? `${(m / 1024).toFixed(m % 1024 ? 1 : 0)} GiB` : `${m} MiB`);
export const pad = (n: number, w = 4) => String(n).padStart(w, '0');

/** O(1) lookups derived purely from the engine snapshot. */
export interface Topology {
  hostById: Map<number, Host>;
  coreById: Map<number, PhysicalCore>;
  vmById: Map<number, VirtualMachine>;
  vcpuById: Map<number, VirtualCpu>;
  workloadById: Map<number, Workload>;
}

const cache = new WeakMap<Snapshot, Topology>();

export function topology(s: Snapshot): Topology {
  const hit = cache.get(s);
  if (hit) return hit;
  const t: Topology = {
    hostById: new Map(s.hosts.map((h) => [h.id, h])),
    coreById: new Map(s.hosts.flatMap((h) => h.cores.map((c) => [c.id, c] as const))),
    vmById: new Map(s.vms.map((v) => [v.id, v])),
    vcpuById: new Map(s.vms.flatMap((v) => v.vcpus.map((c) => [c.id, c] as const))),
    workloadById: new Map(s.workloads.map((w) => [w.id, w])),
  };
  cache.set(s, t);
  return t;
}

export function vcpuLabel(t: Topology, vcpuId: number | null | undefined): string {
  if (vcpuId == null) return '—';
  const v = t.vcpuById.get(vcpuId);
  if (!v) return `vcpu#${vcpuId}`;
  return `${t.vmById.get(v.vmId)?.name ?? `vm${v.vmId}`}/vcpu${v.index}`;
}
