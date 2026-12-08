interface TideLogoProps {
  size?: number
  className?: string
}

// Same wave as scripts/render-icons.py: breaks to the left, swell to the right.
const WAVE =
  'M9.5 19.5C6.2 19.6 4.6 16.2 7.2 13.4C9.8 10.6 14.6 10.3 17.6 13C20.6 15.7 22.6 18.6 27 18.6C31 18.6 33 16.8 36.5 16.8C40 16.8 41.6 18.2 44 18'

export function TideLogo({ size = 28, className }: TideLogoProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true" className={className}>
      <rect x="1" y="1" width="38" height="38" rx="10" fill="hsl(var(--primary))" />
      <g
        fill="none"
        stroke="hsl(var(--primary-foreground))"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d={WAVE} transform="translate(3.45 5.25) scale(0.67)" />
        <path d={WAVE} transform="translate(3.45 14.25) scale(0.67)" opacity="0.55" />
      </g>
    </svg>
  )
}
