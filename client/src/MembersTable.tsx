import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api, fmtDate, ROSTER_KEYS, useMe, type Member } from './api';
import { EditIcon, TrashIcon } from './Icons';
import MemberForm from './MemberForm';
import Pagination from './Pagination';

// onSelect: show that member's shifts in the shifts table
export default function MembersTable({ onSelect }: { onSelect: (m: Member) => void }) {
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Member | 'new' | null>(null);
  const queryClient = useQueryClient();
  const me = useMe().data;
  const isAdmin = me?.role === 'admin';
  const { data, isPending, isError } = useQuery({
    queryKey: ['members', page],
    queryFn: () => api.members(page),
    placeholderData: keepPreviousData,
  });

  const remove = useMutation({
    mutationFn: api.deleteMember,
    onSuccess: async () => {
      if (page > 1 && data?.items.length === 1) setPage(page - 1);
      await Promise.all(ROSTER_KEYS.map((k) => queryClient.invalidateQueries({ queryKey: [k] })));
    },
  });

  const onRemove = (m: Member) => {
    if (confirm(`Remove ${m.name} from the team? All of their shifts will be deleted too.`)) remove.mutate(m.id);
  };

  return (
    <section className="panel">
      <div className="panel-header">
        <h2>Team members</h2>
        {isAdmin && <button onClick={() => setEditing('new')}>Add member</button>}
      </div>
      {isPending && <p>Loading…</p>}
      {isError && <p className="error">Failed to load members.</p>}
      {remove.isError && <p className="error">Remove failed: {remove.error.message}</p>}
      {data && (
        <>
          <table>
            <thead>
              <tr>
                <th>Name</th><th>Title</th><th>Email</th><th>Phone</th><th>Next on-call</th>
                {isAdmin && <th><span className="visually-hidden">Actions</span></th>}
              </tr>
            </thead>
            <tbody>
              {data.items.map((m) => (
                <tr key={m.id}>
                  <td>
                    <button className="link" title="Show their shifts" onClick={() => onSelect(m)}>{m.name}</button>
                    {m.role === 'admin' && <span className="muted"> (admin)</span>}
                  </td>
                  <td>{m.title}</td>
                  <td>{m.email}</td>
                  <td>{m.phone ?? '—'}</td>
                  <td>{m.nextOnCall ? fmtDate(m.nextOnCall) : '—'}</td>
                  {isAdmin && (
                    <td className="actions">
                      <button className="icon" aria-label={`Edit ${m.name}`} data-tip="Edit member" onClick={() => setEditing(m)}><EditIcon /></button>
                      {m.id !== me?.id && (
                        <button className="icon danger" aria-label={`Remove ${m.name}`} data-tip="Remove member" disabled={remove.isPending} onClick={() => onRemove(m)}><TrashIcon /></button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          <Pagination page={page} pageSize={data.pageSize} total={data.total} onChange={setPage} />
        </>
      )}
      {editing && (
        <MemberForm key={editing === 'new' ? 'new' : editing.id} member={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />
      )}
    </section>
  );
}
