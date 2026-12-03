import { useEffect } from 'react';

type Props = { page: number; pageSize: number; total: number; onChange: (p: number) => void };

export default function Pagination({ page, pageSize, total, onChange }: Props) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  // The total can shrink under us (rows deleted elsewhere): don't stay on a page that no longer exists
  useEffect(() => {
    if (page > pages) onChange(pages);
  }, [page, pages, onChange]);
  return (
    <div className="pagination">
      <button disabled={page <= 1} onClick={() => onChange(page - 1)}>Prev</button>
      <span>Page {page} of {pages}</span>
      <button disabled={page >= pages} onClick={() => onChange(page + 1)}>Next</button>
    </div>
  );
}
