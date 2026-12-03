import { useQuery } from '@tanstack/react-query';
import { api, fmtDate } from './api';

// Admin-only: days from today on with nobody on call. Disappears once every day is covered.
export default function GapsWarning() {
  const { data } = useQuery({ queryKey: ['gaps'], queryFn: api.gaps });
  if (!data?.length) return null;
  return (
    <section className="warning" role="alert">
      <strong>No one is on call on these days, assign someone:</strong>
      <ul>
        {data.map((g) => (
          <li key={g.startDate}>{g.startDate === g.endDate ? fmtDate(g.startDate) : `${fmtDate(g.startDate)} – ${fmtDate(g.endDate)}`}</li>
        ))}
      </ul>
    </section>
  );
}
