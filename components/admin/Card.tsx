import Link from '@/components/admin/AdminLink'

interface CardProps {
  href?: string
  /** Apply the hover-lift treatment even when the card itself isn't a link (e.g. a card containing its own button/link). */
  hover?: boolean
  className?: string
  children: React.ReactNode
}

export default function Card({ href, hover, className = '', children }: CardProps) {
  const classes = `rounded-2xl border border-adm-line/80 bg-adm-surface shadow-sm ${
    href || hover
      ? 'transition-[box-shadow,border-color,background-color] duration-150 hover:border-adm-line-strong hover:shadow-md active:bg-adm-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-adm-accent'
      : ''
  } ${className}`

  if (href) {
    return (
      <Link href={href} className={classes}>
        {children}
      </Link>
    )
  }
  return <div className={classes}>{children}</div>
}

/** Placeholder cards while a list loads. */
export function CardSkeletons({ count = 3, className = 'h-32' }: { count?: number; className?: string }) {
  return (
    <>
      {Array.from({ length: count }, (_, i) => (
        <div
          key={i}
          aria-hidden="true"
          className={`rounded-2xl border border-adm-line/80 bg-adm-surface p-6 shadow-sm ${className}`}
        >
          <div className="h-4 w-2/3 rounded-md bg-adm-raised motion-safe:animate-pulse" />
          <div className="mt-3 h-3 w-1/3 rounded-md bg-adm-raised motion-safe:animate-pulse" />
        </div>
      ))}
    </>
  )
}
