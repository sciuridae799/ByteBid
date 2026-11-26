import { create } from 'zustand'
import type { DemoUser } from '@/types/auction'
import { INITIAL_DEMO_USERS } from '@/api/mockSeed'
import { makeId } from '@/utils/format'

const AVATAR_GRADIENTS = [
  'from-emerald-500 to-teal-500',
  'from-amber-500 to-orange-500',
  'from-pink-500 to-rose-500',
  'from-indigo-500 to-blue-500',
]

interface SessionState {
  users: DemoUser[]
  currentUserId: string
  followedStreamer: boolean
  getCurrentUser: () => DemoUser
  switchUser: (userId: string) => void
  addDemoUser: (name: string) => DemoUser
  toggleFollow: () => void
}

export const useSessionStore = create<SessionState>((set, get) => ({
  users: INITIAL_DEMO_USERS,
  currentUserId: INITIAL_DEMO_USERS[0].id,
  followedStreamer: false,

  getCurrentUser: () => {
    const { users, currentUserId } = get()
    return users.find((u) => u.id === currentUserId) ?? users[0]
  },

  switchUser: (userId) => set({ currentUserId: userId }),

  addDemoUser: (name) => {
    const clean = name.trim() || `买家${get().users.length + 1}`
    const user: DemoUser = {
      id: makeId('u'),
      name: clean,
      avatarBg: AVATAR_GRADIENTS[get().users.length % AVATAR_GRADIENTS.length],
      avatarText: clean.slice(0, 1),
    }
    set((s) => ({ users: [...s.users, user], currentUserId: user.id }))
    return user
  },

  toggleFollow: () => set((s) => ({ followedStreamer: !s.followedStreamer })),
}))
