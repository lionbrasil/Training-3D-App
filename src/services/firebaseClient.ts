import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);

export const firebaseAuth = getAuth(app);
export const firestoreDb = firebaseConfig.firestoreDatabaseId
  ? getFirestore(app, firebaseConfig.firestoreDatabaseId)
  : getFirestore(app);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: firebaseAuth.currentUser?.uid,
      email: firebaseAuth.currentUser?.email,
      emailVerified: firebaseAuth.currentUser?.emailVerified,
      isAnonymous: firebaseAuth.currentUser?.isAnonymous,
      tenantId: firebaseAuth.currentUser?.tenantId,
      providerInfo:
        firebaseAuth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testFirestoreConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(firestoreDb, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return false;
    }
    // Permission denied / not-found proves live roundtrip to Firestore succeeded
    return true;
  }
}

function mapFirebaseAuthErrorMessage(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  const host = typeof window !== 'undefined' ? window.location.hostname : '';
  switch (code) {
    case 'auth/popup-closed-by-user':
      return 'A janela de autenticação Google foi fechada antes de concluir o acesso.';
    case 'auth/cancelled-popup-request':
      return 'Outra janela de autenticação já estava em andamento. Tente novamente.';
    case 'auth/popup-blocked':
      return 'O navegador bloqueou a janela pop-up do Google. Permita pop-ups para este site ou abra o aplicativo em uma nova aba.';
    case 'auth/operation-not-supported-in-this-environment':
      return 'Autenticação Google bloqueada neste ambiente incorporado. Abra o aplicativo em uma nova aba do navegador.';
    case 'auth/unauthorized-domain':
      return `Domínio (${host || 'atual'}) não autorizado no Firebase Auth. Adicione-o em Authentication > Settings > Authorized domains.`;
    case 'auth/network-request-failed':
      return 'Sem conexão de rede para validar a conta Google. Verifique sua internet.';
    default:
      return err instanceof Error && err.message
        ? err.message
        : 'Não foi possível concluir a autenticação com Google.';
  }
}

export async function signInWithGoogleForPlatform(): Promise<{
  user: User;
  idToken: string;
}> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    const result = await signInWithPopup(firebaseAuth, provider);
    const idToken = await result.user.getIdToken(true);
    return { user: result.user, idToken };
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    const isTopLevelWindow = typeof window !== 'undefined' && window.self === window.top;
    if (
      isTopLevelWindow &&
      (code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment')
    ) {
      await signInWithRedirect(firebaseAuth, provider);
      throw new Error('Redirecionando para autenticação Google...');
    }
    throw new Error(mapFirebaseAuthErrorMessage(err));
  }
}

export async function getRedirectAuthResultForPlatform(): Promise<{
  user: User;
  idToken: string;
} | null> {
  try {
    const result = await getRedirectResult(firebaseAuth);
    if (!result?.user) return null;
    const idToken = await result.user.getIdToken(true);
    return { user: result.user, idToken };
  } catch {
    return null;
  }
}

export async function signOutFirebaseClient(): Promise<void> {
  try {
    await firebaseAuth.signOut();
  } catch {
    // Ignore client sign-out error
  }
}

/**
 * Mirrors minimal publication metadata to Firestore when signed in via Firebase Auth
 * so Firestore rules stay synchronized with Express publications.
 */
export async function syncScopedAppPublicationToFirestore(params: {
  id: string;
  publicationCode: string;
  slug: string;
  scopeType: 'equipment' | 'category' | 'content';
  targetId: string;
  published: boolean;
  accessMode: 'public' | 'authenticated' | 'private';
  allowedContentIds: string[];
  allowed3DAssetIds: string[];
  allowedRoles: string[];
}): Promise<void> {
  const currentUser = firebaseAuth.currentUser;
  if (!currentUser || !currentUser.emailVerified) return;

  const docPath = `apps/${params.id}`;
  try {
    const ref = doc(collection(firestoreDb, 'apps'), params.id);
    const snap = await getDoc(ref);
    const payload = {
      id: params.id.slice(0, 128),
      publicationCode: params.publicationCode.slice(0, 64),
      slug: params.slug.slice(0, 64),
      scopeType: params.scopeType,
      targetId: params.targetId.slice(0, 128),
      ownerId: snap.exists() ? String(snap.data()?.ownerId || currentUser.uid) : currentUser.uid,
      published: params.published,
      accessMode: params.accessMode,
      allowedContentIds: params.allowedContentIds.slice(0, 100),
      allowed3DAssetIds: params.allowed3DAssetIds.slice(0, 50),
      allowedRoles: params.allowedRoles.slice(0, 10),
      createdAt: snap.exists() ? snap.data()?.createdAt : serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, payload, { merge: false });
  } catch (error) {
    // Only log diagnostic context for non-permission/quota or surface structured error safely
    console.warn('Firestore app mirror skipped:', error instanceof Error ? error.message : String(error));
  }
}
