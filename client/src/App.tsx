import type { ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useMe } from './api';
import LoginPage from './LoginPage';

function RequireAuth({ children }: { children: ReactNode }) {
  const me = useMe();
  if (me.isError) return <Navigate to="/login" replace />;
  if (!me.data) return <p className="status">Loading…</p>;
  return children;
}

// Placeholder until the board is built.
const BoardPage = () => <main className="page">On-Call Roster</main>;

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/" element={<RequireAuth><BoardPage /></RequireAuth>} />
    </Routes>
  );
}
