import { resolveAvatarBg } from '@/utils/format'
import { useEffect, useState } from 'react'
import { X, ShieldCheck, User, Store, LogIn, UserPlus, Sparkles, KeyRound } from 'lucide-react'
import type { UserRole } from '@/types/auction'
import { useSessionStore } from '@/stores/useSessionStore'
import { useAuctionStore } from '@/stores/useAuctionStore'

type ModeTab = 'quick' | 'login' | 'register'

export function AuthModal() {
  const {
    authModalOpen,
    authModalHint,
    authModalPreferRole,
    demoAccounts,
    currentUser,
    closeAuthModal,
    quickLogin,
    loginWithPassword,
    registerAccount,
  } = useSessionStore()
  const showToast = useAuctionStore((s) => s.showToast)

  const hasQuickAccounts = demoAccounts.length > 0
  const [tab, setTab] = useState<ModeTab>(demoAccounts.length > 0 ? 'quick' : 'register')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [role, setRole] = useState<UserRole>('BUYER')

  useEffect(() => {
    if (authModalOpen) {
      setError(null)
      setBusyId(null)
      if (!hasQuickAccounts && tab === 'quick') {
        setTab('register')
      }
      if (authModalPreferRole) {
        setRole(authModalPreferRole)
      }
    }
  }, [authModalOpen, authModalPreferRole, hasQuickAccounts, tab])

  if (!authModalOpen) return null

  const merchants = demoAccounts.filter((a) => a.role === 'MERCHANT')
  const buyers = demoAccounts.filter((a) => a.role === 'BUYER')

  const handleQuick = async (userId: string) => {
    setError(null)
    setBusyId(userId)
    try {
      const u = await quickLogin(userId)
      showToast('success', `已登录：${u.name}（${u.role === 'MERCHANT' ? '商家中控' : '买家'}）`)
    } catch (err) {
      setError(err instanceof Error ? err.message : '登录失败')
    } finally {
      setBusyId(null)
    }
  }

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setBusyId('form')
    try {
      const u = await loginWithPassword(username, password)
      showToast('success', `欢迎回来，${u.name}`)
      setUsername('')
      setPassword('')
    } catch (err) {
      setError(err instanceof Error ? err.message : '用户名或密码错误')
    } finally {
      setBusyId(null)
    }
  }

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setBusyId('form')
    try {
      const u = await registerAccount({ username, password, name, role })
      showToast('success', `注册成功并已登录：${u.name}`)
      setUsername('')
      setPassword('')
      setName('')
    } catch (err) {
      setError(err instanceof Error ? err.message : '注册失败，请检查用户名与密码格式')
    } finally {
      setBusyId(null)
    }
  }

  const renderGroup = (title: string, badge: string, list: typeof demoAccounts, highlight: boolean) => (
    <div className={`rounded-xl border p-3 ${highlight ? 'border-blue-300 bg-blue-50/50' : 'border-slate-200 bg-slate-50/60'}`}>
      <div className="mb-2 flex items-center justify-between">
        <span className="text-xs font-bold text-slate-800">{title}</span>
        <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-medium text-slate-500 border border-slate-200">
          {badge}
        </span>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {list.map((acc) => {
          const isCurrent = currentUser?.id === acc.id
          return (
            <button
              key={acc.id}
              type="button"
              disabled={busyId !== null}
              onClick={() => void handleQuick(acc.id)}
              className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition-all disabled:opacity-50 ${
                isCurrent
                  ? 'border-[#1664FF] bg-blue-50/80 ring-2 ring-blue-100'
                  : 'border-slate-200 bg-white hover:border-slate-400 hover:shadow-sm'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <span
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br ${resolveAvatarBg(acc.avatarBg)} text-xs font-bold text-white`}
                >
                  {acc.avatarText}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-xs font-bold text-slate-900">{acc.name}</span>
                  <span className="block text-[10px] text-slate-500">@{acc.username}</span>
                </span>
              </span>
              <span className="shrink-0 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[10px] font-semibold bg-slate-100 text-slate-600">
                {busyId === acc.id ? '登录中...' : isCurrent ? '当前' : '登录'}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 p-0 sm:p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg overflow-hidden rounded-t-2xl sm:rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[#1664FF]" />
              <h2 className="text-base font-bold text-slate-900">登录 ByteBid</h2>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              登录后即可参与直播间实时出价、查看中拍订单，或切换商家账号管理开拍。
            </p>
          </div>
          <button
            type="button"
            onClick={closeAuthModal}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Context Hint */}
        {authModalHint && (
          <div className="mx-5 mt-4 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-800">
            <Sparkles className="h-4 w-4 shrink-0 text-amber-500" />
            <span>{authModalHint}</span>
          </div>
        )}

        {/* Mode Tabs */}
        <div className={`mx-5 mt-4 grid ${hasQuickAccounts ? 'grid-cols-3' : 'grid-cols-2'} rounded-xl bg-slate-100 p-1 text-xs font-semibold`}>
          {(
            (hasQuickAccounts
              ? [
                  { key: 'quick', label: '快捷登录', icon: Sparkles },
                  { key: 'login', label: '账密登录', icon: LogIn },
                  { key: 'register', label: '注册新账号', icon: UserPlus },
                ]
              : [
                  { key: 'login', label: '账密登录', icon: LogIn },
                  { key: 'register', label: '注册新账号', icon: UserPlus },
                ]) as readonly { key: ModeTab; label: string; icon: typeof Sparkles }[]
          ).map((item) => {
            const Icon = item.icon
            const active = tab === item.key
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  setTab(item.key)
                  setError(null)
                }}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-2 transition-all ${
                  active ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </button>
            )
          })}
        </div>

        {/* Body */}
        <div className="max-h-[65vh] overflow-y-auto p-5 space-y-3">
          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-medium text-rose-700">
              {error}
            </div>
          )}

          {tab === 'quick' && (
            <div className="space-y-3">
              {authModalPreferRole === 'MERCHANT' ? (
                <>
                  {renderGroup('商家 / 主播账号', '商家端', merchants, true)}
                  {renderGroup('买家账号', '买家端', buyers, false)}
                </>
              ) : (
                <>
                  {renderGroup('买家账号', '买家端', buyers, true)}
                  {renderGroup('商家 / 主播账号', '商家端', merchants, false)}
                </>
              )}
              <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                <KeyRound className="h-3.5 w-3.5 shrink-0" />
                <span>也可切换至「账密登录」使用用户名与密码登录（初始密码 123456）。</span>
              </div>
            </div>
          )}

          {tab === 'login' && (
            <form onSubmit={(e) => void handleLogin(e)} className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">用户名</label>
                <input
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                  placeholder="请输入用户名（如 lin / anchor）"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-[#1664FF] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">密码</label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  placeholder="请输入登录密码"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-[#1664FF] focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={busyId !== null}
                className="w-full rounded-xl bg-[#1664FF] py-2.5 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {busyId ? '登录中...' : '立即登录'}
              </button>
            </form>
          )}

          {tab === 'register' && (
            <form onSubmit={(e) => void handleRegister(e)} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">用户名</label>
                  <input
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    required
                    minLength={3}
                    maxLength={32}
                    placeholder="字母/数字/下划线"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-[#1664FF] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">展示昵称</label>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                    maxLength={16}
                    placeholder="直播间显示名称"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-[#1664FF] focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">密码（至少 4 位）</label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  minLength={4}
                  placeholder="请输入至少 4 位登录密码"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-[#1664FF] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">选择身份</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setRole('BUYER')}
                    className={`flex items-center justify-center gap-1.5 rounded-xl border py-2 text-xs font-semibold ${
                      role === 'BUYER'
                        ? 'border-[#FE2C55] bg-rose-50 text-[#FE2C55]'
                        : 'border-slate-200 text-slate-600'
                    }`}
                  >
                    <User className="h-3.5 w-3.5" />
                    买家（参与抢拍）
                  </button>
                  <button
                    type="button"
                    onClick={() => setRole('MERCHANT')}
                    className={`flex items-center justify-center gap-1.5 rounded-xl border py-2 text-xs font-semibold ${
                      role === 'MERCHANT'
                        ? 'border-[#1664FF] bg-blue-50 text-[#1664FF]'
                        : 'border-slate-200 text-slate-600'
                    }`}
                  >
                    <Store className="h-3.5 w-3.5" />
                    商家中控（管理开拍）
                  </button>
                </div>
              </div>
              <button
                type="submit"
                disabled={busyId !== null}
                className="w-full rounded-xl bg-gradient-to-r from-[#FE2C55] to-orange-500 py-2.5 text-sm font-bold text-white hover:brightness-105 disabled:opacity-50"
              >
                {busyId ? '注册中...' : '注册并立即登录'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  )
}
