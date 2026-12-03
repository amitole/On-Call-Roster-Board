import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, useMe, type Member, type Shift } from './api';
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
  const [editing, setEditing] = useState<Shift | 'new' | null>(null);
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
          <button disabled={loggingOut} onClick={logout}>Logout</button>
        </div>
      </header>
      {me?.role === 'admin' && <GapsWarning />}
      <TodayCard />
      {me?.role === 'admin' && <button className="add" onClick={() => setEditing('new')}>Add shift</button>}
      {me?.role === 'member' && <ShiftsTable mine />}
      {/* key: a new filter starts again from page 1 */}
      <ShiftsTable key={filterId ?? 'all'} onEdit={setEditing} filterId={filterId} onClearFilter={() => setFilterId(null)} />
      <MembersTable onSelect={showShiftsOf} />
      {editing && <ShiftForm key={editing === 'new' ? 'new' : editing.id} shift={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </main>
  );
}
