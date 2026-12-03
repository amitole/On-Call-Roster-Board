import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api, fmtDate, ROSTER_KEYS, useMe, type Member, type Shift } from './api';
import Pagination from './Pagination';

// mine: only the logged-in user's shifts (read-only section shown to non-admins)
// filter: only that member's shifts (picked in the members table); onClearFilter shows everyone again
export default function ShiftsTable({ onEdit, mine = false, filter, onClearFilter }: {
  onEdit?: (s: Shift) => void;
  mine?: boolean;
  filter?: Member | null;
  onClearFilter?: () => void;
}) {
  const [page, setPage] = useState(1);
  const queryClient = useQueryClient();
  const isAdmin = useMe().data?.role === 'admin' && !mine;
  const { data, isPending, isError } = useQuery({
    queryKey: ['shifts', mine ? 'mine' : 'all', filter?.id ?? null, page],
    queryFn: () => (mine ? api.myShifts(page) : api.shifts(page, filter?.id)),
    placeholderData: keepPreviousData,
  });

  const remove = useMutation({
    mutationFn: api.deleteShift,
    onSuccess: async () => {
      if (page > 1 && data?.items.length === 1) setPage(page - 1);
      await Promise.all(ROSTER_KEYS.map((k) => queryClient.invalidateQueries({ queryKey: [k] })));
    },
  });

  const onDelete = (s: Shift) => {
    if (confirm(`Delete the shift of ${s.memberName} (${fmtDate(s.startDate)} – ${fmtDate(s.endDate)})?`)) remove.mutate(s.id);
  };

  return (
    <section className="panel">
      <div className="panel-header">
        <h2 id={mine ? undefined : 'all-shifts'}>{mine ? 'My shifts' : filter ? `Shifts of ${filter.name}` : 'All shifts'}</h2>
        {filter && <button className="secondary" onClick={onClearFilter}>Show everyone</button>}
      </div>
      {isPending && <p>Loading…</p>}
      {isError && <p className="error">Failed to load shifts.</p>}
      {mine && data?.total === 0 && <p className="muted">You have no shifts.</p>}
      {remove.isError && <p className="error">Delete failed: {remove.error.message}</p>}
      {data && !(mine && data.total === 0) && (
        <>
          <table>
            <thead>
              <tr>
                {!mine && <th>Member</th>}<th>Start</th><th>End</th><th>Note</th>
                {isAdmin && <th><span className="visually-hidden">Actions</span></th>}
              </tr>
            </thead>
            <tbody>
              {data.items.map((s) => (
                <tr key={s.id} className={s.isToday ? 'today' : undefined}>
                  {!mine && <td>{s.memberName}</td>}
                  <td>{fmtDate(s.startDate)}</td>
                  <td>{fmtDate(s.endDate)}</td>
                  <td>{s.note ?? '—'}</td>
                  {isAdmin && (
                    <td className="actions">
                      <button aria-label={`Edit shift of ${s.memberName}`} onClick={() => onEdit?.(s)}>Edit</button>
                      <button className="danger" aria-label={`Delete shift of ${s.memberName}`} disabled={remove.isPending} onClick={() => onDelete(s)}>Delete</button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          <Pagination page={page} pageSize={data.pageSize} total={data.total} onChange={setPage} />
        </>
      )}
    </section>
  );
}
