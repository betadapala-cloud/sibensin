import { YearlyStore, DEFAULT_YEARLY_DATA } from '../data/bbmData';
import { clearCachedDriveToken } from './googleDriveAuth';

export const TARGET_DRIVE_FOLDER_NAME = 'SIBENSIN';

export interface DriveFolderInfo {
  id: string;
  name: string;
  webViewLink?: string;
  modifiedTime?: string;
}

export interface DriveBackupFile {
  id: string;
  name: string;
  size?: string;
  modifiedTime?: string;
  createdTime?: string;
  mimeType?: string;
  webViewLink?: string;
}

export interface ParsedBackupResult {
  yearlyStore: YearlyStore;
  years: number[];
  meta: {
    app: string;
    version: string;
    exportedAt: string;
    exportedBy?: string;
  };
}

export class DriveAuthExpiredError extends Error {
  constructor(message = 'Sesi Google Drive telah berakhir. Silakan masuk kembali.') {
    super(message);
    this.name = 'DriveAuthExpiredError';
  }
}

async function driveFetch(url: string, accessToken: string, options: RequestInit = {}): Promise<Response> {
  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(options.headers || {}),
    },
  });

  if (res.status === 401) {
    clearCachedDriveToken();
    throw new DriveAuthExpiredError();
  }

  if (!res.ok) {
    let errDetail = `HTTP ${res.status}`;
    try {
      const errJson = await res.json();
      errDetail = errJson?.error?.message || errDetail;
    } catch {
      // ignore non-json error body
    }
    throw new Error(`Google Drive API Error: ${errDetail}`);
  }

  return res;
}

/**
 * Find the existing SIBENSIN folder in the user's Google Drive
 */
export async function findSibensinFolder(accessToken: string): Promise<DriveFolderInfo | null> {
  const query = encodeURIComponent(
    `name = '${TARGET_DRIVE_FOLDER_NAME}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
  );
  const fields = encodeURIComponent('files(id, name, webViewLink, modifiedTime)');
  const url = `https://www.googleapis.com/drive/v3/files?q=${query}&fields=${fields}&spaces=drive&includeItemsFromAllDrives=true&supportsAllDrives=true&orderBy=modifiedTime desc`;

  const res = await driveFetch(url, accessToken);
  const data = await res.json();
  const files: DriveFolderInfo[] = data.files || [];

  if (files.length === 0) {
    return null;
  }

  // Prefer exact case match 'SIBENSIN' if multiple exist
  const exactMatch = files.find((f) => f.name === TARGET_DRIVE_FOLDER_NAME);
  return exactMatch || files[0];
}

/**
 * Create the SIBENSIN folder in Google Drive root if it does not exist yet
 */
export async function createSibensinFolder(accessToken: string): Promise<DriveFolderInfo> {
  const url = 'https://www.googleapis.com/drive/v3/files?fields=id,name,webViewLink,modifiedTime';
  const res = await driveFetch(url, accessToken, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: TARGET_DRIVE_FOLDER_NAME,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });

  return await res.json();
}

/**
 * List backup files inside the SIBENSIN folder
 */
export async function listBackupsInFolder(
  accessToken: string,
  folderId: string
): Promise<DriveBackupFile[]> {
  const query = encodeURIComponent(
    `'${folderId}' in parents and trashed = false and mimeType != 'application/vnd.google-apps.folder'`
  );
  const fields = encodeURIComponent(
    'files(id, name, size, modifiedTime, createdTime, mimeType, webViewLink)'
  );
  const url = `https://www.googleapis.com/drive/v3/files?q=${query}&fields=${fields}&orderBy=modifiedTime desc&pageSize=50&includeItemsFromAllDrives=true&supportsAllDrives=true`;

  const res = await driveFetch(url, accessToken);
  const data = await res.json();
  return (data.files || []) as DriveBackupFile[];
}

/**
 * Upload a new backup JSON file or overwrite an existing one in the SIBENSIN folder
 */
export async function backupDatabaseToDrive(
  accessToken: string,
  folderId: string,
  yearlyStore: YearlyStore,
  fileName: string,
  exportedBy: string,
  existingFileId?: string
): Promise<DriveBackupFile> {
  const now = new Date();
  const payload = {
    app: 'SiBensin - Rekapitulasi Penggunaan BBM Sekretariat',
    version: '2.0.0',
    exportedAt: now.toISOString(),
    exportedBy,
    yearsIncluded: Object.keys(yearlyStore).map(Number),
    yearlyStore,
  };
  const jsonStr = JSON.stringify(payload, null, 2);

  if (existingFileId) {
    const url = `https://www.googleapis.com/upload/drive/v3/files/${existingFileId}?uploadType=media&fields=id,name,size,modifiedTime,createdTime,mimeType,webViewLink&supportsAllDrives=true`;
    const res = await driveFetch(url, accessToken, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
      },
      body: jsonStr,
    });
    return await res.json();
  }

  const normalizedName = fileName.endsWith('.json') ? fileName : `${fileName}.json`;
  const metadata = {
    name: normalizedName,
    parents: [folderId],
    mimeType: 'application/json',
  };

  const formData = new FormData();
  formData.append(
    'metadata',
    new Blob([JSON.stringify(metadata)], { type: 'application/json' })
  );
  formData.append('file', new Blob([jsonStr], { type: 'application/json' }));

  const url =
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,size,modifiedTime,createdTime,mimeType,webViewLink&supportsAllDrives=true';

  const res = await driveFetch(url, accessToken, {
    method: 'POST',
    body: formData,
  });

  return await res.json();
}

/**
 * Download and validate a backup JSON file from the SIBENSIN folder
 */
export async function downloadAndParseDriveBackup(
  accessToken: string,
  fileId: string
): Promise<ParsedBackupResult> {
  const url = `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media&supportsAllDrives=true`;
  const res = await driveFetch(url, accessToken);
  const text = await res.text();

  let parsed: any;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('File cadangan bukan JSON yang valid.');
  }

  let dataToLoad: YearlyStore | null = null;
  let metaObj = {
    app: 'SiBensin Backup',
    version: '1.0',
    exportedAt: 'Tidak diketahui',
    exportedBy: undefined as string | undefined,
  };

  if (parsed && typeof parsed === 'object') {
    if (parsed.yearlyStore && typeof parsed.yearlyStore === 'object') {
      dataToLoad = parsed.yearlyStore;
      metaObj = {
        app: parsed.app || 'SiBensin Backup',
        version: parsed.version || '2.0.0',
        exportedAt: parsed.exportedAt || 'Tidak diketahui',
        exportedBy: parsed.exportedBy,
      };
    } else if (parsed[2026] || parsed['2026']) {
      dataToLoad = parsed;
      metaObj = {
        app: 'SiBensin Direct Store',
        version: '1.0',
        exportedAt: 'Manual / Standar',
        exportedBy: undefined,
      };
    }
  }

  if (!dataToLoad) {
    throw new Error('Format file di Google Drive tidak sesuai struktur database SiBensin.');
  }

  const years = Object.keys(dataToLoad)
    .map(Number)
    .filter((y) => !Number.isNaN(y));

  if (years.length === 0) {
    throw new Error('Tidak ada data tahun anggaran yang ditemukan pada file cadangan.');
  }

  const merged: YearlyStore = {
    ...DEFAULT_YEARLY_DATA,
    ...dataToLoad,
  };

  return {
    yearlyStore: merged,
    years,
    meta: metaObj,
  };
}

/**
 * Permanently delete a backup file from Google Drive
 */
export async function deleteDriveBackupFile(
  accessToken: string,
  fileId: string
): Promise<void> {
  const url = `https://www.googleapis.com/drive/v3/files/${fileId}?supportsAllDrives=true`;
  await driveFetch(url, accessToken, {
    method: 'DELETE',
  });
}
