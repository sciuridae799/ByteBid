import { useEffect, useState } from 'react'
import type { Product } from '@/types/auction'

interface ProductArtworkProps {
  product: Product
  size?: 'xs' | 'sm' | 'md' | 'phone' | 'stage'
  showAuctionTag?: boolean
  className?: string
}

const MOTIF_IMAGE_MAP: Partial<Record<Product['visual']['motif'], string>> = {
  jade: '/products/jade.jpg',
  wood: '/products/wood.jpg',
  tea: '/products/tea.jpg',
  scroll: '/products/scroll.jpg',
  liquor: '/products/liquor.jpg',
}

function FallbackGlyph({ accent, className }: { accent: string; className: string }) {
  return (
    <svg viewBox="0 0 120 120" className={className} fill="none">
      <circle cx="60" cy="60" r="34" fill="#0f172a" stroke={accent} strokeWidth="2.5" />
      <circle cx="60" cy="60" r="16" stroke={accent} strokeOpacity="0.45" strokeWidth="2" />
    </svg>
  )
}

export function ProductArtwork({
  product,
  size = 'md',
  showAuctionTag = false,
  className = '',
}: ProductArtworkProps) {
  const { visual } = product
  const imgSrc = product.imageUrl || MOTIF_IMAGE_MAP[visual.motif]
  const [imgFailed, setImgFailed] = useState(false)
  useEffect(() => {
    setImgFailed(false)
  }, [imgSrc])
  const hasPhoto = Boolean(imgSrc && !imgFailed)

  if (size === 'stage') {
    return (
      <div
        className={`overflow-hidden bg-gradient-to-br ${visual.gradient} flex items-center justify-center ${className || "relative"}`}
      >
        {/* Full-bleed blurred photo ambient backdrop */}
        {hasPhoto && (
          <img
            src={imgSrc}
            alt=""
            aria-hidden="true"
            onError={() => setImgFailed(true)}
            className="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover opacity-35 blur-3xl saturate-125"
          />
        )}
        <div
          className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 h-96 w-96 rounded-full blur-3xl opacity-25"
          style={{ background: visual.accent }}
        />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/35 via-black/15 to-black/75" />

        {/* Centered Gallery Showcase (safe zone well above bottom HUD) */}
        <div className="relative z-10 flex flex-col items-center text-center px-4 sm:px-6 pt-24 sm:pt-20 lg:pt-16 pb-10 sm:pb-44 lg:pb-48">
          <div className="group relative mb-3.5 sm:mb-5">
            <div
              className="pointer-events-none absolute -inset-3 rounded-[28px] blur-2xl opacity-35 transition-opacity group-hover:opacity-50"
              style={{ background: visual.accent }}
            />
            <div className="relative h-44 w-44 sm:h-60 sm:w-60 lg:h-72 lg:w-72 overflow-hidden rounded-[24px] bg-black/40 shadow-2xl ring-1 ring-white/20">
              {hasPhoto ? (
                <img
                  src={imgSrc}
                  alt={product.title}
                  onError={() => setImgFailed(true)}
                  className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-105"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center">
                  <FallbackGlyph accent={visual.accent} className="h-36 w-36" />
                </div>
              )}
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/35 via-transparent to-white/10" />
            </div>
          </div>

          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-black/45 px-3 py-1 text-xs font-medium text-white/95 backdrop-blur-md">
            <span className="h-1.5 w-1.5 rounded-full" style={{ background: visual.accent }} />
            {visual.badge} · {visual.origin}
          </span>

          <h2 className="mt-2.5 sm:mt-3 max-w-xl text-base sm:text-2xl font-bold line-clamp-1 sm:line-clamp-2 tracking-tight text-white drop-shadow-md">
            {product.title}
          </h2>
          <p className="mt-1 max-w-lg text-[11px] sm:text-sm text-white/80 line-clamp-1">
            {product.subtitle} · {visual.spec}
          </p>
        </div>
      </div>
    )
  }

  if (size === 'phone') {
    return (
      <div
        className={`relative overflow-hidden bg-gradient-to-br ${visual.gradient} flex flex-col items-center ${className}`}
      >
        {hasPhoto && (
          <img
            src={imgSrc}
            alt=""
            aria-hidden="true"
            onError={() => setImgFailed(true)}
            className="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover opacity-35 blur-2xl"
          />
        )}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/45 via-black/15 to-black/80" />

        {/* Upper-middle safe zone: never collides with bottom danmaku or ExplainCard */}
        <div className="relative z-10 flex flex-col items-center text-center px-4 pt-14">
          <div className="h-32 w-32 overflow-hidden rounded-2xl shadow-xl ring-1 ring-white/20 bg-black/40">
            {hasPhoto ? (
              <img
                src={imgSrc}
                alt={product.title}
                onError={() => setImgFailed(true)}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center">
                <FallbackGlyph accent={visual.accent} className="h-20 w-20" />
              </div>
            )}
          </div>
          <div className="mt-2.5 line-clamp-1 text-xs font-semibold text-white drop-shadow">
            {product.title}
          </div>
          <div className="mt-0.5 text-[10px] text-white/70 truncate max-w-[210px]">
            {visual.origin} · {visual.spec}
          </div>
        </div>
      </div>
    )
  }

  const sizeMap = {
    xs: 'h-11 w-11 rounded-lg',
    sm: 'h-14 w-14 rounded-xl',
    md: 'h-20 w-20 rounded-xl',
  }

  return (
    <div
      className={`relative shrink-0 overflow-hidden bg-gradient-to-br ${visual.gradient} ring-1 ring-black/5 ${sizeMap[size]} ${className}`}
    >
      {hasPhoto ? (
        <img
          src={imgSrc}
          alt={product.title}
          onError={() => setImgFailed(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center">
          <FallbackGlyph accent={visual.accent} className="h-3/4 w-3/4" />
        </div>
      )}
      {showAuctionTag && (
        <span className="absolute left-0 top-0 rounded-br-md bg-gradient-to-r from-amber-400 to-yellow-300 px-1.5 py-0.5 text-[9px] font-bold leading-none text-zinc-950 shadow-sm">
          竞拍
        </span>
      )}
    </div>
  )
}
