import { useCallback, useRef, useState } from 'react'

export const batch = 15

export function useFinder() {
  const input = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [current, setCurrent] = useState(0)
  const [limit, setLimit] = useState(batch)
  const reset = useCallback(() => {
    setCurrent(0)
    setLimit(batch)
  }, [])
  return { input, query, setQuery, current, setCurrent, limit, setLimit, reset }
}
