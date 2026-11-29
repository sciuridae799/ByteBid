export function BrandLogo({ className = 'h-8 w-8' }: { className?: string }) {
  return (
    <span
      className={`relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-[10px] bg-[#11131a] shadow-sm ring-1 ring-black/15 ${className}`}
      aria-hidden="true"
    >
      <svg viewBox="0 0 36 36" className="h-[22px] w-[22px]" fill="none">
        {/* Cyan chromatic offset layer (#25F4EE) */}
        <path
          d="M21.4 6.5c.8 2.8 2.9 4.9 5.7 5.6v3.7c-2.1-.1-4-.8-5.7-1.9v8.4c0 4.3-3.5 7.7-7.8 7.7-4.3 0-7.7-3.4-7.7-7.7 0-4.2 3.4-7.6 7.6-7.7v3.9c-2 .1-3.6 1.7-3.6 3.8 0 2.1 1.7 3.8 3.8 3.8 2.2 0 3.9-1.7 3.9-4.1V6.5h3.8Z"
          fill="#25F4EE"
          transform="translate(-1.3, -1.1)"
        />
        {/* Douyin Rose chromatic offset layer (#FE2C55) */}
        <path
          d="M21.4 6.5c.8 2.8 2.9 4.9 5.7 5.6v3.7c-2.1-.1-4-.8-5.7-1.9v8.4c0 4.3-3.5 7.7-7.8 7.7-4.3 0-7.7-3.4-7.7-7.7 0-4.2 3.4-7.6 7.6-7.7v3.9c-2 .1-3.6 1.7-3.6 3.8 0 2.1 1.7 3.8 3.8 3.8 2.2 0 3.9-1.7 3.9-4.1V6.5h3.8Z"
          fill="#FE2C55"
          transform="translate(1.3, 1.1)"
        />
        {/* Crisp White core note */}
        <path
          d="M21.4 6.5c.8 2.8 2.9 4.9 5.7 5.6v3.7c-2.1-.1-4-.8-5.7-1.9v8.4c0 4.3-3.5 7.7-7.8 7.7-4.3 0-7.7-3.4-7.7-7.7 0-4.2 3.4-7.6 7.6-7.7v3.9c-2 .1-3.6 1.7-3.6 3.8 0 2.1 1.7 3.8 3.8 3.8 2.2 0 3.9-1.7 3.9-4.1V6.5h3.8Z"
          fill="#FFFFFF"
        />
      </svg>
    </span>
  )
}
