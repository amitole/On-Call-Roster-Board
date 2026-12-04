import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { ApiError } from './api';
import App from './App';
import './styles.css';

// An expired session on any call except /me itself resets /me: its cached user is dropped and the refetch
// (now 401) makes RequireAuth redirect to /login. invalidate would keep the stale user, and LoginPage would
// send it straight back to the board in a loop.
// A wrong password is a 401 too, but there is no session to reset.
// A 403 means our role changed (e.g. demoted while the board is open): refetch /me so admin buttons disappear.
const onError = (error: Error, queryKey?: readonly unknown[]) => {
  if (!(error instanceof ApiError) || queryKey?.[0] === 'me') return;
  if (error.status === 401 && error.code !== 'INVALID_CREDENTIALS') void queryClient.resetQueries({ queryKey: ['me'] });
  if (error.status === 403) void queryClient.invalidateQueries({ queryKey: ['me'] });
};

const queryClient: QueryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: (n, err) => !(err instanceof ApiError && err.status < 500) && n < 2 },
  },
  queryCache: new QueryCache({ onError: (error, query) => onError(error, query.queryKey) }),
  // Any successful write can change every view (shifts, today, gaps, members, me): refresh them all.
  // Returning the promise makes the mutation wait for it, so a form closes on fresh data.
  mutationCache: new MutationCache({ onSuccess: () => queryClient.invalidateQueries(), onError: (error) => onError(error) }),
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
