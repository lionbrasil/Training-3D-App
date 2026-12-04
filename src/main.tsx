import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';

registerSW({
  immediate: true,
  onOfflineReady() {
    console.info('LION MINING TRAINING pronto para operação offline.');
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary
      fallbackTitle="Falha ao renderizar LION MINING TRAINING"
      fallbackDescription="Os seus arquivos locais estão protegidos. Clique em Tentar Novamente ou Recarregar Página."
    >
      <App />
    </ErrorBoundary>
  </StrictMode>
);
