import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import { getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import { getFirestore, doc, collection, getDocFromServer, getDocsFromServer, onSnapshot, setDoc, updateDoc, runTransaction, serverTimestamp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';
import { firebaseConfig } from './firebase-config.mjs';

let auth, db;
const access = uid => doc(db, 'access', uid);
const records = uid => doc(db, 'progress', uid);
const owner = uid => { if (auth.currentUser?.uid !== uid) throw Error('Account changed'); };
export async function init(render) {
  if (!firebaseConfig.apiKey || !firebaseConfig.projectId) throw Error('Firebase configuration required');
  const app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = getFirestore(app);
  let stop = () => {};
  let sequence = 0;
  onAuthStateChanged(auth, async user => {
    const id = ++sequence;
    stop();
    if (!user) return render(null);
    try {
      const admin = (await getDocFromServer(doc(db, 'admins', user.uid))).exists();
      if (id !== sequence) return;
      let statusSeen = Symbol();
      stop = onSnapshot(access(user.uid), { includeMetadataChanges: true }, snap => {
        if (id !== sequence || snap.metadata.fromCache || snap.metadata.hasPendingWrites) return;
        const status = snap.data()?.status ?? '';
        if (status === statusSeen) return;
        statusSeen = status;
        render(user, status, admin);
      }, () => { if (id === sequence) render(user, 'error', false); });
    } catch {
      if (id === sequence) render(user, 'error', false);
    }
  });
}
export function login() {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  return signInWithPopup(auth, provider);
}
export function logout() { return signOut(auth); }
export async function requestAccess() {
  const user = auth.currentUser;
  owner(user?.uid);
  await setDoc(access(user.uid), { email: user.email, status: 'pending', requestedAt: serverTimestamp() });
}
export async function requests() {
  return (await getDocsFromServer(collection(db, 'access'))).docs.map(d => ({ ...d.data(), id: d.id }));
}
export function decide(uid, status) {
  return updateDoc(access(uid), { status, reviewedAt: serverTimestamp() });
}
export async function load(uid) {
  owner(uid);
  const [bank, progress] = await Promise.all([
    getDocFromServer(doc(db, 'exam', 'bank')),
    getDocFromServer(records(uid))
  ]);
  const subjects = JSON.parse(bank.data()?.json ?? 'null');
  if (!Array.isArray(subjects) || subjects.length !== 5) throw Error('Bank missing or invalid');
  const saved = progress.data();
  return [subjects, saved ? { state: JSON.parse(saved.json), revision: saved.revision } : { state: null, revision: '' }];
}
export async function save(uid, state, expected) {
  owner(uid);
  return runTransaction(db, async transaction => {
    owner(uid);
    const ref = records(uid);
    const stored = await transaction.get(ref);
    if ((stored.data()?.revision ?? '') !== expected) {
      const err = Error('Newer progress'); err.conflict = true; throw err;
    }
    const revision = crypto.randomUUID();
    transaction.set(ref, { json: JSON.stringify(state), updatedAt: serverTimestamp(), revision });
    return revision;
  });
}
