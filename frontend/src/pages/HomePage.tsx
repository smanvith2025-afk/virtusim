import {
  Activity,
  ArrowRight,
  Boxes,
  Compass,
  Cpu,
  FlaskConical,
  GraduationCap,
  Layers,
} from 'lucide-react';
import { PAGES } from '../app/pages';
import { Link } from '../app/router';
import { LabSchematic } from '../components/site/LabSchematic';
import { SiteFooter } from '../components/site/SiteFooter';
import { SiteNavbar } from '../components/site/SiteNavbar';
import { IndustrialDataCenterHero3D } from '../components/three/IndustrialDataCenterHero3D';

const CAPABILITIES = [
  {
    code: 'CAP-01 // ENGINE',
    icon: Cpu,
    title: 'Deterministic Simulation Engine',
    desc: 'Discrete-event C++17 simulation engine operating on a strict 1,000 µs logical clock. Every scheduling dispatch, preemption, and context switch is repeatable from a 64-bit PRNG seed and verified by an FNV-1a state digest.',
    spec: 'C++17 · 1 ms Timestep · FNV-1a Digest',
  },
  {
    code: 'CAP-02 // VISUAL',
    icon: Layers,
    title: '3D System Visualization',
    desc: 'Real-time Three.js and React Three Fiber hardware visualization. Inspect dual-socket physical silicon dies, core execution states, floating virtual machine enclosures, and vCPU-to-pCPU dispatch conduits.',
    spec: 'Three.js · R3F · Zero Synthetic State',
  },
  {
    code: 'CAP-03 // BENCH',
    icon: FlaskConical,
    title: 'Interactive Experiments',
    desc: 'Provision multi-vCPU virtual machines, configure CPU affinity bitmasks, inject deterministic burst workloads, and execute automated 5-scheduler benchmarks persisted to an embedded SQLite v2 repository.',
    spec: '5 Policies · Seeded Workloads · SQLite',
  },
  {
    code: 'CAP-04 // RESEARCH',
    icon: GraduationCap,
    title: 'Educational and Research Platform',
    desc: 'Engineered for systems researchers and computer architecture curricula. Observe logic-analyzer Gantt execution timelines, context-switch overhead penalties, and Jain’s Fairness Index in real time.',
    spec: 'Gantt Logic Analyzer · Fairness Telemetry',
  },
] as const;

const CONCEPTS = [
  {
    code: 'CONCEPT 01',
    title: 'CPU Virtualization',
    spec: 'vCPU → pCPU Multiplexing & Affinity',
    desc: 'Demonstrates how a hypervisor multiplexes multiple virtual CPUs onto a finite pool of physical processor cores while strictly enforcing the multi-vCPU non-co-execution invariant and hardware affinity bitmasks.',
    diagram: (
      <svg viewBox="0 0 280 96" width="100%" height="100%" fill="none" aria-hidden>
        <rect x="16" y="10" width="72" height="24" rx="2" fill="#131d30" stroke="#38bdf8" />
        <rect x="104" y="10" width="72" height="24" rx="2" fill="#131d30" stroke="#38bdf8" />
        <rect x="192" y="10" width="72" height="24" rx="2" fill="#131d30" stroke="#8b5cf6" />
        <text x="52" y="25" fill="#f1f5f9" fontSize="9" fontFamily="monospace" textAnchor="middle">vCPU 101:0</text>
        <text x="140" y="25" fill="#f1f5f9" fontSize="9" fontFamily="monospace" textAnchor="middle">vCPU 101:1</text>
        <text x="228" y="25" fill="#f1f5f9" fontSize="9" fontFamily="monospace" textAnchor="middle">vCPU 102:0</text>
        <line x1="52" y1="34" x2="86" y2="62" stroke="#38bdf8" strokeDasharray="2 2" />
        <line x1="140" y1="34" x2="140" y2="62" stroke="#38bdf8" strokeDasharray="2 2" />
        <line x1="228" y1="34" x2="194" y2="62" stroke="#8b5cf6" strokeDasharray="2 2" />
        {[0, 1, 2, 3].map((c) => (
          <g key={c}>
            <rect x={28 + c * 58} y="62" width="48" height="24" rx="2" fill="#0d1422" stroke="#2b3950" />
            <text x={52 + c * 58} y="77" fill="#94a3b8" fontSize="8.5" fontFamily="monospace" textAnchor="middle">
              CORE {c}
            </text>
          </g>
        ))}
      </svg>
    ),
  },
  {
    code: 'CONCEPT 02',
    title: 'Memory Virtualization',
    spec: 'GVA → GPA → HPA Two-Dimensional Paging',
    desc: 'Models guest-virtual to guest-physical and host-physical address translation via Extended/Nested Page Tables (EPT/NPT), Translation Lookaside Buffer (TLB) associative lookups, and host RAM allocation limits.',
    diagram: (
      <svg viewBox="0 0 280 96" width="100%" height="100%" fill="none" aria-hidden>
        <rect x="14" y="26" width="72" height="44" rx="2" fill="#101827" stroke="#38bdf8" />
        <rect x="104" y="26" width="72" height="44" rx="2" fill="#101827" stroke="#8b5cf6" />
        <rect x="194" y="26" width="72" height="44" rx="2" fill="#101827" stroke="#2b3950" />
        <text x="50" y="46" fill="#f1f5f9" fontSize="9" fontFamily="monospace" textAnchor="middle">GUEST VA</text>
        <text x="50" y="59" fill="#64748b" fontSize="8" fontFamily="monospace" textAnchor="middle">CR3 Table</text>
        <text x="140" y="46" fill="#f1f5f9" fontSize="9" fontFamily="monospace" textAnchor="middle">EPT / NPT</text>
        <text x="140" y="59" fill="#64748b" fontSize="8" fontFamily="monospace" textAnchor="middle">TLB Cache</text>
        <text x="230" y="46" fill="#f1f5f9" fontSize="9" fontFamily="monospace" textAnchor="middle">HOST PA</text>
        <text x="230" y="59" fill="#64748b" fontSize="8" fontFamily="monospace" textAnchor="middle">Physical RAM</text>
        <line x1="86" y1="48" x2="104" y2="48" stroke="#38bdf8" strokeWidth="1.5" />
        <line x1="176" y1="48" x2="194" y2="48" stroke="#8b5cf6" strokeWidth="1.5" />
      </svg>
    ),
  },
  {
    code: 'CONCEPT 03',
    title: 'Virtual Machine Management',
    spec: 'Lifecycle State Machine & Resource Quotas',
    desc: 'Tracks virtual machines across Created, Running, Paused, and Stopped states. Validates host memory capacity on provisioning, manages dynamic vCPU topology, and cleanly reclaims core assignments upon termination.',
    diagram: (
      <svg viewBox="0 0 280 96" width="100%" height="100%" fill="none" aria-hidden>
        {[
          { lbl: 'CREATED', x: 12, col: '#64748b' },
          { lbl: 'RUNNING', x: 80, col: '#22d3ee' },
          { lbl: 'PAUSED', x: 148, col: '#f59e0b' },
          { lbl: 'STOPPED', x: 214, col: '#ef4444' },
        ].map((st, idx) => (
          <g key={st.lbl}>
            <rect x={st.x} y="34" width="56" height="28" rx="2" fill="#0f1726" stroke={st.col} />
            <text x={st.x + 28} y="51" fill="#f1f5f9" fontSize="8" fontFamily="monospace" textAnchor="middle">
              {st.lbl}
            </text>
            {idx < 3 && <line x1={st.x + 56} y1="48" x2={st.x + 68} y2="48" stroke="#475569" />}
          </g>
        ))}
      </svg>
    ),
  },
  {
    code: 'CONCEPT 04',
    title: 'CPU Scheduling',
    spec: 'FCFS · Round Robin · Priority · SJF · WFQ',
    desc: 'Implements five canonical hypervisor scheduling policies with configurable time quantum and deterministic context-switch penalty ticks, revealing the trade-offs between throughput, tail latency, and fairness.',
    diagram: (
      <svg viewBox="0 0 280 96" width="100%" height="100%" fill="none" aria-hidden>
        <rect x="16" y="24" width="248" height="18" rx="1.5" fill="#0b101b" stroke="#2b3950" />
        <rect x="18" y="26" width="56" height="14" fill="#22d3ee" />
        <rect x="76" y="26" width="14" height="14" fill="#8b5cf6" />
        <rect x="92" y="26" width="56" height="14" fill="#38bdf8" />
        <rect x="150" y="26" width="14" height="14" fill="#8b5cf6" />
        <rect x="166" y="26" width="72" height="14" fill="#22d3ee" />
        <rect x="16" y="54" width="248" height="18" rx="1.5" fill="#0b101b" stroke="#2b3950" />
        <rect x="18" y="56" width="92" height="14" fill="#38bdf8" />
        <rect x="112" y="56" width="14" height="14" fill="#8b5cf6" />
        <rect x="128" y="56" width="110" height="14" fill="#22d3ee" />
      </svg>
    ),
  },
  {
    code: 'CONCEPT 05',
    title: 'VM Migration',
    spec: 'Iterative Pre-Copy & Cutover Modeling',
    desc: 'Illustrates cross-host live migration mechanics: iterative memory page pre-copy rounds across host interconnects, dirty-page tracking bitmap convergence, brief stop-and-copy cutover, and vCPU re-dispatch.',
    diagram: (
      <svg viewBox="0 0 280 96" width="100%" height="100%" fill="none" aria-hidden>
        <rect x="18" y="20" width="84" height="56" rx="2" fill="#0f1726" stroke="#2b3950" />
        <rect x="178" y="20" width="84" height="56" rx="2" fill="#0f1726" stroke="#38bdf8" />
        <text x="60" y="44" fill="#94a3b8" fontSize="8.5" fontFamily="monospace" textAnchor="middle">HOST-0</text>
        <text x="60" y="58" fill="#64748b" fontSize="8" fontFamily="monospace" textAnchor="middle">Source Node</text>
        <text x="220" y="44" fill="#f1f5f9" fontSize="8.5" fontFamily="monospace" textAnchor="middle">HOST-1</text>
        <text x="220" y="58" fill="#38bdf8" fontSize="8" fontFamily="monospace" textAnchor="middle">Target Node</text>
        <path d="M108 40H172M108 56H172" stroke="#38bdf8" strokeDasharray="3 2" />
      </svg>
    ),
  },
  {
    code: 'CONCEPT 06',
    title: 'Performance Analysis',
    spec: 'Turnaround · Waiting · Response · Fairness',
    desc: 'Computes exact per-burst and system-wide metrics directly inside the C++17 engine: waiting time, first-dispatch response latency, turnaround time, throughput (bursts/sec), and Jain’s Fairness Index.',
    diagram: (
      <svg viewBox="0 0 280 96" width="100%" height="100%" fill="none" aria-hidden>
        {[34, 52, 44, 62, 48, 66, 56, 58].map((h, i) => (
          <rect
            key={i}
            x={24 + i * 30}
            y={80 - h}
            width="18"
            height={h}
            rx="1"
            fill={i % 2 === 0 ? '#38bdf8' : 'rgba(56,189,248,0.4)'}
          />
        ))}
        <line x1="16" y1="80" x2="264" y2="80" stroke="#2b3950" />
      </svg>
    ),
  },
] as const;

const WORKFLOW_STEPS = [
  {
    num: 'STEP 01',
    title: 'Configure Environment',
    desc: 'Select the active CPU scheduling policy, time quantum, context-switch overhead ticks, and deterministic 64-bit PRNG seed.',
    code: 'POST /api/v1/scheduler',
  },
  {
    num: 'STEP 02',
    title: 'Create Virtual Machines',
    desc: 'Provision VMs across physical hosts, assign 1–4 vCPUs per VM, configure CPU core affinity bitmasks, and inject burst workloads.',
    code: 'POST /api/v1/vms · /workloads',
  },
  {
    num: 'STEP 03',
    title: 'Run Simulation',
    desc: 'Advance the 1,000 µs logical clock continuously at configurable speed or single-step tick-by-tick for micro-architectural inspection.',
    code: 'POST /api/v1/simulation/step',
  },
  {
    num: 'STEP 04',
    title: 'Observe Execution',
    desc: 'Inspect live 3D core state transitions, vCPU-to-pCPU conduit bindings, ready-queue orderings, and per-core Gantt timelines.',
    code: 'WS /ws · SNAPSHOT + EVENTS',
  },
  {
    num: 'STEP 05',
    title: 'Analyse Results',
    desc: 'Evaluate turnaround, waiting, and response latencies, Jain’s Fairness Index, and run 5-scheduler deterministic comparisons.',
    code: 'POST /api/v1/experiments/compare',
  },
] as const;

export function HomePage() {
  // Show the 8 primary laboratories requested in Section 3 on the homepage preview grid
  const previewLabIds = [
    'command',
    'cpu3d',
    'vms',
    'scheduler',
    'memory',
    'migration',
    'security',
    'analytics',
  ] as const;
  const previewLabs = previewLabIds
    .map((id) => PAGES.find((p) => p.id === id))
    .filter((p): p is NonNullable<typeof p> => Boolean(p));

  return (
    <div className="site-page">
      <SiteNavbar />

      {/* =====================================================================
          HERO SECTION — INDUSTRIAL ENGINEERING FIRST IMPRESSION
          ===================================================================== */}
      <section className="hero-section">
        <div className="site-container">
          <div className="hero-grid">
            <div className="hero-copy">
              <div className="hero-eyebrow">
                <span>DETERMINISTIC C++17 VIRTUALIZATION PLATFORM</span>
              </div>

              <div>
                <div className="hero-brand-kicker">VIRTUSIM</div>
                <h1 className="hero-title" style={{ marginTop: 8 }}>
                  UNDERSTAND VIRTUALIZATION.
                  <span>EXPERIENCE IT.</span>
                </h1>
              </div>

              <p className="hero-desc">
                An interactive and deterministic virtualization simulation laboratory designed to explore, experiment
                with and understand CPU, memory and system virtualization concepts.
              </p>

              <div className="hero-actions">
                <Link to="/labs" className="site-cta-btn">
                  <Compass size={15} />
                  <span>Explore Laboratories</span>
                  <ArrowRight size={14} />
                </Link>
                <Link to="/#how-it-works" className="site-secondary-btn">
                  <Activity size={15} />
                  <span>How It Works</span>
                </Link>
              </div>

              <div className="hero-specs-strip">
                <div className="hero-spec-item">
                  <span className="hero-spec-val">2 Hosts · 8 Cores</span>
                  <span className="hero-spec-lbl">Simulated Topology</span>
                </div>
                <div className="hero-spec-item">
                  <span className="hero-spec-val">5 Schedulers</span>
                  <span className="hero-spec-lbl">Deterministic Policies</span>
                </div>
                <div className="hero-spec-item">
                  <span className="hero-spec-val">1,000 µs Clock</span>
                  <span className="hero-spec-lbl">Logical Timestep</span>
                </div>
              </div>
            </div>

            {/* Main Visual: Realistic 3D Industrial Data-Centre & Virtualization Stack */}
            <IndustrialDataCenterHero3D />
          </div>
        </div>
      </section>

      {/* =====================================================================
          SECTION 1 — PLATFORM CAPABILITIES (#about)
          ===================================================================== */}
      <section id="about" className="site-section">
        <div className="site-container">
          <div className="section-header">
            <div>
              <span className="section-kicker">01 // PLATFORM ARCHITECTURE</span>
              <h2 className="section-title">Platform Capabilities</h2>
              <p className="section-subtitle">
                Built on a strict separation between a deterministic C++17 discrete-event simulation engine and an
                industrial 3D/2D telemetry frontend.
              </p>
            </div>
            <Link to="/labs/command-center" className="site-secondary-btn">
              <span>Open Command Center</span>
              <ArrowRight size={14} />
            </Link>
          </div>

          <div className="capabilities-grid">
            {CAPABILITIES.map((cap) => {
              const Icon = cap.icon;
              return (
                <article key={cap.code} className="capability-card">
                  <div className="capability-index">
                    <span>{cap.code}</span>
                    <div className="capability-icon-box">
                      <Icon size={17} />
                    </div>
                  </div>
                  <h3 className="capability-title">{cap.title}</h3>
                  <p className="capability-desc">{cap.desc}</p>
                  <div className="capability-meta">
                    <span>{cap.spec}</span>
                    <span style={{ color: 'var(--cyan)' }}>VERIFIED</span>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      {/* =====================================================================
          SECTION 2 — VIRTUALIZATION CONCEPTS (#virtualization)
          ===================================================================== */}
      <section id="virtualization" className="site-section alt-bg">
        <div className="site-container">
          <div className="section-header">
            <div>
              <span className="section-kicker">02 // SYSTEMS ENGINEERING FOUNDATIONS</span>
              <h2 className="section-title">Virtualization Concepts</h2>
              <p className="section-subtitle">
                Explore how physical compute, memory hierarchies, and hypervisor scheduling mechanisms coordinate to
                host isolated virtual machines.
              </p>
            </div>
          </div>

          <div className="concepts-grid">
            {CONCEPTS.map((c) => (
              <article key={c.code} className="concept-card">
                <div className="concept-diagram">{c.diagram}</div>
                <div className="concept-body">
                  <div className="concept-head">
                    <h3 className="concept-title">{c.title}</h3>
                    <span className="tag">{c.code}</span>
                  </div>
                  <p className="concept-desc">{c.desc}</p>
                  <div className="concept-spec">{c.spec}</div>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* =====================================================================
          SECTION 3 — LABORATORY PREVIEWS
          ===================================================================== */}
      <section id="labs-preview" className="site-section">
        <div className="site-container">
          <div className="section-header">
            <div>
              <span className="section-kicker">03 // INTERACTIVE SIMULATION MODULES</span>
              <h2 className="section-title">Virtualization Laboratories</h2>
              <p className="section-subtitle">
                Enter specialized engineering laboratories to configure hosts, provision virtual machines, inspect 3D
                silicon cores, and benchmark scheduling algorithms.
              </p>
            </div>
            <Link to="/labs" className="site-cta-btn">
              <Boxes size={14} />
              <span>View Full Laboratory Catalogue</span>
              <ArrowRight size={14} />
            </Link>
          </div>

          <div className="labs-preview-grid">
            {previewLabs.map((lab) => {
              const isAvailable = !lab.milestone;
              return (
                <article key={lab.id} className="lab-card">
                  <div className="lab-card-visual">
                    <LabSchematic id={lab.id} />
                    <div className="lab-card-visual-overlay">
                      <span className="tag">{lab.code}</span>
                      <span className={`lab-status-badge ${isAvailable ? 'available' : 'planned'}`}>
                        {isAvailable ? 'Available' : `Planned · ${lab.milestone}`}
                      </span>
                    </div>
                  </div>
                  <div className="lab-card-body">
                    <span className="lab-card-category">{lab.category}</span>
                    <h3 className="lab-card-title">{lab.label}</h3>
                    <p className="lab-card-desc">{lab.summary}</p>
                    <div className="lab-card-footer">
                      <div className="lab-card-modules">
                        {lab.modules.slice(0, 2).map((m) => (
                          <span key={m} className="tag">
                            {m}
                          </span>
                        ))}
                      </div>
                      <Link to={lab.path} className="lab-card-explore">
                        <span>Explore</span>
                        <ArrowRight size={13} />
                      </Link>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      {/* =====================================================================
          SECTION 4 — HOW VIRTUSIM WORKS (#how-it-works)
          ===================================================================== */}
      <section id="how-it-works" className="site-section alt-bg">
        <div className="site-container">
          <div className="section-header">
            <div>
              <span className="section-kicker">04 // DETERMINISTIC EXPERIMENT WORKFLOW</span>
              <h2 className="section-title">How VIRTUSIM Works</h2>
              <p className="section-subtitle">
                Every experiment follows a structured five-stage engineering workflow backed by repeatable C++17
                state transitions.
              </p>
            </div>
          </div>

          <div className="workflow-pipeline">
            {WORKFLOW_STEPS.map((step) => (
              <div key={step.num} className="workflow-step">
                <div className="workflow-step-num">
                  <span>{step.num}</span>
                  <ArrowRight size={13} />
                </div>
                <h3 className="workflow-step-title">{step.title}</h3>
                <p className="workflow-step-desc">{step.desc}</p>
                <div className="workflow-step-code">{step.code}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* =====================================================================
          SECTION 5 — TECHNICAL DOCUMENTATION & ARCHITECTURE (#documentation)
          ===================================================================== */}
      <section id="documentation" className="site-section">
        <div className="site-container">
          <div className="section-header">
            <div>
              <span className="section-kicker">05 // TECHNICAL SPECIFICATION</span>
              <h2 className="section-title">Engine Architecture &amp; Determinism Guarantees</h2>
              <p className="section-subtitle">
                Reference specifications for the C++17 simulation loop, scheduling tie-break invariants, and
                REST/WebSocket telemetry transport.
              </p>
            </div>
            <Link to="/labs/experiments" className="site-secondary-btn">
              <span>Run 5-Scheduler Benchmark</span>
              <ArrowRight size={14} />
            </Link>
          </div>

          <div className="docs-grid">
            <div className="doc-block">
              <span className="tag cyan" style={{ alignSelf: 'flex-start' }}>
                SPEC-01 // TICK PIPELINE
              </span>
              <h3>Discrete-Event Logical Clock</h3>
              <p>
                Simulation time is decoupled from browser rendering frame rates. Each logical tick advances simulated
                time by exactly 1,000 µs (1.00 ms) through an ordered seven-stage pipeline:
              </p>
              <div className="doc-kv-list">
                <div className="doc-kv-row">
                  <span>01. Arrival Activation</span>
                  <span>arrivalTick ≤ tick</span>
                </div>
                <div className="doc-kv-row">
                  <span>02. Context-SwitchCountdown</span>
                  <span>switchRemainingTicks--</span>
                </div>
                <div className="doc-kv-row">
                  <span>03. Preemption &amp; Quantum</span>
                  <span>RR / Priority / SJF / WFQ</span>
                </div>
                <div className="doc-kv-row">
                  <span>04. Core Dispatch</span>
                  <span>Affinity &amp; Single-Core Rule</span>
                </div>
                <div className="doc-kv-row">
                  <span>05. Burst Execution</span>
                  <span>1,000 µs Compute Step</span>
                </div>
              </div>
            </div>

            <div className="doc-block">
              <span className="tag cyan" style={{ alignSelf: 'flex-start' }}>
                SPEC-02 // SCHEDULING POLICIES
              </span>
              <h3>Deterministic Tie-Breaking</h3>
              <p>
                All five hypervisor schedulers enforce strict total ordering so identical seeds produce bit-for-bit
                identical timelines across runs:
              </p>
              <div className="doc-kv-list">
                <div className="doc-kv-row">
                  <span>FCFS</span>
                  <span>(readyOrder, vmId, vcpuIndex)</span>
                </div>
                <div className="doc-kv-row">
                  <span>Round Robin</span>
                  <span>Configurable Quantum (1–64t)</span>
                </div>
                <div className="doc-kv-row">
                  <span>Priority</span>
                  <span>Preemptive Higher Priority (1–10)</span>
                </div>
                <div className="doc-kv-row">
                  <span>Shortest Job First</span>
                  <span>Min Remaining Burst Ticks</span>
                </div>
                <div className="doc-kv-row">
                  <span>Weighted Fair (WFQ)</span>
                  <span>Min vruntime (+1000/weight)</span>
                </div>
              </div>
            </div>

            <div className="doc-block">
              <span className="tag cyan" style={{ alignSelf: 'flex-start' }}>
                SPEC-03 // VERIFICATION &amp; API
              </span>
              <h3>State Digest &amp; Persistence</h3>
              <p>
                Every engine snapshot includes a 64-bit FNV-1a cryptographic state digest computed over clock, hosts,
                cores, VMs, vCPUs, workloads, and metrics.
              </p>
              <div className="doc-kv-list">
                <div className="doc-kv-row">
                  <span>REST API Base</span>
                  <span>/api/v1/*</span>
                </div>
                <div className="doc-kv-row">
                  <span>Live Telemetry Stream</span>
                  <span>ws://127.0.0.1:8080/ws</span>
                </div>
                <div className="doc-kv-row">
                  <span>Persistence Engine</span>
                  <span>SQLite3 Schema v2</span>
                </div>
                <div className="doc-kv-row">
                  <span>Unit &amp; Integration Suite</span>
                  <span>58 GoogleTest Cases</span>
                </div>
                <div className="doc-kv-row">
                  <span>Hardware Dependency</span>
                  <span>None (Pure Simulation)</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <SiteFooter />
    </div>
  );
}
