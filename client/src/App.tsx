import type { ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { ApiError, useMe } from './api';
import BoardPage from './BoardPage';
import LoginPage from './LoginPage';

function RequireAuth({ children }: { children: ReactNode }) {
  const me = useMe();
  // Only a 401 means "logged out"; a server or network error shouldn't bounce the user to the login page
  if (me.error instanceof ApiError && me.error.status === 401) return <Navigate to="/login" replace />;
  if (me.isError)
    return (
      <p className="status">
        Can't reach the server. <button onClick={() => me.refetch()} disabled={me.isFetching}>Retry</button>
      </p>
    );
  if (!me.data) return <p className="status">Loading…</p>;
  return children;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/" element={<RequireAuth><BoardPage /></RequireAuth>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
