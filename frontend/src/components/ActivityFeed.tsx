import { FeedEvent } from "../api";
import { eventText, formatMoney, timeAgo } from "../format";
import { useNow } from "../hooks";

export function ActivityFeed({ events, onOpen }: { events: FeedEvent[]; onOpen: (paymentId: string) => void }) {
  const now = useNow(5000);
  return (
    <aside className="panel feed" aria-label="Recent activity">
      <div className="panel-head"><h2>Activity</h2></div>
      {events.length === 0 ? <p className="muted small-text pad">Payment activity will appear here as it happens.</p> : (
        <ol>
          {events.map((e) => (
            <li key={e.id}>
              <button className={`feed-item ev-${e.type}`} onClick={() => onOpen(e.payment_id)}>
                <i />
                <span className="feed-text">
                  <b>{e.merchant}</b> {eventText(e.type)}{e.amount != null && <> <b>{formatMoney(e.amount, e.currency)}</b></>}
                </span>
                <time className="muted small-text">{timeAgo(e.at, now)}</time>
              </button>
            </li>
          ))}
        </ol>
      )}
    </aside>
  );
}
