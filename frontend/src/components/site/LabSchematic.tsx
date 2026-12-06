import type { PageId } from '../../app/pages';

/** High-precision technical SVG architectural schematics for each Laboratory card. */
export function LabSchematic({ id }: { id: PageId | string }) {
  switch (id) {
    case 'overview':
    case 'command':
      return (
        <svg viewBox="0 0 360 156" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden>
          <rect width="360" height="156" fill="#080c14" />
          {/* Subtle grid */}
          <path d="M0 39H360M0 78H360M0 117H360M72 0V156M144 0V156M216 0V156M288 0V156" stroke="#141d2e" strokeWidth="1" />
          {/* Dual host dies */}
          <rect x="24" y="88" width="142" height="50" rx="2" fill="#0f1726" stroke="#2b3950" />
          <rect x="194" y="88" width="142" height="50" rx="2" fill="#0f1726" stroke="#2b3950" />
          {[0, 1, 2, 3].map((i) => (
            <rect
              key={`h0-${i}`}
              x={32 + i * 33}
              y="98"
              width="27"
              height="30"
              rx="1.5"
              fill={i < 3 ? 'rgba(34,211,238,0.16)' : '#141c2c'}
              stroke={i < 3 ? '#22d3ee' : '#2b3950'}
            />
          ))}
          {[0, 1, 2, 3].map((i) => (
            <rect
              key={`h1-${i}`}
              x={202 + i * 33}
              y="98"
              width="27"
              height="30"
              rx="1.5"
              fill={i === 1 ? 'rgba(139,92,246,0.2)' : i === 0 ? 'rgba(34,211,238,0.16)' : '#141c2c'}
              stroke={i === 1 ? '#8b5cf6' : i === 0 ? '#22d3ee' : '#2b3950'}
            />
          ))}
          {/* Hypervisor bus */}
          <rect x="44" y="62" width="272" height="10" rx="1.5" fill="#131d30" stroke="#38bdf8" strokeWidth="1" />
          {/* Upper VM modules */}
          {[0, 1, 2, 3].map((i) => (
            <g key={`vm-${i}`}>
              <rect x={44 + i * 70} y="24" width="62" height="24" rx="2" fill="rgba(22,33,54,0.85)" stroke="#38bdf8" />
              <line x1={75 + i * 70} y1="48" x2={75 + i * 70} y2="62" stroke="#38bdf8" strokeDasharray="2 2" />
            </g>
          ))}
        </svg>
      );

    case 'cpu':
    case 'cpu3d':
      return (
        <svg viewBox="0 0 360 156" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden>
          <rect width="360" height="156" fill="#080c14" />
          <path d="M0 39H360M0 78H360M0 117H360M90 0V156M180 0V156M270 0V156" stroke="#141d2e" />
          {/* Isometric 3D Silicon Die representation */}
          <polygon points="180,32 300,82 180,132 60,82" fill="#0f1726" stroke="#38bdf8" strokeWidth="1.2" />
          <polygon points="180,44 276,82 180,120 84,82" fill="#131d30" stroke="#2b3950" />
          {/* 4 isometric core tiles */}
          <polygon points="180,52 222,70 180,88 138,70" fill="rgba(34,211,238,0.22)" stroke="#22d3ee" />
          <polygon points="228,73 266,89 228,105 190,89" fill="rgba(34,211,238,0.15)" stroke="#38bdf8" />
          <polygon points="132,73 170,89 132,105 94,89" fill="rgba(139,92,246,0.22)" stroke="#8b5cf6" />
          <polygon points="180,92 222,110 180,126 138,110" fill="#151f32" stroke="#475569" />
          {/* Floating vCPU node & conduit */}
          <rect x="150" y="14" width="60" height="16" rx="2" fill="#162238" stroke="#38bdf8" />
          <line x1="180" y1="30" x2="180" y2="70" stroke="#22d3ee" strokeWidth="1.5" strokeDasharray="3 2" />
        </svg>
      );

    case 'vms':
      return (
        <svg viewBox="0 0 360 156" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden>
          <rect width="360" height="156" fill="#080c14" />
          <path d="M0 52H360M0 104H360M120 0V156M240 0V156" stroke="#141d2e" />
          {[0, 1, 2].map((i) => (
            <g key={i} transform={`translate(${24 + i * 108}, 36)`}>
              <rect width="96" height="92" rx="3" fill="#0f1726" stroke={i === 0 ? '#38bdf8' : '#2b3950'} />
              <rect x="8" y="10" width="80" height="14" rx="1.5" fill="#162238" />
              <rect x="8" y="32" width="37" height="24" rx="1.5" fill="rgba(34,211,238,0.15)" stroke="#22d3ee" />
              <rect x="51" y="32" width="37" height="24" rx="1.5" fill="#131c2c" stroke="#334155" />
              {/* Burst progress bar */}
              <rect x="8" y="66" width="80" height="6" rx="1" fill="#1e293b" />
              <rect x="8" y="66" width={64 - i * 16} height="6" rx="1" fill="#38bdf8" />
              <rect x="8" y="78" width="52" height="5" rx="1" fill="#334155" />
            </g>
          ))}
        </svg>
      );

    case 'scheduler':
      return (
        <svg viewBox="0 0 360 156" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden>
          <rect width="360" height="156" fill="#080c14" />
          {/* Logic-analyzer Gantt tracks */}
          {[0, 1, 2, 3].map((row) => {
            const y = 38 + row * 26;
            return (
              <g key={row}>
                <rect x="24" y={y} width="42" height="18" rx="1.5" fill="#101827" stroke="#2b3950" />
                <rect x="74" y={y} width="262" height="18" rx="1.5" fill="#0b101b" stroke="#1e293b" />
              </g>
            );
          })}
          {/* Segments */}
          <rect x="76" y="40" width="68" height="14" fill="#22d3ee" />
          <rect x="146" y="40" width="12" height="14" fill="#8b5cf6" />
          <rect x="160" y="40" width="84" height="14" fill="#38bdf8" />
          <rect x="246" y="40" width="58" height="14" fill="#22d3ee" />

          <rect x="76" y="66" width="48" height="14" fill="#38bdf8" />
          <rect x="126" y="66" width="92" height="14" fill="#22d3ee" />
          <rect x="220" y="66" width="12" height="14" fill="#8b5cf6" />
          <rect x="234" y="66" width="88" height="14" fill="#38bdf8" />

          <rect x="92" y="92" width="76" height="14" fill="#22d3ee" />
          <rect x="170" y="92" width="64" height="14" fill="#38bdf8" />
          <rect x="236" y="92" width="12" height="14" fill="#8b5cf6" />
          <rect x="250" y="92" width="62" height="14" fill="#22d3ee" />

          <rect x="76" y="118" width="110" height="14" fill="#38bdf8" />
          <rect x="188" y="118" width="70" height="14" fill="#22d3ee" />
        </svg>
      );

    case 'analytics':
      return (
        <svg viewBox="0 0 360 156" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden>
          <rect width="360" height="156" fill="#080c14" />
          <path d="M28 36H332M28 68H332M28 100H332M28 132H332" stroke="#162033" />
          {[52, 76, 64, 88, 72, 94, 58, 82].map((h, i) => (
            <g key={i}>
              <rect
                x={40 + i * 36}
                y={132 - h}
                width="22"
                height={h}
                rx="1.5"
                fill={i % 2 === 0 ? '#38bdf8' : 'rgba(56,189,248,0.45)'}
              />
            </g>
          ))}
          <polyline
            points="51,78 87,56 123,66 159,44 195,58 231,38 267,68 303,48"
            stroke="#8b5cf6"
            strokeWidth="2"
            fill="none"
          />
        </svg>
      );

    case 'analytics':
    case 'history':
      return (
        <svg viewBox="0 0 360 156" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden>
          <rect width="360" height="156" fill="#080c14" />
          {/* 5-Algorithm comparison rows */}
          {[0, 1, 2, 3, 4].map((i) => {
            const y = 34 + i * 22;
            const w = [180, 224, 198, 242, 212][i]!;
            return (
              <g key={i}>
                <rect x="28" y={y} width="54" height="14" rx="1.5" fill="#111a2b" stroke="#2b3950" />
                <rect x="90" y={y} width="242" height="14" rx="1.5" fill="#0c121e" />
                <rect
                  x="90"
                  y={y}
                  width={w}
                  height="14"
                  rx="1.5"
                  fill={i === 3 ? '#22d3ee' : 'rgba(56,189,248,0.38)'}
                />
              </g>
            );
          })}
        </svg>
      );

    case 'memory':
      return (
        <svg viewBox="0 0 360 156" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden>
          <rect width="360" height="156" fill="#080c14" />
          {/* 3-stage address translation GVA -> GPA -> HPA */}
          <rect x="26" y="48" width="84" height="68" rx="2" fill="#0f1726" stroke="#38bdf8" />
          <rect x="138" y="48" width="84" height="68" rx="2" fill="#0f1726" stroke="#8b5cf6" />
          <rect x="250" y="48" width="84" height="68" rx="2" fill="#0f1726" stroke="#2b3950" />
          <line x1="110" y1="82" x2="138" y2="82" stroke="#38bdf8" strokeWidth="1.5" strokeDasharray="3 2" />
          <line x1="222" y1="82" x2="250" y2="82" stroke="#8b5cf6" strokeWidth="1.5" strokeDasharray="3 2" />
          {[0, 1, 2, 3].map((r) => (
            <g key={r}>
              <rect x="34" y={58 + r * 13} width="68" height="8" fill="#172338" />
              <rect x="146" y={58 + r * 13} width="68" height="8" fill="#172338" />
              <rect x="258" y={58 + r * 13} width="68" height="8" fill="#172338" />
            </g>
          ))}
        </svg>
      );

    case 'migration':
      return (
        <svg viewBox="0 0 360 156" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden>
          <rect width="360" height="156" fill="#080c14" />
          <rect x="32" y="46" width="104" height="74" rx="2" fill="#0f1726" stroke="#2b3950" />
          <rect x="224" y="46" width="104" height="74" rx="2" fill="#0f1726" stroke="#38bdf8" />
          <rect x="48" y="62" width="72" height="42" rx="2" fill="rgba(56,189,248,0.12)" stroke="#38bdf8" strokeDasharray="3 2" />
          <rect x="240" y="62" width="72" height="42" rx="2" fill="rgba(56,189,248,0.22)" stroke="#22d3ee" />
          <path d="M142 72H218M142 92H218" stroke="#38bdf8" strokeWidth="1.5" strokeDasharray="4 3" />
          <polygon points="218,72 210,68 210,76" fill="#38bdf8" />
          <polygon points="218,92 210,88 210,96" fill="#38bdf8" />
        </svg>
      );

    case 'security':
    default:
      return (
        <svg viewBox="0 0 360 156" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden>
          <rect width="360" height="156" fill="#080c14" />
          {/* Isolation rings & VM partitions */}
          <rect x="36" y="42" width="124" height="78" rx="2" fill="#0f1726" stroke="#2b3950" />
          <rect x="200" y="42" width="124" height="78" rx="2" fill="#0f1726" stroke="#2b3950" />
          {/* Hardware isolation barrier */}
          <line x1="180" y1="30" x2="180" y2="132" stroke="#38bdf8" strokeWidth="2" strokeDasharray="4 3" />
          <rect x="52" y="58" width="92" height="46" rx="2" fill="#141e30" stroke="#38bdf8" />
          <rect x="216" y="58" width="92" height="46" rx="2" fill="#141e30" stroke="#8b5cf6" />
        </svg>
      );
  }
}
