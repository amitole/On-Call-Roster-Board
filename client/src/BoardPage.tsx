import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, useMe, type Gap, type Member, type Shift } from './api';
import GapsWarning from './GapsWarning';
import MembersTable from './MembersTable';
import ShiftForm from './ShiftForm';
import ShiftsTable from './ShiftsTable';
import TodayCard from './TodayCard';

export default function BoardPage() {
  const me = useMe().data;
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [loggingOut, setLoggingOut] = useState(false);
  // shift: edit it; prefill: new shift with these dates; {}: blank new shift
  const [editing, setEditing] = useState<{ shift?: Shift; prefill?: Gap } | null>(null);
  const [filterId, setFilterId] = useState<number | null>(null);

  const showShiftsOf = (m: Member) => {
    setFilterId(m.id);
    document.getElementById('all-shifts')?.scrollIntoView({ behavior: 'smooth' });
  };

  const logout = async () => {
    setLoggingOut(true);
    try {
      await api.logout();
    } catch {
      // the session may already be gone; leave either way
    } finally {
      queryClient.clear();
      navigate('/login');
    }
  };

  return (
    <main className="page">
      <header className="header">
        <h1>On-Call Roster</h1>
        <div className="header-user">
          <span>{me?.name}</span>
          <span className="badge">{me?.role === 'admin' ? 'Admin' : 'View only'}</span>
          <button className="secondary" disabled={loggingOut} onClick={logout}>Log out</button>
        </div>
      </header>
      {me?.role === 'admin' && <GapsWarning onPick={(prefill) => setEditing({ prefill })} />}
      <TodayCard />
      {me?.role === 'member' && <ShiftsTable mine />}
      {/* key: a new filter starts again from page 1 */}
      <ShiftsTable key={filterId ?? 'all'} onAdd={() => setEditing({})} onEdit={(shift) => setEditing({ shift })} filterId={filterId} onClearFilter={() => setFilterId(null)} />
      <MembersTable onSelect={showShiftsOf} />
      {editing && <ShiftForm key={editing.shift?.id ?? editing.prefill?.startDate ?? 'new'} {...editing} onClose={() => setEditing(null)} />}
    </main>
  );
}
