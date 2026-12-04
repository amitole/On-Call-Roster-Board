import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, ApiError, ROSTER_KEYS, useMe, type Member, type MemberInput } from './api';

type FieldErrors = Record<string, string[] | undefined>;

const empty: MemberInput = { name: '', email: '', phone: '', title: '', role: 'member', password: '' };

// member: edit that member (no password field); otherwise add a new one
export default function MemberForm({ member, onClose }: { member?: Member; onClose: () => void }) {
  const queryClient = useQueryClient();
  const dialogRef = useRef<HTMLDialogElement>(null);
  // StrictMode runs effects twice in dev; showModal() throws if already open
  useEffect(() => {
    if (!dialogRef.current?.open) dialogRef.current?.showModal();
  }, []);
  const [form, setForm] = useState<MemberInput>(member ? { ...member, phone: member.phone ?? '', password: '' } : empty);
  const isSelf = member?.id === useMe().data?.id;
  const set = (k: keyof MemberInput) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });

  const save = useMutation({
    mutationFn: () => {
      const { password, ...details } = { ...form, phone: form.phone?.trim() || null };
      return member ? api.updateMember(member.id, details) : api.createMember({ ...details, password });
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

  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.reset();
    save.mutate();
  };

  return (
    <dialog ref={dialogRef} className="dialog" aria-labelledby="member-form-title" onClose={onClose}>
      <form onSubmit={submit}>
        <h2 id="member-form-title">{member ? 'Edit team member' : 'Add team member'}</h2>
        <label>
          Name
          <input autoFocus required maxLength={100} value={form.name} aria-invalid={invalid('name')} onChange={set('name')} />
          {fieldError('name')}
        </label>
        <label>
          Email
          <input type="email" required value={form.email} aria-invalid={invalid('email')} onChange={set('email')} />
          {fieldError('email')}
        </label>
        <label>
          Phone
          <input type="tel" maxLength={30} value={form.phone ?? ''} aria-invalid={invalid('phone')} onChange={set('phone')} />
          {fieldError('phone')}
        </label>
        <label>
          Title
          <input required maxLength={100} placeholder="e.g. Backend Engineer" value={form.title} aria-invalid={invalid('title')} onChange={set('title')} />
          {fieldError('title')}
        </label>
        <label>
          Role
          <select value={form.role} aria-invalid={invalid('role')} onChange={set('role')} disabled={isSelf}>
            <option value="member">Member (view only)</option>
            <option value="admin">Admin (can edit the roster)</option>
          </select>
          {isSelf && <span className="hint">You can't change your own role</span>}
          {fieldError('role')}
        </label>
        {!member && <label>
          Initial password
          <input type="password" required minLength={8} maxLength={72} autoComplete="new-password" value={form.password} aria-invalid={invalid('password')} onChange={set('password')} />
          {fieldError('password')}
        </label>}
        {/* The general message only when no field shows its own error */}
        {save.isError && Object.keys(fieldErrors).length === 0 && <p className="error" role="alert">{save.error.message}</p>}
        <div className="form-actions">
          <button type="button" className="secondary" onClick={onClose}>Cancel</button>
          <button type="submit" disabled={save.isPending}>{save.isPending ? 'Saving…' : member ? 'Save' : 'Add member'}</button>
        </div>
      </form>
    </dialog>
  );
}
