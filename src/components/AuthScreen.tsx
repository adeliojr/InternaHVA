import React, { useState } from 'react';
import { signInWithPopup } from 'firebase/auth';
import { ShieldCheck } from 'lucide-react';
import { auth, googleProvider } from '../firebase/config';
import { PWAInstallButton } from './PWAInstallButton';

export const AuthScreen: React.FC = () => {
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const handleGoogleLogin = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      const rawMsg = err instanceof Error ? err.message : '';
      if (code === 'auth/unauthorized-domain' || rawMsg.includes('unauthorized-domain')) {
        const host = typeof window !== 'undefined' ? window.location.hostname : 'este domínio';
        setErrorMsg(
          `Domínio não autorizado (${host}). No Console do Firebase → Authentication → Settings → Authorized domains, adicione "${host}" para liberar o login aqui.`
        );
      } else if (code === 'auth/popup-blocked') {
        setErrorMsg('O navegador bloqueou a janela de login do Google. Permita pop-ups para este site e tente novamente.');
      } else if (code === 'auth/popup-closed-by-user') {
        setErrorMsg('Login cancelado antes da conclusão.');
      } else {
        setErrorMsg(rawMsg || 'Falha ao autenticar com o Google.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-8">
        <div className="flex items-center gap-3 mb-6">
          <img
            src="/pwa-192x192.png"
            alt="Ícone Hospital Veterinário Araújo"
            referrerPolicy="no-referrer"
            className="h-12 w-12 rounded-xl border border-slate-200 shrink-0 object-cover"
          />
          <div>
            <h1 className="text-xl font-bold text-slate-900 leading-tight">
              Hospital Veterinário Araújo
            </h1>
            <p className="text-sm text-slate-500">Controle de Internação em Tempo Real</p>
          </div>
        </div>

        <div className="border-t border-slate-100 pt-6 space-y-4">
          <p className="text-sm text-slate-600 leading-relaxed">
            Acesse com sua conta Google institucional ou autorizada para sincronizar pacientes,
            parâmetros clínicos e o mapa de medicações em tempo real entre toda a equipe.
          </p>

          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2 text-xs text-slate-600">
            <div className="flex items-center gap-2 font-medium text-slate-800">
              <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" />
              <span>Dados protegidos no Firebase Firestore</span>
            </div>
            <p>
              Telefones de tutores ficam isolados em subcoleção privada e todas as alterações de
              plantão são registradas com usuário e horário.
            </p>
          </div>

          {errorMsg && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700">
              {errorMsg}
            </div>
          )}

          <button
            type="button"
            onClick={handleGoogleLogin}
            disabled={loading}
            className="w-full py-3 px-4 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-semibold text-sm rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer"
          >
            <span>{loading ? 'Conectando...' : 'Entrar com Google'}</span>
          </button>

          <PWAInstallButton variant="card" />
        </div>
      </div>
    </div>
  );
};
