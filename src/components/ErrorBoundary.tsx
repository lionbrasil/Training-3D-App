import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  fallbackTitle?: string;
  fallbackDescription?: string;
  compact?: boolean;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage:
        error instanceof Error
          ? error.message
          : 'Erro inesperado durante a renderização deste módulo.',
    };
  }

  componentDidCatch(error: unknown) {
    console.error('[LionMining ErrorBoundary]', error);
  }

  private handleReset = () => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div
        role="alert"
        className={`${
          this.props.compact ? 'p-6 min-h-[260px]' : 'min-h-screen p-6'
        } flex items-center justify-center bg-[#0B1320] text-[#E9EDF2]`}
      >
        <div className="max-w-md w-full rounded-2xl bg-[#131E2E] border border-[#2A394E] p-6 text-center space-y-4 shadow-xl">
          <div className="w-12 h-12 rounded-xl bg-amber-500/15 border border-amber-500/40 flex items-center justify-center mx-auto">
            <AlertTriangle className="w-6 h-6 text-[#F28C28]" />
          </div>
          <div className="space-y-1.5">
            <h2 className="font-display text-base font-bold text-white">
              {this.props.fallbackTitle || 'Ocorreu uma falha inesperada'}
            </h2>
            <p className="text-xs text-[#9FB0C7] leading-relaxed">
              {this.props.fallbackDescription ||
                'Não se preocupe — os seus dados locais permanecem preservados. Tente restaurar o módulo.'}
            </p>
            {this.state.errorMessage && (
              <p className="text-[11px] font-mono text-red-300 bg-red-950/40 border border-red-900/60 rounded-lg p-2 break-words">
                {this.state.errorMessage}
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-2 justify-center">
            <button
              type="button"
              onClick={this.handleReset}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-[#F28C28] hover:bg-[#e07d1d] text-[#101B2D] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              Tentar Novamente
            </button>
            {!this.props.compact && (
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-[#2A394E] bg-[#1B2738] text-white text-xs font-semibold cursor-pointer"
              >
                Recarregar Página
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }
}
