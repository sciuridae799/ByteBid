import { useState } from 'react'
import { X } from 'lucide-react'
import type { CreateProductInput, ProductVisual } from '@/types/auction'

interface ProductFormModalProps {
  open: boolean
  onClose: () => void
  onSubmit: (input: CreateProductInput) => Promise<void>
}

const MOTIFS: { value: ProductVisual['motif']; label: string }[] = [
  { value: 'jade', label: '翡翠珠宝（翠绿）' },
  { value: 'wood', label: '文玩木作（琥珀）' },
  { value: 'tea', label: '非遗茶器（靛蓝）' },
  { value: 'scroll', label: '书画艺术（水墨）' },
  { value: 'liquor', label: '陈年名酒（朱红）' },
  { value: 'watch', label: '奢品腕表（深蓝）' },
]

export function ProductFormModal({ open, onClose, onSubmit }: ProductFormModalProps) {
  const [title, setTitle] = useState('')
  const [subtitle, setSubtitle] = useState('')
  const [category, setCategory] = useState('珠宝文玩')
  const [origin, setOrigin] = useState('')
  const [spec, setSpec] = useState('')
  const [motif, setMotif] = useState<ProductVisual['motif']>('jade')
  const [submitting, setSubmitting] = useState(false)

  if (!open) return null

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!title.trim()) return
    setSubmitting(true)
    try {
      await onSubmit({
        title,
        subtitle,
        category,
        origin,
        spec,
        motif,
        serviceTags: ['默认包邮', '一物一拍', '晚发即赔'],
      })
      setTitle('')
      setSubtitle('')
      setOrigin('')
      setSpec('')
      onClose()
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[2px]">
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl animate-slide-up"
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <h3 className="text-sm font-bold text-slate-900">发布竞拍商品</h3>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-600">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3.5 p-5 text-xs">
          <div>
            <label className="mb-1 block font-semibold text-slate-700">商品标题 *</label>
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例如：和田玉籽料独籽观音挂件"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-slate-900 focus:border-[#1664FF] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block font-semibold text-slate-700">卖点副标题</label>
            <input
              value={subtitle}
              onChange={(e) => setSubtitle(e.target.value)}
              placeholder="例如：油润细腻 · 附权威鉴定证书 · 顺丰保价"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-slate-900 focus:border-[#1664FF] focus:outline-none"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-semibold text-slate-700">商品类目</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-800 focus:border-[#1664FF] focus:outline-none"
              >
                <option>珠宝文玩</option>
                <option>木作收藏</option>
                <option>茶器非遗</option>
                <option>书画艺术</option>
                <option>陈年名酒</option>
                <option>精选潮玩</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-700">视觉风格</label>
              <select
                value={motif}
                onChange={(e) => setMotif(e.target.value as ProductVisual['motif'])}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-800 focus:border-[#1664FF] focus:outline-none"
              >
                {MOTIFS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-semibold text-slate-700">发货地 / 溯源</label>
              <input
                value={origin}
                onChange={(e) => setOrigin(e.target.value)}
                placeholder="例如：新疆和田直发"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-slate-900 focus:border-[#1664FF] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-700">核心规格</label>
              <input
                value={spec}
                onChange={(e) => setSpec(e.target.value)}
                placeholder="例如：重 18.6g"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-slate-900 focus:border-[#1664FF] focus:outline-none"
              />
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 bg-white px-4 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={submitting || !title.trim()}
            className="rounded-lg bg-[#1664FF] px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {submitting ? '创建中...' : '确认发布并加入预展'}
          </button>
        </div>
      </form>
    </div>
  )
}
