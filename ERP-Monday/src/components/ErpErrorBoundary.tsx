import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface State {
  hasError: boolean;
  errorMessage: string;
}

export class ErpErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: unknown): State {
    return {
      hasError: true,
      errorMessage:
        error instanceof Error
          ? error.message
          : typeof error === 'string'
            ? error
            : 'Erreur inattendue dans ERP Parc Matériel.',
    };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo) {
    console.error('[ErpErrorBoundary]', error, info?.componentStack);
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div
        style={{
          minHeight: '300px',
          padding: '32px 20px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontFamily: "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif",
        }}
      >
        <div
          style={{
            maxWidth: '500px',
            width: '100%',
            backgroundColor: '#FFFFFF',
            borderRadius: '16px',
            border: '1.5px solid #FECACA',
            boxShadow: '0 12px 32px rgba(27, 69, 101, 0.1)',
            padding: '24px',
            display: 'flex',
            flexDirection: 'column',
            gap: '14px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div
              style={{
                width: '40px',
                height: '40px',
                borderRadius: '12px',
                backgroundColor: '#FEF2F2',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <AlertTriangle size={20} color="#DC2626" />
            </div>
            <div>
              <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 900, color: '#1B4565' }}>
                Une erreur est survenue dans l’ERP Matériel
              </h2>
              <p style={{ margin: '3px 0 0 0', fontSize: '12.5px', color: '#64748B' }}>
                Vous pouvez relancer l’affichage sans perdre vos données Monday.
              </p>
            </div>
          </div>
          {this.state.errorMessage && (
            <div
              style={{
                fontSize: '11.5px',
                color: '#991B1B',
                backgroundColor: '#FEF2F2',
                borderRadius: '8px',
                padding: '8px 10px',
                fontFamily: 'monospace',
                wordBreak: 'break-word',
              }}
            >
              {this.state.errorMessage}
            </div>
          )}
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, errorMessage: '' })}
            style={{
              alignSelf: 'flex-start',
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
        </div>
      </div>
    );
  }
}
