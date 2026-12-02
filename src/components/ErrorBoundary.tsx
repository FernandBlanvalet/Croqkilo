import React from 'react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'Une erreur inattendue est survenue.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      let friendly = 'Une erreur technique s’est produite lors du chargement des données.';
      try {
        const parsed = JSON.parse(this.state.message);
        if (parsed?.error?.includes('Missing or insufficient permissions')) {
          friendly = 'Accès refusé par les règles de sécurité Firestore pour cette opération.';
        } else if (parsed?.error?.includes('Quota exceeded')) {
          friendly = 'Le quota journalier de la base de données a été atteint. Il sera réinitialisé demain.';
        }
      } catch {
        // plain text error message
      }

      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-white border border-slate-200 rounded-xl p-8">
            <h1 className="font-display text-2xl font-semibold text-slate-900 mb-2">
              Croqkilo Bastogne
            </h1>
            <p className="text-slate-600 text-sm leading-relaxed mb-6">{friendly}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 text-sm font-medium text-white bg-green-800 hover:bg-green-900 rounded-lg transition-colors"
            >
              Recharger l&apos;application
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
