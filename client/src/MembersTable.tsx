import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from './api';
import Pagination from './Pagination';

export default function MembersTable() {
  const [page, setPage] = useState(1);
  const { data, isPending, isError } = useQuery({
    queryKey: ['members', page],
    queryFn: () => api.members(page),
    placeholderData: keepPreviousData,
  });

  return (
    <section className="panel">
      <h2>Team members</h2>
      {isPending && <p>Loading…</p>}
      {isError && <p className="error">Failed to load members.</p>}
      {data && (
        <>
          <table>
            <thead>
              <tr><th>Name</th><th>Title</th><th>Email</th><th>Phone</th><th>Next on-call</th></tr>
            </thead>
            <tbody>
              {data.items.map((m) => (
                <tr key={m.id}>
                  <td>{m.name}</td>
                  <td>{m.title}</td>
                  <td>{m.email}</td>
                  <td>{m.phone ?? '—'}</td>
                  <td>{m.nextOnCall ?? '—'}</td>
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
