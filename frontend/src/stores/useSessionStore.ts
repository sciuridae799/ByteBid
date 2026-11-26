import { create } from 'zustand'
import type { AuthUser, UserRole } from '@/types/auction'
import { AUTH_STORAGE_KEY, authApi } from '@/api/client'

interface StoredSession {
  token: string
  user: AuthUser
}

function readStoredSession(): StoredSession | null {
  try {
    const raw = sessionStorage.getItem(AUTH_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as StoredSession
    if (!parsed?.token || !parsed?.user?.id) return null
    return parsed
  } catch {
    return null
  }
}

function persistSession(session: StoredSession | null) {
  try {
    if (!session) {
      sessionStorage.removeItem(AUTH_STORAGE_KEY)
    } else {
      sessionStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(session))
    }
  } catch {
    // ignore storage errors
  }
}

const initial = readStoredSession()

interface SessionState {
  token: string | null
  currentUser: AuthUser | null
  currentUserId: string
  demoAccounts: AuthUser[]
  sessionReady: boolean
  authModalOpen: boolean
  authModalHint: string | null
  authModalPreferRole: UserRole | null
  followedStreamer: boolean

  initSession: () => Promise<void>
  openAuthModal: (opts?: { hint?: string; preferRole?: UserRole }) => void
  closeAuthModal: () => void
  loginWithPassword: (username: string, password: string) => Promise<AuthUser>
  registerAccount: (input: {
    username: string
    password: string
    name: string
    role?: UserRole
  }) => Promise<AuthUser>
  quickLogin: (userId: string) => Promise<AuthUser>
  logout: () => void
  toggleFollow: () => void
}

export const useSessionStore = create<SessionState>((set) => ({
  token: initial?.token ?? null,
  currentUser: initial?.user ?? null,
  currentUserId: initial?.user?.id ?? '',
  demoAccounts: [],
  sessionReady: false,
  authModalOpen: false,
  authModalHint: null,
  authModalPreferRole: null,
  followedStreamer: false,

  initSession: async () => {
    try {
      const accounts = await authApi.listDemoAccounts()
      set({ demoAccounts: accounts })
    } catch {
      // keep empty if offline
    }

    const stored = readStoredSession()
    if (stored) {
      try {
        const me = await authApi.getMe()
        persistSession({ token: stored.token, user: me })
        set({ token: stored.token, currentUser: me, currentUserId: me.id, sessionReady: true })
        return
      } catch {
        persistSession(null)
        set({ token: null, currentUser: null, currentUserId: '', sessionReady: true })
        return
      }
    }
    set({ sessionReady: true })
  },

  openAuthModal: (opts) =>
    set({
      authModalOpen: true,
      authModalHint: opts?.hint ?? null,
      authModalPreferRole: opts?.preferRole ?? null,
    }),

  closeAuthModal: () =>
    set({ authModalOpen: false, authModalHint: null, authModalPreferRole: null }),

  loginWithPassword: async (username, password) => {
    const res = await authApi.login(username, password)
    persistSession({ token: res.token, user: res.user })
    set({
      token: res.token,
      currentUser: res.user,
      currentUserId: res.user.id,
      authModalOpen: false,
      authModalHint: null,
      authModalPreferRole: null,
    })
    return res.user
  },

  registerAccount: async (input) => {
    const res = await authApi.register(input)
    persistSession({ token: res.token, user: res.user })
    set({
      token: res.token,
      currentUser: res.user,
      currentUserId: res.user.id,
      authModalOpen: false,
      authModalHint: null,
      authModalPreferRole: null,
    })
    return res.user
  },

  quickLogin: async (userId) => {
    const res = await authApi.quickLogin(userId)
    persistSession({ token: res.token, user: res.user })
    set({
      token: res.token,
      currentUser: res.user,
      currentUserId: res.user.id,
      authModalOpen: false,
      authModalHint: null,
      authModalPreferRole: null,
    })
    return res.user
  },

  logout: () => {
    persistSession(null)
    set({ token: null, currentUser: null, currentUserId: '' })
  },

  toggleFollow: () => set((s) => ({ followedStreamer: !s.followedStreamer })),
}))
