import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, fmtDate, ROSTER_KEYS, ApiError, type Gap, type Shift } from './api';

type FieldErrors = Record<string, string[] | undefined>;

// The browser's date picker follows the OS locale (may be mm/dd); echo the pick as "Thu 03/12/2026"
const dayHint = (iso: string) =>
  iso && `${new Date(`${iso}T00:00`).toLocaleDateString('en-GB', { weekday: 'short' })} ${fmtDate(iso)}`;

// shift: edit it; prefill: a new shift with these dates (picked from the gaps warning)
export default function ShiftForm({ shift, prefill, onClose }: { shift?: Shift; prefill?: Gap; onClose: () => void }) {
  const queryClient = useQueryClient();
  const dialogRef = useRef<HTMLDialogElement>(null);
  // StrictMode runs effects twice in dev; showModal() throws if already open
  useEffect(() => {
    if (!dialogRef.current?.open) dialogRef.current?.showModal();
  }, []);
  const [memberId, setMemberId] = useState(shift ? String(shift.memberId) : '');
  const [startDate, setStartDate] = useState(shift?.startDate ?? prefill?.startDate ?? '');
  const [endDate, setEndDate] = useState(shift?.endDate ?? prefill?.endDate ?? '');
  const [note, setNote] = useState(shift?.note ?? '');
  const [clientError, setClientError] = useState('');
  const options = useQuery({ queryKey: ['memberOptions'], queryFn: api.memberOptions });

  const save = useMutation({
    mutationFn: () => {
      const body = { memberId: Number(memberId), startDate, endDate, note: note.trim() === '' ? null : note };
      return shift ? api.updateShift(shift.id, body) : api.createShift(body);
    },
    onSuccess: async () => {
      await Promise.all(ROSTER_KEYS.map((k) => queryClient.invalidateQueries({ queryKey: [k] })));
      onClose();
    },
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
    if (endDate < startDate) {
      setClientError('End date must not be before start date');
      return;
    }
    setClientError('');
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
        {clientError && <p className="error" role="alert">{clientError}</p>}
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
