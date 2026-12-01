import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import type { Ingredient, StoreSettings, Transaction } from '../types.ts';

const SCOPES = ['https://www.googleapis.com/auth/drive.file'];

const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
const auth = getAuth(app);

const provider = new GoogleAuthProvider();
for (const scope of SCOPES) {
  provider.addScope(scope);
}

let isSigningIn = false;
let cachedAccessToken: string | null = null;

export function initDriveAuth(
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void,
) {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user && cachedAccessToken) {
      onAuthSuccess?.(user, cachedAccessToken);
    } else if (!isSigningIn) {
      if (!user) cachedAccessToken = null;
      onAuthFailure?.();
    }
  });
}

export async function googleDriveSignIn(): Promise<{ user: User; accessToken: string }> {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Token akses Google Drive tidak diterima dari Firebase Auth.');
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
}

export async function googleDriveSignOut(): Promise<void> {
  await auth.signOut();
  cachedAccessToken = null;
}

export function getDriveAccessToken(): string | null {
  return cachedAccessToken;
}

async function ensureBackupFolder(accessToken: string, existingFolderId: string | null): Promise<string> {
  if (existingFolderId) {
    const check = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(existingFolderId)}?fields=id,trashed`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    if (check.ok) {
      const meta = (await check.json()) as { id: string; trashed?: boolean };
      if (!meta.trashed) return meta.id;
    }
  }

  const query = encodeURIComponent(
    "name='KasirNusa Backup' and mimeType='application/vnd.google-apps.folder' and trashed=false",
  );
  const searchRes = await fetch(`https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id,name)`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (searchRes.ok) {
    const list = (await searchRes.json()) as { files?: Array<{ id: string }> };
    if (list.files && list.files.length > 0) {
      return list.files[0].id;
    }
  }

  const createRes = await fetch('https://www.googleapis.com/drive/v3/files', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: 'KasirNusa Backup',
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
  if (!createRes.ok) {
    const errText = await createRes.text();
    throw new Error(`Gagal membuat folder Google Drive: ${errText}`);
  }
  const created = (await createRes.json()) as { id: string };
  return created.id;
}

async function upsertDriveFile(
  accessToken: string,
  folderId: string,
  fileName: string,
  mimeType: string,
  content: string,
): Promise<void> {
  const safeName = fileName.replace(/'/g, "\\'");
  const q = encodeURIComponent(
    `name='${safeName}' and '${folderId}' in parents and trashed=false`,
  );
  const searchRes = await fetch(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id)`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  let existingId: string | null = null;
  if (searchRes.ok) {
    const data = (await searchRes.json()) as { files?: Array<{ id: string }> };
    if (data.files && data.files.length > 0) {
      existingId = data.files[0].id;
    }
  }

  const boundary = 'kasirnusa_drive_boundary_' + Date.now();
  const metadata = existingId
    ? { name: fileName, mimeType }
    : { name: fileName, mimeType, parents: [folderId] };

  const body =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: ${mimeType}; charset=UTF-8\r\n\r\n` +
    `${content}\r\n` +
    `--${boundary}--`;

  const url = existingId
    ? `https://www.googleapis.com/upload/drive/v3/files/${existingId}?uploadType=multipart`
    : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart';

  const res = await fetch(url, {
    method: existingId ? 'PATCH' : 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body,
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gagal mengunggah ${fileName} ke Google Drive: ${errText}`);
  }
}

export async function syncPosDataToGoogleDrive(params: {
  transactions: Transaction[];
  ingredients: Ingredient[];
  settings: StoreSettings;
}): Promise<{ folderId: string; filesSynced: string[] }> {
  const accessToken = getDriveAccessToken();
  if (!accessToken) {
    throw new Error('Silakan hubungkan akun Google terlebih dahulu.');
  }

  const folderId = await ensureBackupFolder(accessToken, params.settings.driveFolderId);

  const salesJson = JSON.stringify(
    {
      storeName: params.settings.storeName,
      exportedAt: new Date().toISOString(),
      totalTransactions: params.transactions.length,
      transactions: params.transactions,
    },
    null,
    2,
  );

  const stockJson = JSON.stringify(
    {
      storeName: params.settings.storeName,
      exportedAt: new Date().toISOString(),
      totalIngredients: params.ingredients.length,
      ingredients: params.ingredients,
    },
    null,
    2,
  );

  const csvRows = [
    ['No Struk', 'Tanggal', 'Kasir', 'Metode Pembayaran', 'Subtotal', 'Diskon', 'Pajak', 'Total'].join(','),
    ...params.transactions.map((t) =>
      [
        `"${t.receiptNumber}"`,
        `"${t.createdAt}"`,
        `"${t.cashierName}"`,
        `"${t.paymentProvider}"`,
        t.subtotal,
        t.itemDiscountTotal + t.cartDiscountAmount,
        t.taxAmount,
        t.grandTotal,
      ].join(','),
    ),
  ].join('\n');

  const files = [
    { name: 'penjualan-kasir.json', mimeType: 'application/json', content: salesJson },
    { name: 'stok-bahan.json', mimeType: 'application/json', content: stockJson },
    { name: 'ringkasan-penjualan.csv', mimeType: 'text/csv', content: csvRows },
  ];

  for (const f of files) {
    await upsertDriveFile(accessToken, folderId, f.name, f.mimeType, f.content);
  }

  return {
    folderId,
    filesSynced: files.map((f) => f.name),
  };
}
