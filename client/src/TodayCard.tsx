import { useQuery } from '@tanstack/react-query';
import { api } from './api';

export default function TodayCard() {
  const { data, isPending, isError } = useQuery({ queryKey: ['today'], queryFn: api.today });
  return (
    <section className="panel today-card">
      <h2>On call today</h2>
      {isPending && <p>Loading…</p>}
      {isError && <p className="error">Failed to load today's on-call.</p>}
      {data && data.length === 0 && <p className="today-empty" role="status">No one is on call today</p>}
      {data && data.length > 0 && (
        <ul className="today-list">
          {data.map((s) => (
            <li key={s.id}>
              <strong className="today-name">{s.memberName}</strong> <span className="muted">{s.memberTitle}</span>
              <div>
                {s.memberPhone && <><a className="today-phone" href={`tel:${s.memberPhone}`}>{s.memberPhone}</a> · </>}<a href={`mailto:${s.memberEmail}`}>{s.memberEmail}</a>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
