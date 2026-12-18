import {
  GoogleAuthProvider,
  signInWithPopup,
  onAuthStateChanged,
  User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import { auth } from './firebaseFirestore';

export const DRIVE_SCOPES = ['https://www.googleapis.com/auth/drive'];

const provider = new GoogleAuthProvider();
DRIVE_SCOPES.forEach((scope) => provider.addScope(scope));

let isSigningIn = false;
// Cache the OAuth access token strictly in memory (never in localStorage/sessionStorage)
let cachedAccessToken: string | null = null;

export class DriveUnauthorizedDomainError extends Error {
  hostname: string;
  projectId: string;
  consoleUrl: string;

  constructor(hostname: string, projectId: string) {
    super(
      `Domain "${hostname}" belum terdaftar di Authorized Domains Firebase Auth (Project: ${projectId}).`
    );
    this.name = 'DriveUnauthorizedDomainError';
    this.hostname = hostname;
    this.projectId = projectId;
    this.consoleUrl = `https://console.firebase.google.com/project/${projectId}/authentication/settings`;
  }
}

export const initDriveAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: (user: User | null) => void
) => {
  if (!auth) {
    if (onAuthFailure) onAuthFailure(null);
    return () => {};
  }

  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      if (cachedAccessToken) {
        if (onAuthSuccess) onAuthSuccess(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        if (onAuthFailure) onAuthFailure(user);
      }
    } else {
      cachedAccessToken = null;
      if (onAuthFailure) onAuthFailure(null);
    }
  });
};

export const googleDriveSignIn = async (): Promise<{
  user: User;
  accessToken: string;
}> => {
  if (!auth) {
    throw new Error('Firebase Auth belum terinisialisasi.');
  }

  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Gagal mendapatkan token akses Google Drive.');
    }

    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } catch (error: any) {
    if (error?.code === 'auth/unauthorized-domain') {
      const hostname =
        typeof window !== 'undefined' ? window.location.hostname : 'domain-vercel-anda';
      const projectId = firebaseConfig.projectId || 'gen-lang-client-0513248150';
      throw new DriveUnauthorizedDomainError(hostname, projectId);
    }
    throw error;
  } finally {
    isSigningIn = false;
  }
};

export const getDriveAccessToken = (): string | null => {
  return cachedAccessToken;
};

export const clearCachedDriveToken = (): void => {
  cachedAccessToken = null;
};

export const googleDriveLogout = async (): Promise<void> => {
  cachedAccessToken = null;
  if (auth) {
    await auth.signOut();
  }
};
