import React, { useState, useRef, useEffect, useCallback } from 'react';
import { User } from 'firebase/auth';
import {
  Settings,
  Database,
  Download,
  Upload,
  AlertTriangle,
  CheckCircle2,
  X,
  FileJson,
  RotateCcw,
  Lock,
  Unlock,
  Layers,
  Save,
  Loader2,
  FolderOpen,
  CloudUpload,
  RefreshCw,
  Trash2,
  ExternalLink,
  LogOut,
  MonitorOff,
  MonitorCheck,
  HardDrive,
  Copy,
  Check,
} from 'lucide-react';
import {
  YearlyStore,
  DEFAULT_YEARLY_DATA,
  saveStoredYearlyData,
  AVAILABLE_YEARS,
} from '../data/bbmData';
import { ActiveSession } from '../services/accountAuth';
import {
  googleDriveSignIn,
  googleDriveLogout,
  getDriveAccessToken,
  clearCachedDriveToken,
  DriveUnauthorizedDomainError,
} from '../services/googleDriveAuth';
import {
  TARGET_DRIVE_FOLDER_NAME,
  DriveFolderInfo,
  DriveBackupFile,
  DriveAuthExpiredError,
  findSibensinFolder,
  createSibensinFolder,
  listBackupsInFolder,
  backupDatabaseToDrive,
  downloadAndParseDriveBackup,
  deleteDriveBackupFile,
} from '../services/googleDriveService';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  yearlyStore: YearlyStore;
  onRestoreStore: (restored: YearlyStore) => Promise<void> | void;
  isUnlocked: boolean;
  onRequestUnlock: () => void;
  onManualSave: () => void;
  isSavingCentral: boolean;
  lastSavedTime: string | null;
  activeAccount: ActiveSession | null;
  onLockDatabase: () => void;
  onCloseScreen: () => void;
  driveUser: User | null;
  driveToken: string | null;
  onDriveAuthSuccess: (user: User, token: string) => void;
  onDriveAuthCleared: () => void;
}

type TabType = 'drive' | 'database' | 'account' | 'reset';

type PendingDriveConfirm =
  | {
      type: 'backup_new';
      fileName: string;
    }
  | {
      type: 'backup_overwrite';
      file: DriveBackupFile;
    }
  | {
      type: 'restore';
      file: DriveBackupFile;
      yearlyStore: YearlyStore;
      years: number[];
      exportedAt: string;
    }
  | {
      type: 'delete';
      file: DriveBackupFile;
    }
  | {
      type: 'create_folder';
    };

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  yearlyStore,
  onRestoreStore,
  isUnlocked,
  onRequestUnlock,
  onManualSave,
  isSavingCentral,
  lastSavedTime,
  activeAccount,
  onLockDatabase,
  onCloseScreen,
  driveUser,
  driveToken,
  onDriveAuthSuccess,
  onDriveAuthCleared,
}) => {
  const [activeTab, setActiveTab] = useState<TabType>('drive');

  // Local JSON Import State
  const [importPreview, setImportPreview] = useState<{
    file: File | null;
    years: number[];
    meta: any;
    data: YearlyStore | null;
    error: string | null;
  }>({
    file: null,
    years: [],
    meta: null,
    data: null,
    error: null,
  });

  // Reset confirmation inline state
  const [confirmFactoryReset, setConfirmFactoryReset] = useState(false);

  // Google Drive SIBENSIN state
  const [isLoggingInDrive, setIsLoggingInDrive] = useState(false);
  const [isLoadingDrive, setIsLoadingDrive] = useState(false);
  const [isExecutingDriveOp, setIsExecutingDriveOp] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);
  const [unauthorizedDomainInfo, setUnauthorizedDomainInfo] = useState<{
    hostname: string;
    projectId: string;
    consoleUrl: string;
  } | null>(null);
  const [copiedDomain, setCopiedDomain] = useState(false);
  const [sibensinFolder, setSibensinFolder] = useState<DriveFolderInfo | null>(null);
  const [folderChecked, setFolderChecked] = useState(false);
  const [driveFiles, setDriveFiles] = useState<DriveBackupFile[]>([]);
  const [backupFileName, setBackupFileName] = useState(() => {
    const tag = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    return `Backup_SiBensin_${tag}.json`;
  });
  const [pendingConfirm, setPendingConfirm] = useState<PendingDriveConfirm | null>(null);

  const [notification, setNotification] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const showToast = useCallback((message: string, type: 'success' | 'error' = 'success') => {
    setNotification({ type, message });
    setTimeout(() => setNotification(null), 5000);
  }, []);

  const loadDriveSibensinData = useCallback(
    async (tokenOverride?: string) => {
      const token = tokenOverride || driveToken || getDriveAccessToken();
      if (!token) return;

      setIsLoadingDrive(true);
      setDriveError(null);
      try {
        const folder = await findSibensinFolder(token);
        setSibensinFolder(folder);
        setFolderChecked(true);

        if (folder) {
          const files = await listBackupsInFolder(token, folder.id);
          setDriveFiles(files);
        } else {
          setDriveFiles([]);
        }
      } catch (err: any) {
        if (err instanceof DriveAuthExpiredError) {
          onDriveAuthCleared();
          setSibensinFolder(null);
          setDriveFiles([]);
          setFolderChecked(false);
          setDriveError('Sesi Google Drive berakhir (401). Silakan masuk kembali dengan Google.');
        } else {
          setDriveError(err.message || 'Gagal membaca folder SIBENSIN di Google Drive.');
        }
      } finally {
        setIsLoadingDrive(false);
      }
    },
    [driveToken, onDriveAuthCleared]
  );

  useEffect(() => {
    if (isOpen && activeTab === 'drive' && (driveToken || getDriveAccessToken())) {
      loadDriveSibensinData();
    }
  }, [isOpen, activeTab, driveToken, loadDriveSibensinData]);

  if (!isOpen) return null;

  const activeToken = driveToken || getDriveAccessToken();
  const isDriveConnected = Boolean(activeToken);

  // Google Sign In Handler
  const handleDriveSignIn = async () => {
    setIsLoggingInDrive(true);
    setDriveError(null);
    setUnauthorizedDomainInfo(null);
    try {
      const { user, accessToken } = await googleDriveSignIn();
      onDriveAuthSuccess(user, accessToken);
      await loadDriveSibensinData(accessToken);
    } catch (err: any) {
      if (err instanceof DriveUnauthorizedDomainError) {
        setUnauthorizedDomainInfo({
          hostname: err.hostname,
          projectId: err.projectId,
          consoleUrl: err.consoleUrl,
        });
        setDriveError(err.message);
      } else {
        const msg =
          err?.code === 'auth/popup-closed-by-user'
            ? 'Jendela masuk Google ditutup sebelum selesai.'
            : err?.code === 'auth/popup-blocked'
            ? 'Pop-up login diblokir oleh browser. Izinkan pop-up untuk situs ini lalu coba lagi.'
            : err?.message || 'Gagal masuk ke Google Drive. Pastikan pop-up diizinkan.';
        setDriveError(msg);
      }
    } finally {
      setIsLoggingInDrive(false);
    }
  };

  const handleCopyHostname = async (hostname: string) => {
    try {
      await navigator.clipboard.writeText(hostname);
      setCopiedDomain(true);
      setTimeout(() => setCopiedDomain(false), 2500);
    } catch {
      showToast(`Salin manual domain: ${hostname}`);
    }
  };

  const handleDriveSignOut = async () => {
    await googleDriveLogout();
    onDriveAuthCleared();
    setSibensinFolder(null);
    setDriveFiles([]);
    setFolderChecked(false);
    setPendingConfirm(null);
    showToast('Akun Google Drive telah diputuskan.');
  };

  // Prepare Restore Preview (Downloads and parses, then asks user confirmation)
  const handlePrepareDriveRestore = async (file: DriveBackupFile) => {
    if (!isUnlocked) {
      onRequestUnlock();
      return;
    }
    if (!activeToken) return;

    setIsExecutingDriveOp(true);
    setDriveError(null);
    try {
      const parsed = await downloadAndParseDriveBackup(activeToken, file.id);
      setPendingConfirm({
        type: 'restore',
        file,
        yearlyStore: parsed.yearlyStore,
        years: parsed.years,
        exportedAt: parsed.meta.exportedAt,
      });
    } catch (err: any) {
      if (err instanceof DriveAuthExpiredError) {
        onDriveAuthCleared();
        setDriveError('Sesi Google Drive berakhir. Silakan masuk kembali.');
      } else {
        showToast(err.message || 'Gagal membaca file cadangan dari Google Drive.', 'error');
      }
    } finally {
      setIsExecutingDriveOp(false);
    }
  };

  // Execute Confirmed Drive Operation
  const handleExecuteConfirmedDriveOp = async () => {
    if (!pendingConfirm || !activeToken) return;

    setIsExecutingDriveOp(true);
    setDriveError(null);

    try {
      if (pendingConfirm.type === 'create_folder') {
        const created = await createSibensinFolder(activeToken);
        setSibensinFolder(created);
        setFolderChecked(true);
        setDriveFiles([]);
        showToast(`Folder "${TARGET_DRIVE_FOLDER_NAME}" berhasil dibuat di Google Drive.`);
      } else if (pendingConfirm.type === 'backup_new') {
        if (!sibensinFolder) throw new Error('Folder SIBENSIN belum tersedia.');
        const exportedBy = activeAccount
          ? `${activeAccount.name} (${activeAccount.username})`
          : driveUser?.email || 'Administrator SiBensin';
        await backupDatabaseToDrive(
          activeToken,
          sibensinFolder.id,
          yearlyStore,
          pendingConfirm.fileName,
          exportedBy
        );
        await loadDriveSibensinData(activeToken);
        showToast(`Backup "${pendingConfirm.fileName}" berhasil disimpan ke folder SIBENSIN!`);
      } else if (pendingConfirm.type === 'backup_overwrite') {
        if (!sibensinFolder) throw new Error('Folder SIBENSIN belum tersedia.');
        const exportedBy = activeAccount
          ? `${activeAccount.name} (${activeAccount.username})`
          : driveUser?.email || 'Administrator SiBensin';
        await backupDatabaseToDrive(
          activeToken,
          sibensinFolder.id,
          yearlyStore,
          pendingConfirm.file.name,
          exportedBy,
          pendingConfirm.file.id
        );
        await loadDriveSibensinData(activeToken);
        showToast(`File "${pendingConfirm.file.name}" di folder SIBENSIN berhasil diperbarui!`);
      } else if (pendingConfirm.type === 'restore') {
        if (!isUnlocked) {
          onRequestUnlock();
          return;
        }
        await onRestoreStore(pendingConfirm.yearlyStore);
        saveStoredYearlyData(pendingConfirm.yearlyStore);
        showToast(
          `Database berhasil dipulihkan dari "${pendingConfirm.file.name}" (${pendingConfirm.years.length} tahun anggaran)!`
        );
      } else if (pendingConfirm.type === 'delete') {
        await deleteDriveBackupFile(activeToken, pendingConfirm.file.id);
        await loadDriveSibensinData(activeToken);
        showToast(`File "${pendingConfirm.file.name}" berhasil dihapus dari folder SIBENSIN.`);
      }
      setPendingConfirm(null);
    } catch (err: any) {
      if (err instanceof DriveAuthExpiredError) {
        clearCachedDriveToken();
        onDriveAuthCleared();
        setPendingConfirm(null);
        setDriveError('Sesi Google Drive berakhir (401). Silakan masuk kembali dengan Google.');
      } else {
        showToast(err.message || 'Operasi Google Drive gagal.', 'error');
      }
    } finally {
      setIsExecutingDriveOp(false);
    }
  };

  // Export Local Database JSON
  const handleExportJson = () => {
    try {
      const now = new Date();
      const exportObject = {
        app: 'SiBensin - Rekapitulasi Penggunaan BBM Sekretariat',
        version: '2.0.0',
        exportedAt: now.toISOString(),
        exportedBy: activeAccount ? activeAccount.username : 'Sekretariat Dinas',
        yearsIncluded: Object.keys(yearlyStore).map(Number),
        yearlyStore,
      };

      const jsonStr = JSON.stringify(exportObject, null, 2);
      const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const dateTag = now.toISOString().slice(0, 10).replace(/-/g, '');
      link.href = url;
      link.download = `Database_BBM_Sekretariat_${dateTag}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      showToast('File Database JSON cadangan berhasil diunduh ke komputer Anda!');
    } catch (e) {
      console.error('Export error:', e);
      showToast('Gagal mengekspor database.', 'error');
    }
  };

  // File Change for Local Import
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const text = event.target?.result as string;
        const parsed = JSON.parse(text);

        let dataToLoad: YearlyStore | null = null;
        let metaObj = {};

        if (parsed && typeof parsed === 'object') {
          if (parsed.yearlyStore && typeof parsed.yearlyStore === 'object') {
            dataToLoad = parsed.yearlyStore;
            metaObj = {
              app: parsed.app || 'SiBensin Backup',
              version: parsed.version || '1.0',
              exportedAt: parsed.exportedAt || 'Tidak diketahui',
            };
          } else if (parsed[2026] || parsed['2026']) {
            dataToLoad = parsed;
            metaObj = {
              app: 'SiBensin Direct Store',
              exportedAt: 'Manual / Standar',
            };
          }
        }

        if (!dataToLoad) {
          throw new Error('Format file tidak sesuai standar database SiBensin.');
        }

        const yearsFound = Object.keys(dataToLoad).map(Number);
        if (yearsFound.length === 0) {
          throw new Error('Tidak ada data tahun yang ditemukan di dalam file.');
        }

        setImportPreview({
          file,
          years: yearsFound,
          meta: metaObj,
          data: dataToLoad,
          error: null,
        });
      } catch (err: any) {
        setImportPreview({
          file: null,
          years: [],
          meta: null,
          data: null,
          error: err.message || 'File JSON rusak atau tidak valid.',
        });
      }
    };
    reader.readAsText(file);
  };

  // Apply Local Import
  const handleApplyImport = () => {
    if (!isUnlocked) {
      onRequestUnlock();
      return;
    }

    if (!importPreview.data) return;

    try {
      const merged: YearlyStore = {
        ...DEFAULT_YEARLY_DATA,
        ...importPreview.data,
      };

      onRestoreStore(merged);
      saveStoredYearlyData(merged);

      showToast(
        `Database berhasil diimpor! Total ${importPreview.years.length} tahun anggaran dimuat dan disimpan.`
      );
      setImportPreview({ file: null, years: [], meta: null, data: null, error: null });
      setTimeout(() => {
        onClose();
      }, 1500);
    } catch (e) {
      console.error('Apply import error:', e);
      showToast('Terjadi kesalahan saat menerapkan database.', 'error');
    }
  };

  // Factory Reset (confirmed via inline UI)
  const handleFactoryReset = () => {
    if (!isUnlocked) {
      onRequestUnlock();
      return;
    }

    onRestoreStore(DEFAULT_YEARLY_DATA);
    saveStoredYearlyData(DEFAULT_YEARLY_DATA);
    setConfirmFactoryReset(false);
    showToast('Seluruh database telah dikembalikan ke data awal bawaan dokumen!');
    setTimeout(() => {
      onClose();
    }, 1500);
  };

  const formatFileSize = (bytesStr?: string) => {
    const bytes = Number(bytesStr);
    if (!bytes || Number.isNaN(bytes)) return '-';
    if (bytes < 1024) return `${bytes} B`;
    return `${(bytes / 1024).toFixed(1)} KB`;
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-gradient-to-r from-slate-900 via-slate-800 to-blue-950 text-white">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-xs">
              <Settings className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <span>Pengaturan Sistem & Database</span>
              </h3>
              <p className="text-[11px] text-slate-300">
                Backup & Restore Google Drive (Folder SIBENSIN), Ekspor JSON, dan Keamanan Layar
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Navigation */}
        <div className="grid grid-cols-4 border-b border-slate-200 text-xs font-semibold text-center bg-slate-50">
          <button
            type="button"
            onClick={() => setActiveTab('drive')}
            className={`py-3 transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
              activeTab === 'drive'
                ? 'border-b-2 border-blue-600 text-blue-700 bg-white shadow-2xs font-bold'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <HardDrive className="w-3.5 h-3.5" />
            <span>Drive SIBENSIN</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('database')}
            className={`py-3 transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
              activeTab === 'database'
                ? 'border-b-2 border-blue-600 text-blue-700 bg-white shadow-2xs font-bold'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Database className="w-3.5 h-3.5" />
            <span>Ekspor / Impor</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('account')}
            className={`py-3 transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
              activeTab === 'account'
                ? 'border-b-2 border-blue-600 text-blue-700 bg-white shadow-2xs font-bold'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Kunci & Layar</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('reset')}
            className={`py-3 transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
              activeTab === 'reset'
                ? 'border-b-2 border-blue-600 text-blue-700 bg-white shadow-2xs font-bold'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Standar</span>
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 max-h-[75vh] overflow-y-auto">
          {notification && (
            <div
              className={`mb-4 p-3 rounded-xl text-xs flex items-center gap-2.5 ${
                notification.type === 'success'
                  ? 'bg-emerald-50 border border-emerald-200 text-emerald-800'
                  : 'bg-red-50 border border-red-200 text-red-800'
              }`}
            >
              {notification.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0 text-red-600" />
              )}
              <span>{notification.message}</span>
            </div>
          )}

          {/* TAB 1: GOOGLE DRIVE BACKUP & RESTORE (FOLDER SIBENSIN) */}
          {activeTab === 'drive' && (
            <div className="space-y-4">
              {!isDriveConnected ? (
                <div className="p-6 bg-slate-50 rounded-2xl border border-slate-200 text-center space-y-4">
                  <div className="w-12 h-12 rounded-2xl bg-blue-100 text-blue-700 flex items-center justify-center mx-auto">
                    <FolderOpen className="w-6 h-6" />
                  </div>
                  <div className="space-y-1.5 max-w-md mx-auto">
                    <h4 className="text-sm font-bold text-slate-900">
                      Hubungkan Google Drive (Folder {TARGET_DRIVE_FOLDER_NAME})
                    </h4>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Masuk dengan akun Google Anda untuk mencadangkan (backup) dan memulihkan (restore) database langsung dari folder{' '}
                      <strong className="text-slate-900">{TARGET_DRIVE_FOLDER_NAME}</strong> di Google Drive Anda.
                    </p>
                  </div>

                  {driveError && !unauthorizedDomainInfo && (
                    <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-red-700 text-xs flex items-center gap-2 text-left">
                      <AlertTriangle className="w-4 h-4 shrink-0 text-red-600" />
                      <span>{driveError}</span>
                    </div>
                  )}

                  {unauthorizedDomainInfo && (
                    <div className="p-4 bg-amber-50 border border-amber-300 rounded-xl text-left text-xs space-y-3">
                      <div className="flex items-start gap-2.5">
                        <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
                        <div className="space-y-1">
                          <span className="font-bold text-amber-950 block">
                            Domain Deployment Belum Diotorisasi (auth/unauthorized-domain)
                          </span>
                          <p className="text-[11px] text-amber-900 leading-relaxed">
                            Agar tombol masuk Google bekerja di Vercel, daftarkan domain berikut ke daftar{' '}
                            <strong>Authorized domains</strong> pada Firebase Console:
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 bg-white border border-amber-200 rounded-lg px-3 py-2">
                        <code className="text-xs font-mono font-bold text-slate-900 truncate">
                          {unauthorizedDomainInfo.hostname}
                        </code>
                        <button
                          type="button"
                          onClick={() => handleCopyHostname(unauthorizedDomainInfo.hostname)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md cursor-pointer shrink-0"
                        >
                          {copiedDomain ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-600" />
                              <span>Tersalin</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              <span>Salin Domain</span>
                            </>
                          )}
                        </button>
                      </div>

                      <ol className="list-decimal list-inside text-[11px] text-amber-900 space-y-1 leading-relaxed">
                        <li>Buka pengaturan Authentication Firebase Console melalui tombol di bawah.</li>
                        <li>
                          Pilih tab <strong>Settings → Authorized domains</strong>, lalu klik{' '}
                          <strong>Add domain</strong>.
                        </li>
                        <li>
                          Tempel domain <strong className="font-mono">{unauthorizedDomainInfo.hostname}</strong> dan simpan, lalu coba login lagi.
                        </li>
                      </ol>

                      <div className="flex justify-end">
                        <a
                          href={unauthorizedDomainInfo.consoleUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-bold text-white bg-amber-600 hover:bg-amber-700 rounded-lg shadow-2xs transition-colors"
                        >
                          <span>Buka Authorized Domains Firebase</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    </div>
                  )}

                  <div className="flex justify-center pt-1">
                    <button
                      type="button"
                      onClick={handleDriveSignIn}
                      disabled={isLoggingInDrive}
                      className="gsi-material-button"
                    >
                      <div className="gsi-material-button-content-wrapper">
                        <div className="gsi-material-button-icon">
                          <svg
                            version="1.1"
                            xmlns="http://www.w3.org/2000/svg"
                            viewBox="0 0 48 48"
                            style={{ display: 'block' }}
                          >
                            <path
                              fill="#EA4335"
                              d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                            />
                            <path
                              fill="#4285F4"
                              d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                            />
                            <path
                              fill="#FBBC05"
                              d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                            />
                            <path
                              fill="#34A853"
                              d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                            />
                            <path fill="none" d="M0 0h48v48H0z" />
                          </svg>
                        </div>
                        <span className="gsi-material-button-contents">
                          {isLoggingInDrive ? 'Menghubungkan...' : 'Sign in with Google'}
                        </span>
                      </div>
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {/* Connected Google Account Bar */}
                  <div className="p-3.5 bg-blue-50/70 border border-blue-200 rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-full bg-blue-600 text-white flex items-center justify-center font-bold text-xs">
                        {(driveUser?.displayName || driveUser?.email || 'G')[0].toUpperCase()}
                      </div>
                      <div>
                        <span className="font-bold text-slate-900 block">
                          {driveUser?.displayName || 'Akun Google Terhubung'}
                        </span>
                        <span className="text-[11px] text-slate-600">
                          {driveUser?.email || 'Terhubung ke Google Drive'}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => loadDriveSibensinData()}
                        disabled={isLoadingDrive}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${isLoadingDrive ? 'animate-spin' : ''}`}
                        />
                        <span>Segarkan</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleDriveSignOut}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-rose-700 bg-white hover:bg-rose-50 border border-rose-200 rounded-lg transition-colors cursor-pointer"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        <span>Putuskan</span>
                      </button>
                    </div>
                  </div>

                  {driveError && (
                    <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-red-700 text-xs flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4 shrink-0 text-red-600" />
                        <span>{driveError}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => loadDriveSibensinData()}
                        className="px-2.5 py-1 bg-white border border-red-200 rounded-lg text-[11px] font-semibold hover:bg-red-100 cursor-pointer"
                      >
                        Coba Lagi
                      </button>
                    </div>
                  )}

                  {/* Confirmation Banner (Mandatory for mutating/destructive Drive operations) */}
                  {pendingConfirm && (
                    <div className="p-4 bg-amber-50 border-2 border-amber-300 rounded-xl text-xs space-y-3 shadow-xs">
                      <div className="flex items-start gap-2.5">
                        <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                        <div className="space-y-1">
                          <h4 className="font-bold text-amber-950">
                            {pendingConfirm.type === 'backup_new' &&
                              'Konfirmasi Simpan Backup ke Google Drive'}
                            {pendingConfirm.type === 'backup_overwrite' &&
                              'Konfirmasi Timpa File Backup di Google Drive'}
                            {pendingConfirm.type === 'restore' &&
                              'Konfirmasi Pulihkan Database dari Google Drive'}
                            {pendingConfirm.type === 'delete' &&
                              'Konfirmasi Hapus File dari Google Drive'}
                            {pendingConfirm.type === 'create_folder' &&
                              `Konfirmasi Buat Folder "${TARGET_DRIVE_FOLDER_NAME}"`}
                          </h4>
                          <p className="text-[11px] text-amber-900 leading-relaxed">
                            {pendingConfirm.type === 'backup_new' &&
                              `Simpan cadangan database lengkap (tahun ${AVAILABLE_YEARS.join(', ')}) sebagai file baru "${pendingConfirm.fileName}" di folder ${TARGET_DRIVE_FOLDER_NAME}?`}
                            {pendingConfirm.type === 'backup_overwrite' &&
                              `Perbarui dan timpa isi file "${pendingConfirm.file.name}" di folder ${TARGET_DRIVE_FOLDER_NAME} dengan data aplikasi saat ini?`}
                            {pendingConfirm.type === 'restore' &&
                              `Pulihkan database aplikasi dari "${pendingConfirm.file.name}" (${pendingConfirm.years.length} tahun anggaran, diekspor: ${pendingConfirm.exportedAt})? Data saat ini akan digantikan oleh file cadangan ini.`}
                            {pendingConfirm.type === 'delete' &&
                              `Hapus permanen file "${pendingConfirm.file.name}" dari folder ${TARGET_DRIVE_FOLDER_NAME} di Google Drive? Tindakan ini tidak dapat dibatalkan.`}
                            {pendingConfirm.type === 'create_folder' &&
                              `Folder "${TARGET_DRIVE_FOLDER_NAME}" belum ditemukan di Google Drive Anda. Buat folder "${TARGET_DRIVE_FOLDER_NAME}" sekarang?`}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setPendingConfirm(null)}
                          disabled={isExecutingDriveOp}
                          className="px-3.5 py-1.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg cursor-pointer"
                        >
                          Batal
                        </button>
                        <button
                          type="button"
                          onClick={handleExecuteConfirmedDriveOp}
                          disabled={isExecutingDriveOp}
                          className={`inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-bold text-white rounded-lg shadow-xs cursor-pointer disabled:opacity-60 ${
                            pendingConfirm.type === 'delete'
                              ? 'bg-rose-600 hover:bg-rose-700'
                              : 'bg-blue-600 hover:bg-blue-700'
                          }`}
                        >
                          {isExecutingDriveOp && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          <span>Ya, Lanjutkan</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Loading Skeleton while scanning Drive */}
                  {isLoadingDrive && (
                    <div className="space-y-3 p-4 bg-slate-50 rounded-xl border border-slate-200 animate-pulse">
                      <div className="h-4 bg-slate-200 rounded w-1/3" />
                      <div className="h-10 bg-slate-200 rounded" />
                      <div className="h-10 bg-slate-200 rounded" />
                    </div>
                  )}

                  {/* Folder SIBENSIN Found */}
                  {!isLoadingDrive && folderChecked && sibensinFolder && (
                    <>
                      <div className="p-3.5 bg-emerald-50/80 border border-emerald-200 rounded-xl flex items-center justify-between text-xs">
                        <div className="flex items-center gap-2.5">
                          <FolderOpen className="w-5 h-5 text-emerald-600 shrink-0" />
                          <div>
                            <span className="font-bold text-emerald-950 block">
                              Folder Drive: {sibensinFolder.name}
                            </span>
                            <span className="text-[11px] text-emerald-800">
                              Siap untuk backup dan restore database ({driveFiles.length} file ditemukan)
                            </span>
                          </div>
                        </div>
                        {sibensinFolder.webViewLink && (
                          <a
                            href={sibensinFolder.webViewLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-800 bg-white hover:bg-emerald-100 border border-emerald-300 rounded-lg transition-colors"
                          >
                            <span>Buka Drive</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>

                      {/* Backup to SIBENSIN Box */}
                      <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl text-xs space-y-2.5">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-slate-900 flex items-center gap-1.5">
                            <CloudUpload className="w-4 h-4 text-blue-600" />
                            <span>Backup Database Baru ke Folder {TARGET_DRIVE_FOLDER_NAME}</span>
                          </span>
                        </div>
                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            type="text"
                            value={backupFileName}
                            onChange={(e) => setBackupFileName(e.target.value)}
                            placeholder="Nama_File_Backup.json"
                            className="flex-1 px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const trimmed = backupFileName.trim();
                              if (!trimmed) {
                                showToast('Nama file backup tidak boleh kosong.', 'error');
                                return;
                              }
                              const normalized = trimmed.endsWith('.json')
                                ? trimmed
                                : `${trimmed}.json`;
                              setPendingConfirm({
                                type: 'backup_new',
                                fileName: normalized,
                              });
                            }}
                            disabled={isExecutingDriveOp}
                            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-xs transition-colors cursor-pointer disabled:opacity-60"
                          >
                            <CloudUpload className="w-4 h-4" />
                            <span>Backup ke Drive</span>
                          </button>
                        </div>
                      </div>

                      {/* Restore / File List inside SIBENSIN */}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-bold text-slate-800">
                            Daftar File Cadangan di Folder {TARGET_DRIVE_FOLDER_NAME}
                          </span>
                          {!isUnlocked && (
                            <span className="text-[10px] text-amber-800 bg-amber-100 px-2 py-0.5 rounded font-medium">
                              Restore Perlu Login Admin
                            </span>
                          )}
                        </div>

                        {driveFiles.length === 0 ? (
                          <div className="p-6 bg-slate-50 border border-dashed border-slate-300 rounded-xl text-center text-xs text-slate-500">
                            Folder <strong>{TARGET_DRIVE_FOLDER_NAME}</strong> saat ini masih kosong. Klik <strong>Backup ke Drive</strong> di atas untuk membuat cadangan pertama.
                          </div>
                        ) : (
                          <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl bg-white overflow-hidden">
                            {driveFiles.map((file) => (
                              <div
                                key={file.id}
                                className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-slate-50 transition-colors"
                              >
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 truncate">
                                    <FileJson className="w-4 h-4 text-indigo-600 shrink-0" />
                                    <span className="truncate">{file.name}</span>
                                  </div>
                                  <div className="text-[11px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-2">
                                    <span>
                                      {file.modifiedTime
                                        ? new Date(file.modifiedTime).toLocaleString('id-ID')
                                        : 'Tanggal tidak diketahui'}
                                    </span>
                                    <span>•</span>
                                    <span>{formatFileSize(file.size)}</span>
                                  </div>
                                </div>

                                <div className="flex items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => handlePrepareDriveRestore(file)}
                                    disabled={isExecutingDriveOp}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                                    title="Pulihkan database dari file ini"
                                  >
                                    <Download className="w-3.5 h-3.5" />
                                    <span>Restore</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setPendingConfirm({
                                        type: 'backup_overwrite',
                                        file,
                                      })
                                    }
                                    disabled={isExecutingDriveOp}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                                    title="Timpa file ini dengan database saat ini"
                                  >
                                    <CloudUpload className="w-3.5 h-3.5" />
                                    <span>Timpa</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setPendingConfirm({
                                        type: 'delete',
                                        file,
                                      })
                                    }
                                    disabled={isExecutingDriveOp}
                                    className="inline-flex items-center justify-center p-1.5 text-rose-600 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                                    title="Hapus file ini dari Drive"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </>
                  )}

                  {/* Folder SIBENSIN Not Found State */}
                  {!isLoadingDrive && folderChecked && !sibensinFolder && (
                    <div className="p-5 bg-amber-50 border border-amber-200 rounded-xl text-xs space-y-3">
                      <div className="flex items-start gap-2.5">
                        <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                        <div>
                          <span className="font-bold text-amber-950 block">
                            Folder "{TARGET_DRIVE_FOLDER_NAME}" Belum Ditemukan di Google Drive Anda
                          </span>
                          <p className="text-[11px] text-amber-800 mt-1 leading-relaxed">
                            Pastikan Anda login dengan akun Google yang memiliki folder{' '}
                            <strong>{TARGET_DRIVE_FOLDER_NAME}</strong>, atau buat folder baru sekarang.
                          </p>
                        </div>
                      </div>
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => loadDriveSibensinData()}
                          className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg cursor-pointer"
                        >
                          Cari Ulang
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingConfirm({ type: 'create_folder' })}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
                        >
                          <FolderOpen className="w-3.5 h-3.5" />
                          <span>Buat Folder {TARGET_DRIVE_FOLDER_NAME}</span>
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* TAB 2: EKSPOR & IMPOR DATABASE LOKAL */}
          {activeTab === 'database' && (
            <div className="space-y-5">
              {/* Cloud Database Status Card */}
              <div className="p-4 bg-gradient-to-r from-emerald-50/80 to-blue-50/60 rounded-xl border border-emerald-200 text-xs flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-lg bg-emerald-600 text-white flex items-center justify-center">
                    <Layers className="w-4 h-4" />
                  </div>
                  <div>
                    <span className="font-bold text-slate-900 block">
                      Database Terpusat (Cloud Firestore)
                    </span>
                    <span className="text-[11px] text-slate-600">
                      {lastSavedTime
                        ? `Terakhir disimpan: ${new Date(lastSavedTime).toLocaleString('id-ID')}`
                        : 'Tersimpan otomatis di cloud'}
                    </span>
                  </div>
                </div>
                {isUnlocked ? (
                  <button
                    type="button"
                    onClick={onManualSave}
                    disabled={isSavingCentral}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg shadow-2xs transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {isSavingCentral ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Save className="w-3.5 h-3.5" />
                    )}
                    <span>Simpan ke Cloud</span>
                  </button>
                ) : (
                  <span className="text-[11px] text-slate-500 bg-white border border-slate-200 px-2.5 py-1 rounded-md font-medium">
                    Mode Baca (Terkunci)
                  </span>
                )}
              </div>

              {/* Ekspor Section */}
              <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 text-xs space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 font-bold text-slate-900">
                    <FileJson className="w-4 h-4 text-indigo-600" />
                    <span>Ekspor Cadangan Database (.JSON)</span>
                  </div>
                  <span className="text-[10px] text-slate-500 font-mono">
                    Tahun {AVAILABLE_YEARS.join(', ')}
                  </span>
                </div>
                <p className="text-slate-600 text-[11px] leading-relaxed">
                  Unduh seluruh data rekapitulasi 12 bulan dan pagu anggaran untuk tahun 2026 s.d. 2030 ke dalam berkas cadangan JSON di komputer Anda.
                </p>
                <div className="pt-2 flex justify-end">
                  <button
                    type="button"
                    onClick={handleExportJson}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-xs transition-colors cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    <span>Unduh Cadangan JSON</span>
                  </button>
                </div>
              </div>

              {/* Impor Section */}
              <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 text-xs space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 font-bold text-slate-900">
                    <Upload className="w-4 h-4 text-indigo-600" />
                    <span>Impor Cadangan Database Lokal</span>
                  </div>
                  {!isUnlocked && (
                    <span className="text-[10px] text-amber-800 bg-amber-100 px-2 py-0.5 rounded font-medium">
                      Perlu Buka Kunci
                    </span>
                  )}
                </div>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={handleFileChange}
                  className="hidden"
                />

                <div
                  onClick={() => fileInputRef.current?.click()}
                  className="border-2 border-dashed border-slate-300 hover:border-indigo-400 bg-white hover:bg-indigo-50/30 rounded-xl p-5 text-center cursor-pointer transition-colors"
                >
                  <Upload className="w-6 h-6 text-indigo-600 mx-auto mb-1.5" />
                  <p className="text-xs font-semibold text-slate-800">
                    Klik untuk Memilih File Cadangan Database (.JSON)
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Memuat kembali struktur data SiBensin yang tersimpan
                  </p>
                </div>

                {importPreview.error && (
                  <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-xs flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>{importPreview.error}</span>
                  </div>
                )}

                {importPreview.data && (
                  <div className="p-3.5 bg-blue-50/70 border border-blue-200 rounded-xl text-xs space-y-2">
                    <div className="flex items-center justify-between font-semibold text-blue-950">
                      <span className="flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4 text-blue-600" />
                        Pratinjau File: {importPreview.file?.name}
                      </span>
                      <span className="text-[11px] font-mono bg-blue-100 text-blue-800 px-2 py-0.5 rounded">
                        {importPreview.years.length} Tahun Anggaran
                      </span>
                    </div>
                    <div className="flex items-center justify-end pt-1">
                      <button
                        type="button"
                        onClick={handleApplyImport}
                        className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-xs cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>Terapkan Database</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 3: KUNCI & LAYAR APLIKASI */}
          {activeTab === 'account' && (
            <div className="space-y-4">
              {/* Screen Lock Control Card */}
              <div className="p-4 bg-slate-900 text-white rounded-xl border border-slate-800 text-xs space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 font-bold">
                    <MonitorCheck className="w-4 h-4 text-blue-400" />
                    <span>Kontrol Layar Aplikasi (Login Administrator)</span>
                  </div>
                  <span className="text-[10px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 px-2.5 py-0.5 rounded-full font-semibold">
                    Layar Terbuka
                  </span>
                </div>
                <p className="text-[11px] text-slate-300 leading-relaxed">
                  Tutup layar aplikasi untuk mengamankan seluruh tampilan dashboard saat ditinggalkan. Untuk membuka kembali layar aplikasi, diperlukan login akun Administrator (<strong className="font-mono text-white">admin</strong>).
                </p>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onCloseScreen();
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-xl shadow-xs transition-colors cursor-pointer"
                  >
                    <MonitorOff className="w-3.5 h-3.5" />
                    <span>Tutup Layar Aplikasi</span>
                  </button>
                </div>
              </div>

              {/* Database Edit Access Card */}
              <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 text-xs space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 font-bold text-slate-900">
                    <Lock className="w-4 h-4 text-blue-600" />
                    <span>Status Hak Akses Edit Database</span>
                  </div>
                  {isUnlocked ? (
                    <span className="text-[10px] bg-emerald-100 text-emerald-800 border border-emerald-200 px-2.5 py-0.5 rounded-full font-semibold flex items-center gap-1">
                      <Unlock className="w-3 h-3 text-emerald-600" />
                      Terbuka (Hak Edit Aktif)
                    </span>
                  ) : (
                    <span className="text-[10px] bg-slate-200 text-slate-700 px-2.5 py-0.5 rounded-full font-semibold flex items-center gap-1">
                      <Lock className="w-3 h-3 text-slate-500" />
                      Terkunci (Mode Baca)
                    </span>
                  )}
                </div>

                <div className="p-3 bg-white border border-slate-200 rounded-xl space-y-2">
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div>
                      <span className="text-slate-500 block">User Resmi Aplikasi:</span>
                      <strong className="text-slate-900 font-mono">admin</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Status Sesi Saat Ini:</span>
                      <strong className="text-slate-900">
                        {isUnlocked
                          ? `${activeAccount?.username || 'admin'} (Terotentikasi)`
                          : 'Belum Masuk'}
                      </strong>
                    </div>
                  </div>
                </div>

                <div className="pt-1 flex items-center justify-between">
                  <p className="text-[11px] text-slate-500">
                    Buka kunci untuk mengedit tabel, mengubah anggaran, dan memulihkan data.
                  </p>
                  {isUnlocked ? (
                    <button
                      type="button"
                      onClick={() => {
                        onLockDatabase();
                        showToast('Database berhasil dikunci kembali.');
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-amber-900 bg-amber-100 hover:bg-amber-200 border border-amber-300 rounded-xl transition-colors cursor-pointer"
                    >
                      <Lock className="w-3.5 h-3.5" />
                      <span>Kunci Database</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onRequestUnlock();
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-xs transition-colors cursor-pointer"
                    >
                      <Unlock className="w-3.5 h-3.5" />
                      <span>Buka Kunci Akun</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: RESET STANDAR */}
          {activeTab === 'reset' && (
            <div className="space-y-4">
              <div className="p-4 bg-amber-50/60 rounded-xl border border-amber-200 text-xs space-y-3">
                <div className="flex items-center gap-2 font-bold text-amber-900">
                  <AlertTriangle className="w-4 h-4 text-amber-600" />
                  <span>Pulihkan ke Data Awal Bawaan Dokumen</span>
                </div>
                <p className="text-slate-600 text-[11px] leading-relaxed">
                  Tindakan ini akan mengembalikan seluruh nilai tabel rekapitulasi, pagu anggaran, serta rincian jenis BBM ke standar dokumen asli (Pertamax, Dex Kadin, dan Dex Toilet).
                </p>

                {!confirmFactoryReset ? (
                  <div className="pt-2 flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        if (!isUnlocked) {
                          onRequestUnlock();
                          return;
                        }
                        setConfirmFactoryReset(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-rose-700 bg-white hover:bg-rose-50 border border-rose-300 rounded-xl shadow-2xs transition-colors cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5 text-rose-600" />
                      <span>Pulihkan ke Data Asli Bawaan</span>
                    </button>
                  </div>
                ) : (
                  <div className="p-3 bg-white border border-rose-300 rounded-xl space-y-2.5">
                    <p className="text-xs font-semibold text-rose-800">
                      Yakin ingin menimpa seluruh data saat ini dengan data default bawaan?
                    </p>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmFactoryReset(false)}
                        className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                      >
                        Batal
                      </button>
                      <button
                        type="button"
                        onClick={handleFactoryReset}
                        className="px-3.5 py-1.5 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-lg cursor-pointer"
                      >
                        Ya, Reset Data
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-[11px] text-slate-500">
          <span>
            {activeAccount
              ? `Login: ${activeAccount.username} (${activeAccount.name})`
              : 'Akses: Mode Baca (Terkunci)'}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors cursor-pointer"
          >
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
};
