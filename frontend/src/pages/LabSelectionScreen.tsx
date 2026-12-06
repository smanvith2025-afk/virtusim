import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Menu } from 'lucide-react';
import { navigate } from '../app/router';
import { HubSidebar } from '../components/chrome/HubSidebar';
import { LabTransitionModal } from '../components/sequence/LabTransitionModal';
import {
  LAB_TRANSITION_CONFIGS,
  type LabTransitionConfig,
} from '../components/sequence/labTransitions';

/** Bespoke geometric 3D-style SVG icons matching the refined silver/lavender/slate palette */
function LabCardIcon({ id }: { id: string }) {
  switch (id) {
    case 'cpu':
      return (
        <svg width="72" height="64" viewBox="0 0 72 64" fill="none" aria-hidden>
          <polygon points="36,12 62,26 36,40 10,26" fill="rgba(99,85,150,0.16)" stroke="#635596" strokeWidth="1.8" />
          <polygon points="36,17 53,26 36,35 19,26" fill="rgba(61,107,137,0.16)" stroke="#3d6b89" strokeWidth="1.4" />
          {[-14, -7, 0, 7, 14].map((_, i) => (
            <g key={i}>
              <line x1={22 + i * 5} y1={34 + i * 2.5} x2={16 + i * 5} y2={39 + i * 2.5} stroke="#a6764c" strokeWidth="1.6" />
              <line x1={50 - i * 5} y1={34 + i * 2.5} x2={56 - i * 5} y2={39 + i * 2.5} stroke="#635596" strokeWidth="1.6" />
            </g>
          ))}
        </svg>
      );

    case 'memory':
      return (
        <svg width="72" height="64" viewBox="0 0 72 64" fill="none" aria-hidden>
          <polygon points="36,30 58,41 36,52 14,41" fill="rgba(61,107,137,0.12)" stroke="#3d6b89" strokeWidth="1.5" />
          <polygon points="36,20 58,31 36,42 14,31" fill="rgba(99,85,150,0.14)" stroke="#635596" strokeWidth="1.5" />
          <polygon points="36,10 58,21 36,32 14,21" fill="rgba(61,107,137,0.22)" stroke="#3d6b89" strokeWidth="1.8" />
        </svg>
      );

    case 'paging':
      return (
        <svg width="72" height="64" viewBox="0 0 72 64" fill="none" aria-hidden>
          <rect x="14" y="14" width="19" height="14" rx="3" fill="rgba(99,85,150,0.16)" stroke="#635596" strokeWidth="1.6" />
          <rect x="39" y="14" width="19" height="14" rx="3" fill="rgba(61,107,137,0.14)" stroke="#3d6b89" strokeWidth="1.6" />
          <rect x="14" y="34" width="19" height="14" rx="3" fill="rgba(61,107,137,0.14)" stroke="#3d6b89" strokeWidth="1.6" />
          <rect x="39" y="34" width="19" height="14" rx="3" fill="rgba(166,118,76,0.16)" stroke="#a6764c" strokeWidth="1.6" />
        </svg>
      );

    case 'vms':
      return (
        <svg width="72" height="64" viewBox="0 0 72 64" fill="none" aria-hidden>
          <polygon points="36,10 56,21 36,32 16,21" fill="rgba(61,107,137,0.22)" stroke="#3d6b89" strokeWidth="1.7" />
          <polygon points="16,21 36,32 36,52 16,41" fill="rgba(99,85,150,0.18)" stroke="#635596" strokeWidth="1.6" />
          <polygon points="56,21 36,32 36,52 56,41" fill="rgba(166,118,76,0.16)" stroke="#a6764c" strokeWidth="1.6" />
          <text x="36" y="25" fill="#635596" fontSize="8.5" fontWeight="700" fontFamily="monospace" textAnchor="middle">
            VM
          </text>
        </svg>
      );

    case 'scheduler':
      return (
        <svg width="72" height="64" viewBox="0 0 72 64" fill="none" aria-hidden>
          <rect x="14" y="16" width="22" height="8" rx="2" fill="#3d6b89" />
          <rect x="26" y="28" width="24" height="8" rx="2" fill="#635596" />
          <rect x="38" y="40" width="20" height="8" rx="2" fill="#a6764c" />
          <line x1="12" y1="52" x2="60" y2="52" stroke="#7d7889" strokeWidth="1.5" />
        </svg>
      );

    case 'migration':
      return (
        <svg width="72" height="64" viewBox="0 0 72 64" fill="none" aria-hidden>
          <rect x="12" y="22" width="18" height="18" rx="3" fill="rgba(61,107,137,0.16)" stroke="#3d6b89" strokeWidth="1.6" />
          <rect x="42" y="22" width="18" height="18" rx="3" fill="rgba(99,85,150,0.18)" stroke="#635596" strokeWidth="1.6" />
          <path d="M33 27H39M39 27L36 24M39 27L36 30" stroke="#3d6b89" strokeWidth="1.6" strokeLinecap="round" />
          <path d="M39 35H33M33 35L36 32M33 35L36 38" stroke="#635596" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );

    case 'storage':
      return (
        <svg width="72" height="64" viewBox="0 0 72 64" fill="none" aria-hidden>
          <ellipse cx="36" cy="20" rx="18" ry="6" fill="rgba(99,85,150,0.16)" stroke="#635596" strokeWidth="1.6" />
          <path d="M18 20V32C18 35.3 26.1 38 36 38C45.9 38 54 35.3 54 32V20" stroke="#635596" strokeWidth="1.6" fill="rgba(99,85,150,0.06)" />
          <path d="M18 32V44C18 47.3 26.1 50 36 50C45.9 50 54 47.3 54 44V32" stroke="#3b7a64" strokeWidth="1.6" fill="rgba(59,122,100,0.08)" />
        </svg>
      );

    case 'network':
      return (
        <svg width="72" height="64" viewBox="0 0 72 64" fill="none" aria-hidden>
          <circle cx="36" cy="18" r="5" fill="rgba(61,107,137,0.18)" stroke="#3d6b89" strokeWidth="1.8" />
          <circle cx="19" cy="45" r="5" fill="rgba(99,85,150,0.18)" stroke="#635596" strokeWidth="1.8" />
          <circle cx="53" cy="45" r="5" fill="rgba(166,118,76,0.18)" stroke="#a6764c" strokeWidth="1.8" />
          <line x1="33" y1="22" x2="22" y2="41" stroke="#3d6b89" strokeWidth="1.6" />
          <line x1="39" y1="22" x2="50" y2="41" stroke="#635596" strokeWidth="1.6" />
          <line x1="24" y1="45" x2="48" y2="45" stroke="#7d7889" strokeWidth="1.5" strokeDasharray="3 2" />
        </svg>
      );

    case 'security':
      return (
        <svg width="72" height="64" viewBox="0 0 72 64" fill="none" aria-hidden>
          <path
            d="M36 12L54 19V31C54 42.5 46.2 50.8 36 54C25.8 50.8 18 42.5 18 31V19L36 12Z"
            fill="rgba(59,122,100,0.14)"
            stroke="#3b7a64"
            strokeWidth="1.8"
          />
          <circle cx="36" cy="30" r="4" fill="#3d6b89" />
          <path d="M36 34V41" stroke="#3d6b89" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );

    case 'analytics':
      return (
        <svg width="72" height="64" viewBox="0 0 72 64" fill="none" aria-hidden>
          <polyline
            points="14,44 26,34 36,38 48,22 58,16"
            stroke="#3d6b89"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="26" cy="34" r="3" fill="#3d6b89" />
          <circle cx="48" cy="22" r="3" fill="#635596" />
          <circle cx="58" cy="16" r="3.5" fill="#3b7a64" />
          <line x1="12" y1="50" x2="60" y2="50" stroke="#7d7889" strokeWidth="1.5" />
        </svg>
      );

    default:
      return (
        <svg width="72" height="64" viewBox="0 0 72 64" fill="none" aria-hidden>
          <path
            d="M30 14H42M33 14V24L21 44C19.8 46 21.2 49 23.6 49H48.4C50.8 49 52.2 46 51 44L39 24V14"
            stroke="#635596"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path d="M25 39H47L50 45H22L25 39Z" fill="rgba(166,118,76,0.28)" />
          <circle cx="34" cy="34" r="2" fill="#3d6b89" />
          <circle cx="39" cy="30" r="1.5" fill="#a6764c" />
        </svg>
      );
  }
}

export function LabSelectionScreen({ onReplayIntro }: { onReplayIntro: () => void }) {
  const [transitionTarget, setTransitionTarget] = useState<LabTransitionConfig | null>(null);
  const [hoveredId, setHoveredId] = useState<string>('cpu');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  return (
    <div className="hub-layout">
      <HubSidebar
        activeId="labs"
        onReplayIntro={onReplayIntro}
        mobileOpen={mobileNavOpen}
        onCloseMobile={() => setMobileNavOpen(false)}
      />

      <div className="hub-main-stage labs-selection-stage" style={{ overflowY: 'auto' }}>
        <motion.div
          className="labs-selection-container"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
            <button
              type="button"
              className="hub-mobile-menu-btn"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
            >
              <Menu size={16} />
            </button>
            <div className="labs-selection-breadcrumb" style={{ marginBottom: 0 }}>Laboratories</div>
          </div>
          <h1 className="labs-selection-title">Choose a Laboratory</h1>
          <p className="labs-selection-sub">Interactive, hands-on virtualization experiments powered by the deterministic C++17 engine</p>

          <div className="storyboard-labs-grid">
            {LAB_TRANSITION_CONFIGS.map((lab, idx) => {
              const isHighlighted = hoveredId === lab.id || (hoveredId === 'cpu' && lab.featuredAmber);
              return (
                <motion.button
                  key={lab.id}
                  type="button"
                  className={`storyboard-lab-card ${isHighlighted ? 'amber-focus' : ''}`}
                  onMouseEnter={() => setHoveredId(lab.id)}
                  onClick={() => {
                    if (!transitionTarget) setTransitionTarget(lab);
                  }}
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.34, delay: idx * 0.04, ease: [0.22, 1, 0.36, 1] }}
                  whileTap={{ scale: 0.985 }}
                >
                  <div className="storyboard-lab-icon">
                    <LabCardIcon id={lab.id} />
                  </div>
                  <div className="storyboard-lab-name">{lab.cardTitle}</div>
                  <div className="storyboard-lab-desc">{lab.description}</div>
                </motion.button>
              );
            })}
          </div>
        </motion.div>

        {/* Screen 07: Lab-Specific Cinematic Transition Overlay */}
        <AnimatePresence>
          {transitionTarget && (
            <LabTransitionModal
              key={transitionTarget.id}
              labId={transitionTarget.id}
              labTitle={transitionTarget.introTitle}
              labShortTitle={transitionTarget.shortChipTitle}
              onComplete={() => {
                const targetPath = transitionTarget.path;
                setTransitionTarget(null);
                navigate(targetPath);
              }}
            />
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
