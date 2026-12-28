import { useState, type SyntheticEvent } from 'react';
import { AlertCircle, ArrowLeft, Lock, LogOut, ShieldAlert } from 'lucide-react';
import { translateAuthError, type AdminUser } from '../../services/auth';

interface AdminLoginProps {
  mode: 'login' | 'unauthorized';
  user?: AdminUser;
  onLogin: (email: string, password: string) => Promise<void>;
  onLogout: () => Promise<void>;
}

export function AdminLogin({ mode, user, onLogin, onLogout }: AdminLoginProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    setError('');
    if (!email.trim() || !password) {
      setError('Ingresa tu correo y contraseña.');
      return;
    }
    setSubmitting(true);
    try {
      await onLogin(email, password);
    } catch (err) {
      setError(translateAuthError(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-dvh flex flex-col items-center justify-center p-4 bg-[#f7f8f6]">
      <div className="w-full max-w-md bg-white border border-[#e5e6e3] rounded-3xl p-6 sm:p-8 shadow-sm">
        <div className="flex items-center justify-between gap-3 mb-6">
          <a href="/" className="inline-flex items-center gap-2 font-extrabold text-xl tracking-tight text-[#131411]">
            <img src="/logo.svg" alt="" width={34} height={34} />
            NexbyteShop
          </a>
          <span className="px-3 py-1 rounded-full text-xs font-bold bg-[#bdfa39] text-[#131411]">
            CMS Admin
          </span>
        </div>

        {mode === 'unauthorized' && user ? (
          <div className="space-y-4" data-testid="admin-unauthorized">
            <div className="flex items-start gap-3 p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-950">
              <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5 text-amber-600" />
              <div className="text-sm leading-relaxed">
                <p className="font-semibold mb-1">Acceso restringido</p>
                <p>
                  La cuenta <strong>{user.email}</strong> inició sesión, pero aún no tiene permisos
                  de administrador en Firestore.
                </p>
              </div>
            </div>
            <div className="p-3.5 rounded-2xl bg-[#f5f5f5] border border-[#e5e6e3] text-xs space-y-1.5">
              <p className="font-semibold text-[#131411]">UID para autorizar en colección <code>admins</code>:</p>
              <p className="font-mono break-all select-all text-[#656863]">{user.uid}</p>
            </div>
            <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => void onLogout()}
                className="flex-1 inline-flex items-center justify-center gap-2 h-11 px-4 rounded-full bg-[#131411] text-white text-sm font-semibold cursor-pointer hover:opacity-90"
              >
                <LogOut className="w-4 h-4" />
                Cerrar sesión
              </button>
              <a
                href="/"
                className="inline-flex items-center justify-center gap-2 h-11 px-4 rounded-full border border-[#e5e6e3] text-sm font-semibold text-[#131411] hover:bg-[#f5f5f5]"
              >
                <ArrowLeft className="w-4 h-4" />
                Ir a la tienda
              </a>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4" noValidate data-testid="admin-login-form">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-[#131411] flex items-center gap-2">
                <Lock className="w-5 h-5" />
                Iniciar sesión
              </h1>
              <p className="text-sm text-[#656863] mt-1">
                Administra productos, categorías, pedidos y stock de NexbyteShop.
              </p>
            </div>

            {error && (
              <div role="alert" className="flex items-start gap-2.5 p-3.5 rounded-2xl bg-red-50 border border-red-200 text-red-800 text-sm">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-[#131411]">Correo electrónico</span>
              <input
                type="email"
                name="email"
                autoComplete="email"
                required
                value={email}
                onChange={e => setEmail(e.target.value)}
                placeholder="admin@nexbyteshop.com"
                className="w-full h-11 px-3.5 rounded-xl bg-[#f5f5f5] border border-[#e5e6e3] text-sm text-[#131411]"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-[#131411]">Contraseña</span>
              <input
                type="password"
                name="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={e => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full h-11 px-3.5 rounded-xl bg-[#f5f5f5] border border-[#e5e6e3] text-sm text-[#131411]"
              />
            </label>

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-11 rounded-full bg-[#131411] text-white text-sm font-semibold cursor-pointer hover:opacity-90 disabled:opacity-50"
            >
              {submitting ? 'Verificando acceso...' : 'Entrar al CMS'}
            </button>

            <div className="pt-2 text-center">
              <a href="/" className="inline-flex items-center gap-1.5 text-sm text-[#656863] hover:text-[#131411]">
                <ArrowLeft className="w-4 h-4" />
                Volver a la tienda pública
              </a>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
