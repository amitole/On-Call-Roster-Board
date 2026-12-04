import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, fmtDate, ApiError, type Gap, type Shift } from './api';

type FieldErrors = Record<string, string[] | undefined>;

// The browser's date picker follows the OS locale (may be mm/dd); echo the pick as "Thu 03/12/2026"
const dayHint = (iso: string) =>
  iso && `${new Date(`${iso}T00:00`).toLocaleDateString('en-GB', { weekday: 'short' })} ${fmtDate(iso)}`;

const MAX_SHIFT_DAYS = 31; // same limit as the server
// A gap can be longer than one shift may be: prefill only the first 31 days of it
const capEnd = ({ startDate, endDate }: Gap) => {
  const max = new Date(Date.parse(startDate) + (MAX_SHIFT_DAYS - 1) * 86_400_000).toISOString().slice(0, 10);
  return endDate < max ? endDate : max;
};

// shift: edit it; prefill: a new shift with these dates (picked from the gaps warning)
export default function ShiftForm({ shift, prefill, onClose }: { shift?: Shift; prefill?: Gap; onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  // StrictMode runs effects twice in dev; showModal() throws if already open
  useEffect(() => {
    if (!dialogRef.current?.open) dialogRef.current?.showModal();
  }, []);
  const [memberId, setMemberId] = useState(shift ? String(shift.memberId) : '');
  const [startDate, setStartDate] = useState(shift?.startDate ?? prefill?.startDate ?? '');
  const [endDate, setEndDate] = useState(shift?.endDate ?? (prefill ? capEnd(prefill) : ''));
  const [note, setNote] = useState(shift?.note ?? '');
  const options = useQuery({ queryKey: ['memberOptions'], queryFn: api.memberOptions });

  const save = useMutation({
    mutationFn: () => {
      const body = { memberId: Number(memberId), startDate, endDate, note: note.trim() === '' ? null : note };
      return shift ? api.updateShift(shift.id, body) : api.createShift(body);
    },
    onSuccess: onClose,
  });

  const fieldErrors: FieldErrors =
    save.error instanceof ApiError
      ? ((save.error.details as { fieldErrors?: FieldErrors } | undefined)?.fieldErrors ?? {})
      : {};
  const fieldError = (name: string) => fieldErrors[name]?.map((m) => <span key={m} className="error">{m}</span>);
  const invalid = (name: string) => (fieldErrors[name] ? true : undefined);

  const pickStart = (v: string) => {
    setStartDate(v);
    if (v && (!endDate || endDate < v)) setEndDate(v);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.reset();
    save.mutate();
  };

  return (
    <dialog ref={dialogRef} className="dialog" aria-labelledby="shift-form-title" onClose={onClose}>
      <form onSubmit={submit}>
        <h2 id="shift-form-title">{shift ? 'Edit shift' : 'Add shift'}</h2>
        <label>
          Member
          <select autoFocus required aria-invalid={invalid('memberId')} value={memberId} onChange={(e) => setMemberId(e.target.value)}>
            <option value="" disabled>Select a member</option>
            {options.data?.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
          {fieldError('memberId')}
        </label>
        <label>
          Start date
          <input type="date" required aria-invalid={invalid('startDate')} value={startDate} onChange={(e) => pickStart(e.target.value)} />
          <span className="hint">{dayHint(startDate)}</span>
          {fieldError('startDate')}
        </label>
        <label>
          End date
          <input type="date" required min={startDate || undefined} aria-invalid={invalid('endDate')} value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          <span className="hint">{dayHint(endDate)}</span>
          {fieldError('endDate')}
        </label>
        <label>
          Note
          <textarea rows={3} aria-invalid={invalid('note')} value={note} onChange={(e) => setNote(e.target.value)} />
          {fieldError('note')}
        </label>
        {options.isError && <p className="error" role="alert">Failed to load members.</p>}
        {/* The general message only when no field shows its own error */}
        {save.isError && Object.keys(fieldErrors).length === 0 && <p className="error" role="alert">{save.error.message}</p>}
        <div className="form-actions">
          <button type="button" className="secondary" onClick={onClose}>Cancel</button>
          <button type="submit" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </dialog>
  );
}
