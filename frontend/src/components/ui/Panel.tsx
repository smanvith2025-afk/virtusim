import type { ReactNode } from 'react';

export function Panel(props: { title: string; meta?: ReactNode; tag?: ReactNode; flush?: boolean; children: ReactNode; className?: string }) {
  return (
    <section className={`panel ${props.className ?? ''}`}>
      <header className="panel-head">
        <h2>{props.title}</h2>
        {props.tag}
        {props.meta !== undefined && <div className="meta">{props.meta}</div>}
      </header>
      <div className={`panel-body ${props.flush ? 'flush' : ''}`}>{props.children}</div>
    </section>
  );
}

export function StateBadge({ label, color }: { label: string; color: string }) {
  return (
    <span className="state" style={{ color }}>
      <i style={{ background: color }} />
      {label}
    </span>
  );
}
