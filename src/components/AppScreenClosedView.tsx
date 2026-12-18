import React, { useState } from 'react';
import {
  MonitorOff,
  MonitorCheck,
  User,
  Lock,
  Eye,
  EyeOff,
  ShieldAlert,
  ShieldCheck,
  Loader2,
} from 'lucide-react';
import { authenticateAccount, ActiveSession } from '../services/accountAuth';

interface AppScreenClosedViewProps {
  onOpenScreen: (session: ActiveSession) => Promise<void> | void;
  closedBy?: string | null;
}

export const AppScreenClosedView: React.FC<AppScreenClosedViewProps> = ({
  onOpenScreen,
  closedBy,
}) => {
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (!username.trim()) {
      setErrorMsg('Nama pengguna Administrator wajib diisi.');
      return;
    }

    if (!password.trim()) {
      setErrorMsg('Kata sandi Administrator wajib diisi.');
      return;
    }

    const session = authenticateAccount(username, password);
    if (session) {
      setIsSubmitting(true);
      try {
        await onOpenScreen(session);
        setPassword('');
        setErrorMsg('');
      } catch {
        setErrorMsg('Gagal menyinkronkan pembukaan layar ke server. Coba lagi.');
      } finally {
        setIsSubmitting(false);
      }
    } else {
      setErrorMsg('User atau kata sandi Administrator salah. Silakan coba lagi.');
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-950 via-slate-900 to-blue-950 flex items-center justify-center p-4 font-sans">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        {/* Top Banner */}
        <div className="px-6 py-6 bg-gradient-to-r from-slate-900 via-slate-800 to-blue-950 text-white text-center space-y-2.5 border-b border-slate-700/60">
          <div className="w-14 h-14 rounded-2xl bg-blue-600/20 border border-blue-400/30 text-blue-300 flex items-center justify-center mx-auto shadow-xs">
            <MonitorOff className="w-7 h-7" />
          </div>
          <div>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-blue-300 uppercase tracking-wider">
              <ShieldCheck className="w-3.5 h-3.5" />
              SiBensin • Pengamanan Layar Global
            </span>
            <h1 className="text-lg font-extrabold text-white mt-1">
              Layar Aplikasi Ditutup
            </h1>
            <p className="text-xs text-slate-300 mt-1 leading-relaxed">
              Aplikasi sedang ditutup untuk seluruh pengakses{closedBy ? ` oleh ${closedBy}` : ''}. Masuk sebagai Administrator untuk membuka kembali layar aplikasi bagi semua pengguna.
            </p>
          </div>
        </div>

        {/* Administrator Login Form */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {errorMsg && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-red-700 text-xs flex items-start gap-2.5">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              User Administrator:
            </label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                <User className="w-4 h-4" />
              </div>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="admin"
                className="w-full pl-9 pr-3 py-2.5 text-xs font-mono border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 bg-slate-50/50"
                required
                autoFocus
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Kata Sandi Administrator:
            </label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                <Lock className="w-4 h-4" />
              </div>
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Masukkan kata sandi administrator..."
                className="w-full pl-9 pr-10 py-2.5 text-xs font-mono border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 bg-slate-50/50"
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-sm transition-colors cursor-pointer disabled:opacity-60"
          >
            {isSubmitting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <MonitorCheck className="w-4 h-4" />
            )}
            <span>
              {isSubmitting
                ? 'Membuka Layar...'
                : 'Buka Layar Aplikasi (Login Administrator)'}
            </span>
          </button>
        </form>

        <div className="px-6 py-3 bg-slate-50 border-t border-slate-200 text-center text-[11px] text-slate-500">
          Dinas Perumahan dan Kawasan Permukiman • Mode Layar Terkunci Global
        </div>
      </div>
    </div>
  );
};
