import type { ImgHTMLAttributes } from 'react'

interface LogoProps extends Omit<ImgHTMLAttributes<HTMLImageElement>, 'width' | 'height'> {
  size?: number
}

export function Logo({ size = 32, className, alt = 'Atlas', ...props }: LogoProps) {
  return (
    <img
      src="/atlas-logo.png"
      width={size}
      height={size}
      alt={alt}
      draggable={false}
      className={className}
      {...props}
    />
  )
}
