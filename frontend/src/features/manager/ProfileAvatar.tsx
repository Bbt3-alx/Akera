import { useLayoutEffect, useRef } from 'react'
import { paintProfileImage } from './profileImage'

export default function ProfileAvatar({ avatar, initials }: { avatar?: string; initials: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    if (canvas.current && avatar) canvas.current.hidden = !paintProfileImage(canvas.current, avatar)
  }, [avatar])
  return (
    <span className="akm-portrait" aria-hidden>
      {initials}
      {avatar && <canvas width={48} height={48} ref={canvas} />}
    </span>
  )
}
