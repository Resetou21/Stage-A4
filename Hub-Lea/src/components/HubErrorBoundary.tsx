import React from 'react';

interface Props {
  children: React.ReactNode;
  hubName?: string;
}

interface State {
  hasError: boolean;
  errorMessage: string;
}

export class HubErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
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
            : 'Erreur inattendue lors du chargement de ce module.',
    };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo) {
    console.error(`[${this.props.hubName || 'Hub'}ErrorBoundary]`, error, info?.componentStack);
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div
        style={{
          minHeight: '280px',
          padding: '32px 20px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontFamily: "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif",
        }}
      >
        <div
          style={{
            maxWidth: '480px',
            width: '100%',
            backgroundColor: '#FFFFFF',
            borderRadius: '16px',
            border: '1.5px solid #FECACA',
            boxShadow: '0 12px 32px rgba(27, 69, 101, 0.1)',
            padding: '22px 24px',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
          }}
        >
          <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 900, color: '#1B4565' }}>
            Une erreur est survenue ({this.props.hubName || 'Hub Facility'})
          </h2>
          <p style={{ margin: 0, fontSize: '12.5px', color: '#64748B' }}>
            Vos données Monday sont intactes. Cliquez ci-dessous pour relancer l’affichage.
          </p>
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
            Réessayer
          </button>
        </div>
      </div>
    );
  }
}
