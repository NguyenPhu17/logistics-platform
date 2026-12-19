import { AuthProvider } from './contexts';
import { AppRouter } from './routes/AppRouter';

export function App() {
  return (
    <AuthProvider>
      <AppRouter />
    </AuthProvider>
  );
}
