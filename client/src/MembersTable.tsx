import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api, fmtDate, ROSTER_KEYS, useMe, type Member } from './api';
import MemberForm from './MemberForm';
import Pagination from './Pagination';

export default function MembersTable() {
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(false);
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
        {isAdmin && <button onClick={() => setAdding(true)}>Add member</button>}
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
                  <td>{m.name}{m.role === 'admin' && <span className="muted"> (admin)</span>}</td>
                  <td>{m.title}</td>
                  <td>{m.email}</td>
                  <td>{m.phone ?? '—'}</td>
                  <td>{m.nextOnCall ? fmtDate(m.nextOnCall) : '—'}</td>
                  {isAdmin && (
                    <td className="actions">
                      {m.id !== me?.id && (
                        <button className="danger" aria-label={`Remove ${m.name}`} disabled={remove.isPending} onClick={() => onRemove(m)}>Remove</button>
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
      {adding && <MemberForm onClose={() => setAdding(false)} />}
    </section>
  );
}
