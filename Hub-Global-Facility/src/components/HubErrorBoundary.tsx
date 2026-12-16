import React from 'react';
import { AlertTriangle, Home, RefreshCw } from 'lucide-react';

interface HubErrorBoundaryProps {
  children: React.ReactNode;
  resetKey?: string;
  onGoHome?: () => void;
  title?: string;
}

interface HubErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

/**
 * Empêche qu'une erreur JavaScript dans un module ne provoque un écran blanc sur tout le Hub Global.
 * Se réinitialise automatiquement dès que `resetKey` (vue active) change.
 */
export default class HubErrorBoundary extends React.Component<
  HubErrorBoundaryProps,
  HubErrorBoundaryState
> {
  constructor(props: HubErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: unknown): HubErrorBoundaryState {
    const msg =
      error instanceof Error
        ? error.message
        : typeof error === 'string'
          ? error
          : 'Erreur inattendue lors du rendu de ce module.';
    return { hasError: true, errorMessage: msg };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo) {
    console.error('[HubErrorBoundary]', error, info?.componentStack);
  }

  componentDidUpdate(prevProps: HubErrorBoundaryProps) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, errorMessage: '' });
    }
  }

  handleRetry = () => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div
        style={{
          padding: '40px 20px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: '100%',
          minHeight: '320px',
          boxSizing: 'border-box',
        }}
      >
        <div
          style={{
            maxWidth: '520px',
            width: '100%',
            backgroundColor: '#FFFFFF',
            borderRadius: '18px',
            border: '1.5px solid #FECACA',
            boxShadow: '0 14px 36px rgba(27, 69, 101, 0.1)',
            padding: '24px 26px',
            display: 'flex',
            flexDirection: 'column',
            gap: '14px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div
              style={{
                width: '42px',
                height: '42px',
                borderRadius: '12px',
                backgroundColor: '#FEF2F2',
                border: '1px solid #FECACA',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <AlertTriangle size={20} color="#DC2626" />
            </div>
            <div>
              <h2
                style={{
                  margin: 0,
                  fontFamily: "'Ruda', sans-serif",
                  fontSize: '16.5px',
                  fontWeight: 900,
                  color: '#1B4565',
                }}
              >
                {this.props.title || 'Ce module a rencontré une erreur'}
              </h2>
              <p style={{ margin: '3px 0 0 0', fontSize: '12.5px', color: '#64748B' }}>
                Le reste de l’Intranet reste intact. Vous pouvez relancer ce module ou revenir à l’accueil.
              </p>
            </div>
          </div>

          {this.state.errorMessage && (
            <div
              style={{
                fontSize: '11.5px',
                color: '#991B1B',
                backgroundColor: '#FEF2F2',
                border: '1px solid #FEE2E2',
                borderRadius: '10px',
                padding: '9px 12px',
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                wordBreak: 'break-word',
              }}
            >
              {this.state.errorMessage}
            </div>
          )}

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={this.handleRetry}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '8px 14px',
                borderRadius: '10px',
                border: 'none',
                backgroundColor: '#1B4565',
                color: '#FFFFFF',
                fontSize: '12.5px',
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              <RefreshCw size={13} />
              <span>Réessayer</span>
            </button>
            {this.props.onGoHome && (
              <button
                type="button"
                onClick={() => {
                  this.setState({ hasError: false, errorMessage: '' });
                  this.props.onGoHome?.();
                }}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '8px 14px',
                  borderRadius: '10px',
                  border: '1px solid #B7D8EA',
                  backgroundColor: '#EBF6FC',
                  color: '#1B4565',
                  fontSize: '12.5px',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                <Home size={13} />
                <span>Retour à l’accueil</span>
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }
}
