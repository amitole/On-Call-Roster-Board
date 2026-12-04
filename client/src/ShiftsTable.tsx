import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api, fmtDate, ROSTER_KEYS, useMe, type Shift } from './api';
import { EditIcon, TrashIcon } from './Icons';
import Pagination from './Pagination';

// mine: only the logged-in user's shifts (read-only section shown to non-admins)
// filterId: only that member's shifts (picked in the members table); onClearFilter shows everyone again
export default function ShiftsTable({ onAdd, onEdit, mine = false, filterId, onClearFilter }: {
  onAdd?: () => void;
  onEdit?: (s: Shift) => void;
  mine?: boolean;
  filterId?: number | null;
  onClearFilter?: () => void;
}) {
  const [page, setPage] = useState(1);
  const queryClient = useQueryClient();
  const isAdmin = useMe().data?.role === 'admin' && !mine;
  // The name comes from the live member list, so a rename shows up and a removed member clears the filter
  const options = useQuery({ queryKey: ['memberOptions'], queryFn: api.memberOptions, enabled: filterId != null });
  const filterName = options.data?.find((m) => m.id === filterId)?.name;
  useEffect(() => {
    if (filterId != null && options.isSuccess && !filterName) onClearFilter?.();
  }, [filterId, options.isSuccess, filterName, onClearFilter]);

  const { data, isPending, isError } = useQuery({
    queryKey: ['shifts', mine ? 'mine' : 'all', filterId ?? null, page],
    queryFn: () => (mine ? api.myShifts(page) : api.shifts(page, filterId ?? undefined)),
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
        <h2 id={mine ? undefined : 'all-shifts'}>{mine ? 'My shifts' : filterId != null ? `Shifts of ${filterName ?? '…'}` : 'All shifts'}</h2>
        <div className="panel-buttons">
          {filterId != null && <button className="secondary" onClick={onClearFilter}>Show all shifts</button>}
          {isAdmin && onAdd && <button onClick={onAdd}>Add shift</button>}
        </div>
      </div>
      {isPending && <p>Loading…</p>}
      {isError && <p className="error">Failed to load shifts.</p>}
      {data?.total === 0 && <p className="muted">{mine ? 'You have no shifts.' : filterId != null ? 'No shifts for this member.' : 'No shifts yet.'}</p>}
      {remove.isError && <p className="error">Delete failed: {remove.error.message}</p>}
      {data && data.total > 0 && (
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
                      <button className="icon" aria-label={`Edit shift of ${s.memberName}`} data-tip="Edit shift" onClick={() => onEdit?.(s)}><EditIcon /></button>
                      <button className="icon danger" aria-label={`Delete shift of ${s.memberName}`} data-tip="Delete shift" disabled={remove.isPending} onClick={() => onDelete(s)}><TrashIcon /></button>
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
