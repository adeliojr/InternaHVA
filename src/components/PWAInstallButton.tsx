import React, { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC<{ variant?: 'compact' | 'card' }> = ({
  variant = 'compact',
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  };

  // In header/compact mode, always show native install button when installable or on iOS;
  // in card mode (e.g., DataManagementModal), always show either native install or manual guide.
  if (variant === 'compact' && !isInstallable && !isIOS) {
    return null;
  }

  return (
    <>
      {variant === 'card' ? (
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/pwa-192x192.png"
              alt="Ícone Internação Vet HVA"
              referrerPolicy="no-referrer"
              className="h-11 w-11 rounded-xl border border-slate-200 shrink-0 object-cover"
            />
            <div className="min-w-0">
              <div className="text-sm font-semibold text-slate-900">Aplicativo Instalável (PWA)</div>
              <div className="text-xs text-slate-500">
                {isInstallable
                  ? 'Instale na área de trabalho ou tela inicial com ícone próprio'
                  : 'Adicione à tela inicial do celular ou computador'}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClick}
            className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{isIOS ? 'Como Instalar' : 'Instalar App'}</span>
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={handleClick}
          className="px-3 py-2 border border-emerald-600 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
        >
          <Download className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">{isIOS ? 'Instalar no iPhone' : 'Instalar App'}</span>
          <span className="sm:hidden">Instalar</span>
        </button>
      )}

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          onClick={(ev) => {
            if (ev.target === ev.currentTarget) setShowGuide(false);
          }}
        >
          <div className="w-full max-w-sm rounded-2xl bg-white border border-slate-200 p-6 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <img
                  src="/pwa-192x192.png"
                  alt="Ícone Internação Vet HVA"
                  referrerPolicy="no-referrer"
                  className="h-11 w-11 rounded-xl border border-slate-200 shrink-0 object-cover"
                />
                <div>
                  <h3 className="text-base font-semibold text-slate-900">
                    Instalar Internação Vet HVA
                  </h3>
                  <p className="text-xs text-slate-500">Abrir direto pela tela inicial</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="text-sm text-slate-600 space-y-2 list-decimal pl-4">
                <li>
                  Toque no botão{' '}
                  <span className="inline-flex items-center gap-1 font-semibold text-slate-800">
                    <Share className="h-3.5 w-3.5" /> Compartilhar
                  </span>{' '}
                  na barra do Safari.
                </li>
                <li>
                  Role para baixo e toque em{' '}
                  <strong className="text-slate-800">Adicionar à Tela de Início</strong>.
                </li>
                <li>
                  Confirme tocando em <strong className="text-slate-800">Adicionar</strong>.
                </li>
              </ol>
            ) : (
              <ol className="text-sm text-slate-600 space-y-2 list-decimal pl-4">
                <li>
                  Abra o endereço do sistema diretamente no Chrome, Edge ou navegador do celular (fora
                  de janelas embutidas).
                </li>
                <li>
                  No computador, clique no ícone de instalação na barra de endereços ou em{' '}
                  <strong className="text-slate-800">Menu → Instalar Internação Vet HVA</strong>.
                </li>
                <li>
                  No Android, toque em{' '}
                  <strong className="text-slate-800">Menu (⋮) → Instalar aplicativo</strong>.
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold rounded-xl cursor-pointer"
            >
              Entendi
            </button>
          </div>
        </div>
      )}
    </>
  );
};
