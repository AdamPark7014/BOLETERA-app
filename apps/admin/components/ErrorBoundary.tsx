'use client';

import { Component, type ErrorInfo, type ReactNode } from 'react';
import { enviarFalla, fallaDe } from '@boletera/shared';
import { BlackTicketRoot, TicketButton, TicketState } from '@boletera/ui';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';

type Props = { children: ReactNode };
type State = { error: Error | null };

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Error no controlado en el panel administrativo', error, info);
    enviarFalla(API, fallaDe('panel', 'pantalla', error, { ruta: window.location.pathname }));
  }

  render(): ReactNode {
    if (!this.state.error) return this.props.children;
    // El texto técnico del error queda en la consola; la pantalla no lo muestra.
    return (
      <BlackTicketRoot density="admin">
        <main
          style={{
            minHeight: '100vh',
            display: 'grid',
            placeItems: 'center',
            padding: 24,
            background: 'var(--ink)',
            color: 'var(--text)',
          }}
        >
          <TicketState
            kind="error"
            title="No pudimos mostrar esta pantalla"
            action={
              <TicketButton
                onClick={() => {
                  this.setState({ error: null });
                  window.location.reload();
                }}
              >
                Reintentar
              </TicketButton>
            }
          />
        </main>
      </BlackTicketRoot>
    );
  }
}
