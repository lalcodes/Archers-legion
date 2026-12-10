import '@fontsource-variable/inter';
import './styles/tokens.css';
import { Component, StrictMode, type ErrorInfo, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { ThemeProvider } from './lib/theme';
import { SportProfileProvider } from './modules/SportProfileContext';
import { AuthProvider } from './lib/auth';
import { App } from './App';
import { clearLegacyFirestoreCache } from './lib/firebase';
import { AppUpdate } from './components/layout/AppUpdate';

class ErrorBoundary extends Component<
  { children: ReactNode },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('App render error:', error, info);
  }

  render() {
    if (this.state.error) {
      return (
        <div style={{ padding: '1.5rem', fontFamily: 'system-ui, sans-serif' }}>
          <h1 style={{ fontSize: '1.25rem', fontWeight: 700 }}>Something went wrong</h1>
          <p style={{ marginTop: '0.5rem', color: '#991b1b' }}>
            {this.state.error.message}
          </p>
        </div>
      );
    }
    return this.props.children;
  }
}

void clearLegacyFirestoreCache.finally(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <ErrorBoundary>
        <ThemeProvider>
          <SportProfileProvider>
            <AuthProvider>
              <AppUpdate><App /></AppUpdate>
            </AuthProvider>
          </SportProfileProvider>
        </ThemeProvider>
    </ErrorBoundary>
    </StrictMode>
  );
});
