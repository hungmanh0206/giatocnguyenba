'use client';

import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import { canEditFamily, type FamilyRole } from '@/lib/access';
import {
  memberChangeError,
  memberDeletionError,
  removeMemberAndLinks,
  seedMembers,
  upsertMemberAndLinks,
  validateMember,
  type Member,
} from '@/lib/family';
import {
  firebaseConfigurationError,
  isFirebaseConfigured,
} from '@/lib/firebase/config';
import {
  changeFirebasePassword,
  getFirebaseServices,
  requestPasswordReset,
  signInWithPassword as signInWithFirebasePassword,
  signInWithGoogle,
  signOutFromFirebase,
} from '@/lib/firebase/client';
import {
  deleteFirestoreMember,
  saveFirestoreMember,
  subscribeToFamilyMembers,
  subscribeToFamilyRole,
} from '@/lib/firebase/firestore';

export type FamilyConnection = {
  mode: 'demo' | 'loading' | 'connected' | 'error';
  message?: string;
  user: Pick<User, 'uid' | 'displayName' | 'email'> | null;
  role: FamilyRole | null;
  roleLoading: boolean;
  roleMessage?: string;
};

type FamilyContextValue = {
  members: Member[];
  connection: FamilyConnection;
  save: (person: Member) => Promise<string | null>;
  remove: (memberId: string) => Promise<string | null>;
  reset: () => void;
  signIn: () => Promise<string | null>;
  signInWithPassword: (email: string, password: string) => Promise<string | null>;
  requestPasswordReset: (email: string) => Promise<string | null>;
  changePassword: (currentPassword: string, nextPassword: string) => Promise<string | null>;
  signOut: () => Promise<void>;
};

const demoConnection: FamilyConnection = {
  mode: 'demo',
  user: null,
  role: null,
  roleLoading: false,
};

const FamilyContext = createContext<FamilyContextValue>({
  members: seedMembers,
  connection: demoConnection,
  save: async () => null,
  remove: async () => null,
  reset: () => {},
  signIn: async () => null,
  signInWithPassword: async () => null,
  requestPasswordReset: async () => null,
  changePassword: async () => null,
  signOut: async () => {},
});

function messageFor(error: unknown, context: 'connection' | 'write' = 'connection') {
  const code =
    typeof error === 'object' && error && 'code' in error
      ? String(error.code)
      : '';
  if (code.includes('permission-denied')) {
    return context === 'write'
      ? 'Firestore từ chối dữ liệu cần ghi. Hãy tải lại trang để đồng bộ quyền và thử lại.'
      : 'Tài khoản này chưa được cấp quyền quản trị gia phả.';
  }
  if (code.includes('resource-exhausted')) {
    return 'Hôm nay đã hết lượt truy cập dữ liệu miễn phí của Firebase. Lượt mới có lại vào khoảng 14–15 giờ chiều, khi đó hãy tải lại trang.';
  }
  if (code.includes('popup-closed-by-user')) {
    return 'Đăng nhập đã được đóng trước khi hoàn tất.';
  }
  if (code.includes('unauthorized-domain')) {
    return 'Tên miền này chưa được thêm vào danh sách miền được phép của Firebase Authentication.';
  }
  if (code.includes('invalid-email')) {
    return 'Địa chỉ email không hợp lệ.';
  }
  if (code.includes('invalid-credential') || code.includes('wrong-password')) {
    return 'Email hoặc mật khẩu không đúng.';
  }
  if (code.includes('operation-not-allowed')) {
    return 'Đăng nhập bằng email và mật khẩu chưa được bật trong Firebase Authentication.';
  }
  if (code.includes('weak-password')) {
    return 'Mật khẩu mới cần có ít nhất 6 ký tự.';
  }
  if (code.includes('requires-recent-login')) {
    return 'Nhập đúng mật khẩu hiện tại để xác thực trước khi đổi mật khẩu.';
  }
  if (code.includes('too-many-requests')) {
    return 'Đã có quá nhiều lần thử. Vui lòng chờ ít phút rồi thử lại.';
  }
  return 'Không thể kết nối Firebase. Kiểm tra cấu hình, quyền truy cập và kết nối mạng.';
}

/** Lets visitors see an edit at once instead of within the hour. */
async function refreshSharedMembers() {
  try {
    const token = await getFirebaseServices().auth.currentUser?.getIdToken();
    if (!token) return;
    await fetch('/api/family/members/refresh', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch (error) {
    console.warn('[family] The shared copy could not be refreshed', error);
  }
}

export function FamilyProvider({ children }: { children: ReactNode }) {
  const [members, setMembers] = useState<Member[]>(seedMembers);
  const [user, setUser] = useState<FamilyConnection['user']>(null);
  const [role, setRole] = useState<FamilyRole | null>(null);
  const [roleLoading, setRoleLoading] = useState(false);
  const [roleMessage, setRoleMessage] = useState<string | undefined>();
  const [dataStatus, setDataStatus] = useState<
    Pick<FamilyConnection, 'mode' | 'message'>
  >(() => {
    if (firebaseConfigurationError) {
      return { mode: 'error', message: firebaseConfigurationError };
    }
    return isFirebaseConfigured ? { mode: 'loading' } : { mode: 'demo' };
  });

  useEffect(() => {
    if (!isFirebaseConfigured) return;

    try {
      const { auth } = getFirebaseServices();
      return onAuthStateChanged(auth, (nextUser: User | null) => {
        const safeUser = nextUser
          ? {
              uid: nextUser.uid,
              displayName: nextUser.displayName,
              email: nextUser.email,
            }
          : null;
        setUser(safeUser);
        setRole(null);
        setRoleMessage(undefined);
        setRoleLoading(Boolean(safeUser));
      });
    } catch (error) {
      setDataStatus({ mode: 'error', message: messageFor(error) });
    }
  }, []);

  // Firestore charges for every record read. Visitors therefore get the copy
  // the server keeps; only someone who can edit listens to the records live.
  const editing = canEditFamily(role);
  useEffect(() => {
    if (!isFirebaseConfigured) return;

    let active = true;
    let stopListening: (() => void) | undefined;
    const listen = () => {
      try {
        const { db } = getFirebaseServices();
        stopListening = subscribeToFamilyMembers(
          db,
          (nextMembers) => {
            if (nextMembers.length) {
              setMembers(nextMembers);
              setDataStatus({ mode: 'connected' });
              return;
            }

            setMembers(seedMembers);
            setDataStatus({
              mode: 'demo',
              message: 'Firestore chưa có hồ sơ hợp lệ, đang hiển thị dữ liệu mẫu.',
            });
          },
          (error) => {
            // Records already on screen are newer than the bundled ones.
            setDataStatus({
              mode: 'demo',
              message: `${messageFor(error)} Đang hiển thị dữ liệu đã lưu trước đó.`,
            });
          },
        );
      } catch (error) {
        setDataStatus({ mode: 'error', message: messageFor(error) });
      }
    };

    if (editing) {
      // No saving on top of the shared copy, which may be older.
      setDataStatus({ mode: 'loading' });
      listen();
    } else {
      fetch('/api/family/members', { cache: 'no-store' })
        .then(async (response) => {
          if (!response.ok) throw new Error(String(response.status));
          const data = (await response.json()) as { members: Member[] };
          if (!active) return;
          setMembers(data.members);
          setDataStatus({ mode: 'connected' });
        })
        .catch(() => {
          if (active) listen();
        });
    }
    return () => {
      active = false;
      stopListening?.();
    };
  }, [editing]);

  useEffect(() => {
    if (!isFirebaseConfigured || !user) return;

    try {
      const { db } = getFirebaseServices();
      setRoleLoading(true);
      return subscribeToFamilyRole(
        db,
        user.uid,
        (nextRole) => {
          setRole(nextRole);
          setRoleLoading(false);
          setRoleMessage(
            nextRole
              ? undefined
              : 'Tài khoản này chưa được cấp quyền quản trị gia phả.',
          );
        },
        (error) => {
          setRole(null);
          setRoleLoading(false);
          setRoleMessage(messageFor(error));
        },
      );
    } catch (error) {
      setRole(null);
      setRoleLoading(false);
      setRoleMessage(messageFor(error));
    }
  }, [user]);

  const connection: FamilyConnection = {
    ...dataStatus,
    user,
    role,
    roleLoading,
    roleMessage,
  };

  async function save(person: Member) {
    const changeError = memberChangeError(person, members);
    if (changeError) return changeError;
    const error = validateMember(person, members);
    if (error) return error;

    if (firebaseConfigurationError) return firebaseConfigurationError;
    if (!isFirebaseConfigured) {
      setMembers((current) => upsertMemberAndLinks(current, person));
      return null;
    }

    if (!user) return 'Hãy đăng nhập tài khoản quản trị trước khi cập nhật.';
    if (!canEditFamily(role)) {
      return 'Tài khoản này không có quyền chỉnh sửa gia phả.';
    }
    if (connection.mode !== 'connected') {
      return connection.message || 'Dữ liệu đang tải. Vui lòng thử lại sau ít phút.';
    }

    try {
      const { db } = getFirebaseServices();
      await saveFirestoreMember(db, person);
      void refreshSharedMembers();
      return null;
    } catch (error) {
      return messageFor(error, 'write');
    }
  }

  async function remove(memberId: string) {
    const person = members.find((member) => member.id === memberId);
    if (!person) {
      return 'Hồ sơ này không còn tồn tại.';
    }
    const deletionError = memberDeletionError(person, members);
    if (deletionError) return deletionError;
    if (firebaseConfigurationError) return firebaseConfigurationError;
    if (!isFirebaseConfigured) {
      setMembers((current) => removeMemberAndLinks(current, memberId));
      return null;
    }
    if (!user) return 'Hãy đăng nhập tài khoản quản trị trước khi xóa.';
    if (!canEditFamily(role)) {
      return 'Tài khoản này không có quyền chỉnh sửa gia phả.';
    }
    if (connection.mode !== 'connected') {
      return connection.message || 'Dữ liệu đang tải. Vui lòng thử lại sau ít phút.';
    }

    try {
      const { db } = getFirebaseServices();
      await deleteFirestoreMember(db, memberId);
      void refreshSharedMembers();
      return null;
    } catch (error) {
      return messageFor(error, 'write');
    }
  }

  async function signIn() {
    if (!isFirebaseConfigured) {
      return 'Firebase chưa được cấu hình trên môi trường này.';
    }
    try {
      await signInWithGoogle();
      return null;
    } catch (error) {
      return messageFor(error);
    }
  }

  async function signInWithPassword(email: string, password: string) {
    if (!isFirebaseConfigured) {
      return 'Firebase chưa được cấu hình trên môi trường này.';
    }
    try {
      await signInWithFirebasePassword(email.trim(), password);
      return null;
    } catch (error) {
      return messageFor(error);
    }
  }

  async function requestReset(email: string) {
    if (!isFirebaseConfigured) {
      return 'Firebase chưa được cấu hình trên môi trường này.';
    }
    try {
      await requestPasswordReset(email.trim());
      return null;
    } catch (error) {
      return messageFor(error);
    }
  }

  async function changePassword(currentPassword: string, nextPassword: string) {
    if (!isFirebaseConfigured) {
      return 'Firebase chưa được cấu hình trên môi trường này.';
    }
    try {
      await changeFirebasePassword(currentPassword, nextPassword);
      return null;
    } catch (error) {
      return messageFor(error);
    }
  }

  async function signOut() {
    if (!isFirebaseConfigured) return;
    await signOutFromFirebase();
  }

  return (
    <FamilyContext.Provider
      value={{
        members,
        connection,
        save,
        remove,
        reset: () => setMembers(seedMembers),
        signIn,
        signInWithPassword,
        requestPasswordReset: requestReset,
        changePassword,
        signOut,
      }}
    >
      {children}
    </FamilyContext.Provider>
  );
}

export const useFamily = () => useContext(FamilyContext);
