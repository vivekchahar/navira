import { useId } from 'react'

const currencyFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
})

const buttonVariants = new Set(['primary', 'secondary', 'text'])
const skeletonVariants = new Set(['text', 'title', 'image'])

function requireVariant(variants, variant, componentName) {
  if (!variants.has(variant)) {
    throw new RangeError(`Unsupported ${componentName} variant: ${variant}`)
  }
}

export function Button({ variant = 'primary', className = '', children, type = 'button', ...props }) {
  requireVariant(buttonVariants, variant, 'Button')
  return (
    <button className={`ui-button ui-button--${variant} ${className}`.trim()} type={type} {...props}>
      {children}
    </button>
  )
}

export function Card({ as: Element = 'div', className = '', children, ...props }) {
  return <Element className={`ui-card ${className}`.trim()} {...props}>{children}</Element>
}

export function Chip({ selected = false, className = '', children, ...props }) {
  return (
    <button
      className={`ui-chip${selected ? ' ui-chip--selected' : ''} ${className}`.trim()}
      type="button"
      aria-pressed={selected}
      {...props}
    >
      {children}
    </button>
  )
}

export function Skeleton({ variant = 'text', className = '', ...props }) {
  requireVariant(skeletonVariants, variant, 'Skeleton')
  return (
    <span
      className={`ui-skeleton ui-skeleton--${variant} ${className}`.trim()}
      aria-hidden="true"
      {...props}
    />
  )
}

export function EmptyState({ icon, title, description, action, className = '', ...props }) {
  const titleId = useId()
  return (
    <section className={`ui-empty-state ${className}`.trim()} aria-labelledby={titleId} {...props}>
      {icon && <span className="ui-empty-state__icon" aria-hidden="true">{icon}</span>}
      <h2 className="ui-empty-state__title" id={titleId}>{title}</h2>
      {description && <p className="ui-empty-state__description">{description}</p>}
      {action}
    </section>
  )
}

export function PriceText({ amount, unit, className = '', ...props }) {
  const numericAmount = typeof amount === 'number'
    ? amount
    : typeof amount === 'string' && amount.trim() !== ''
      ? Number(amount)
      : Number.NaN

  if (!Number.isFinite(numericAmount)) {
    throw new TypeError('PriceText amount must be a finite number.')
  }

  return (
    <span className={`ui-price ${className}`.trim()} {...props}>
      {currencyFormatter.format(numericAmount)}
      {unit && <span> / {unit}</span>}
    </span>
  )
}
