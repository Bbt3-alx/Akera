import { useState } from 'react'

type Props = {
  value: number | string
  onValue: (value: string) => void
  readOnly?: boolean
  name?: string
}

/** Only for whole amounts where an empty entry means zero. */
export function ZeroDefaultAmount({ value, onValue, readOnly, name }: Props) {
  const [draft, setDraft] = useState<'blank' | 'invalid' | null>(null)
  const blank = !readOnly && draft === 'blank' && (value === 0 || value === '0')

  return (
    <input
      name={name}
      type="number"
      inputMode="numeric"
      min={0}
      readOnly={readOnly}
      required={!blank}
      value={blank || draft === 'invalid' ? '' : value}
      onFocus={(e) => {
        // Only change the display. Enter can still submit the existing zero.
        if (!readOnly && e.currentTarget.value === '0') setDraft('blank')
      }}
      onChange={(e) => {
        const input = e.currentTarget
        // Browsers also expose an incomplete number (e.g. "-") as an empty string.
        if (input.validity.badInput) {
          setDraft('invalid')
          return
        }
        setDraft(input.value === '' ? 'blank' : null)
        onValue(input.value || '0')
      }}
      onBlur={(e) => {
        if (!e.currentTarget.validity.badInput) setDraft(null)
      }}
    />
  )
}
