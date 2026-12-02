import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { ApiError } from './api';
import App from './App';
import './styles.css';

// An expired session on any call except /me itself refetches /me (now 401), so RequireAuth redirects to /login.
const onError = (error: Error, queryKey?: readonly unknown[]) => {
  if (error instanceof ApiError && error.status === 401 && queryKey?.[0] !== 'me') {
    void queryClient.invalidateQueries({ queryKey: ['me'] });
  }
};

const queryClient: QueryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: (n, err) => !(err instanceof ApiError && err.status < 500) && n < 2 },
  },
  queryCache: new QueryCache({ onError: (error, query) => onError(error, query.queryKey) }),
  mutationCache: new MutationCache({ onError: (error) => onError(error) }),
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
