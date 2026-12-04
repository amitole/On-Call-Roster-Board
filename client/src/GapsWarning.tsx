import { useQuery } from '@tanstack/react-query';
import { api, fmtDate, type Gap } from './api';

// Admin-only: days from today on with nobody on call. Disappears once every day is covered.
// Clicking a range opens a new shift with those dates.
export default function GapsWarning({ onPick }: { onPick: (g: Gap) => void }) {
  const { data } = useQuery({ queryKey: ['gaps'], queryFn: api.gaps });
  if (!data?.length) return null;
  return (
    <section className="warning" role="status">
      <strong>Uncovered days: no one is on call. Click a range to assign someone.</strong>
      <ul>
        {data.map((g) => {
          const label = g.startDate === g.endDate ? fmtDate(g.startDate) : `${fmtDate(g.startDate)} – ${fmtDate(g.endDate)}`;
          return (
            <li key={g.startDate}>
              <button className="link" aria-label={`Add a shift for ${label}`} onClick={() => onPick(g)}>{label}</button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
