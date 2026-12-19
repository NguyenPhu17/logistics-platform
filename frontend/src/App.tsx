import { AuthProvider, RealtimeProvider, ToastProvider } from './contexts';
import { AppRouter } from './routes/AppRouter';

export function App() {
  return (
    <AuthProvider>
      <ToastProvider>
        <RealtimeProvider>
          <AppRouter />
        </RealtimeProvider>
      </ToastProvider>
    </AuthProvider>
  );
}
