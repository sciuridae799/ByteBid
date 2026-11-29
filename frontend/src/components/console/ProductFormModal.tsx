import { useEffect, useRef, useState } from 'react'
import { X, Upload, Image as ImageIcon, Trash2 } from 'lucide-react'
import type { CreateProductInput, Product, ProductVisual } from '@/types/auction'
import { auctionApi } from '@/api/client'

interface ProductFormModalProps {
  open: boolean
  editingProduct?: Product | null
  onClose: () => void
  onSubmit: (input: CreateProductInput, productId?: string) => Promise<void>
}

const CATEGORY_MOTIF_MAP: Record<string, ProductVisual['motif']> = {
  珠宝文玩: 'jade',
  木作收藏: 'wood',
  茶器非遗: 'tea',
  书画艺术: 'scroll',
  陈年名酒: 'liquor',
  精选潮玩: 'watch',
}

const MOTIFS: { value: ProductVisual['motif']; label: string; preview: string }[] = [
  { value: 'jade', label: '翡翠珠宝（翠绿）', preview: '/products/jade.jpg' },
  { value: 'wood', label: '文玩木作（琥珀）', preview: '/products/wood.jpg' },
  { value: 'tea', label: '非遗茶器（靛蓝）', preview: '/products/tea.jpg' },
  { value: 'scroll', label: '书画艺术（水墨）', preview: '/products/scroll.jpg' },
  { value: 'liquor', label: '陈年名酒（朱红）', preview: '/products/liquor.jpg' },
  { value: 'watch', label: '奢品腕表（深蓝）', preview: '' },
]

export function ProductFormModal({
  open,
  editingProduct = null,
  onClose,
  onSubmit,
}: ProductFormModalProps) {
  const [title, setTitle] = useState('')
  const [subtitle, setSubtitle] = useState('')
  const [category, setCategory] = useState('珠宝文玩')
  const [origin, setOrigin] = useState('')
  const [spec, setSpec] = useState('')
  const [motif, setMotif] = useState<ProductVisual['motif']>('jade')
  const [imageUrl, setImageUrl] = useState('')
  const [tagsText, setTagsText] = useState('默认包邮, 一物一拍, 晚发即赔')
  const [uploading, setUploading] = useState(false)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const fileRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (!open) return
    setUploadError(null)
    if (editingProduct) {
      setTitle(editingProduct.title)
      setSubtitle(editingProduct.subtitle)
      setCategory(editingProduct.category)
      setOrigin(editingProduct.visual.origin)
      setSpec(editingProduct.visual.spec)
      setMotif(editingProduct.visual.motif)
      setImageUrl(editingProduct.imageUrl ?? '')
      setTagsText((editingProduct.serviceTags ?? []).join(', '))
    } else {
      setTitle('')
      setSubtitle('')
      setCategory('珠宝文玩')
      setOrigin('')
      setSpec('')
      setMotif('jade')
      setImageUrl('')
      setTagsText('默认包邮, 一物一拍, 晚发即赔')
    }
  }, [open, editingProduct])

  if (!open) return null

  const fallbackImg = MOTIFS.find((m) => m.value === motif)?.preview ?? ''
  const previewSrc = imageUrl || fallbackImg

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setUploadError(null)
    setUploading(true)
    try {
      const url = await auctionApi.uploadProductImage(file)
      setImageUrl(url)
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : '图片上传失败')
    } finally {
      setUploading(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!title.trim() || uploading) return
    setSubmitting(true)
    try {
      const parsedTags = tagsText
        .split(/[,，、]/)
        .map((s) => s.trim())
        .filter(Boolean)
      await onSubmit(
        {
          title: title.trim(),
          subtitle: subtitle.trim(),
          category,
          origin: origin.trim(),
          spec: spec.trim(),
          motif,
          imageUrl: imageUrl.trim(),
          serviceTags: parsedTags.length > 0 ? parsedTags : ['默认包邮', '一物一拍'],
        },
        editingProduct?.id,
      )
      onClose()
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/45 p-0 sm:p-4 backdrop-blur-[2px]">
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="w-full max-w-lg overflow-hidden rounded-t-2xl sm:rounded-2xl bg-white shadow-2xl animate-slide-up"
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <h3 className="text-sm font-bold text-slate-900">
            {editingProduct ? '编辑竞拍商品' : '发布竞拍商品'}
          </h3>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-600">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[72vh] overflow-y-auto space-y-3.5 p-5 text-xs">
          {/* Product Image Upload + Live Preview */}
          <div>
            <label className="mb-1.5 block font-semibold text-slate-700">商品主图</label>
            <div className="flex items-center gap-3.5 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-3">
              <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-900 flex items-center justify-center">
                {previewSrc ? (
                  <img src={previewSrc} alt="预览图" className="h-full w-full object-cover" />
                ) : (
                  <ImageIcon className="h-6 w-6 text-slate-400" />
                )}
                {imageUrl && (
                  <span className="absolute bottom-0 inset-x-0 bg-black/60 py-0.5 text-center text-[9px] font-medium text-white">
                    实拍图
                  </span>
                )}
              </div>

              <div className="flex-1 min-w-0 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    onChange={(e) => void handleFileChange(e)}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={() => fileRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-[#1664FF] hover:bg-blue-100 disabled:opacity-50"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    {uploading ? '上传中...' : imageUrl ? '更换主图' : '上传实拍图片'}
                  </button>
                  {imageUrl && (
                    <button
                      type="button"
                      onClick={() => setImageUrl('')}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-500 hover:text-rose-600"
                    >
                      <Trash2 className="h-3 w-3" />
                      恢复默认图
                    </button>
                  )}
                </div>
                <p className="text-[11px] text-slate-400">
                  支持 JPG / PNG / WebP，单张不超过 5MB；未上传时自动使用下方视觉风格配图。
                </p>
                {uploadError && <p className="text-[11px] font-medium text-rose-600">{uploadError}</p>}
              </div>
            </div>
          </div>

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
                onChange={(e) => {
                  const nextCat = e.target.value
                  setCategory(nextCat)
                  const boundMotif = CATEGORY_MOTIF_MAP[nextCat]
                  if (boundMotif) setMotif(boundMotif)
                }}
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
              <label className="mb-1 block font-semibold text-slate-700">氛围背景风格</label>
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
          <div>
            <label className="mb-1 block font-semibold text-slate-700">服务保障标签（逗号分隔）</label>
            <input
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
              placeholder="默认包邮, 一物一拍, 晚发即赔"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-slate-900 focus:border-[#1664FF] focus:outline-none"
            />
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
            disabled={submitting || uploading || !title.trim()}
            className="rounded-lg bg-[#1664FF] px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {submitting ? '保存中...' : editingProduct ? '保存商品修改' : '确认发布并加入预展'}
          </button>
        </div>
      </form>
    </div>
  )
}
