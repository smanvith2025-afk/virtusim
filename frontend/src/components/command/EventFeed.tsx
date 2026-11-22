import { useEngine } from '../../state/engineStore';
import { eventColor } from '../../theme/stateColors';
import { Panel } from '../ui/Panel';

export function EventFeed() {
  const events = useEngine((s) => s.events);
  const shown = events.slice(-200).reverse();
  return (
    <Panel title="Engine event stream" flush meta={<span>{events.length} in window</span>}>
      <div className="feed" role="log" aria-live="polite">
        {shown.length === 0 && <div className="empty-row">Waiting for engine events…</div>}
        {shown.map((e) => (
          <div className="ev" key={e.seq}>
            <span className="t">#{e.seq}</span>
            <span className="t">t{e.tick}</span>
            <span className="ty" style={{ color: eventColor(e.type) }}>
              {e.type}
            </span>
            <span className="d" title={e.detail}>
              {e.detail}
            </span>
          </div>
        ))}
      </div>
    </Panel>
  );
}
