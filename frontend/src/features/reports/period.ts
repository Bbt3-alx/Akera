// Journal days are inclusive UTC calendar dates. An empty pair means all dates.
export type Period = { from: string; to: string }
export const utcToday = () => new Date().toISOString().slice(0, 10)

function iso(year: number, month: number, day: number) {
  const date = new Date(0)
  date.setUTCFullYear(year, month, day)
  return date.toISOString().slice(0, 10)
}

function offset(today: string, days: number) {
  const date = new Date(today + 'T00:00:00Z')
  return iso(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + days)
}

export function daysPeriod(days: number, today = utcToday()): Period {
  return days ? { from: offset(today, 1 - days), to: today } : { from: '', to: '' }
}

export function monthPeriod(year: number, month: number, today: string): Period {
  const last = iso(year, month + 1, 0)
  return { from: iso(year, month, 1), to: last > today ? today : last }
}

export function periodPresets(today: string) {
  const now = new Date(today + 'T00:00:00Z')
  const monday = 1 - (now.getUTCDay() || 7)
  const year = now.getUTCFullYear()
  const month = now.getUTCMonth()
  const quarter = month - (month % 3)
  const yesterday = offset(today, -1)
  const options: [string, Period][] = [
    ['Toute période', daysPeriod(0, today)],
    ['Aujourd’hui', daysPeriod(1, today)],
    ['Hier', { from: yesterday, to: yesterday }],
    ['Cette semaine', { from: offset(today, monday), to: today }],
    ['Semaine dernière', { from: offset(today, monday - 7), to: offset(today, monday - 1) }],
  ]
  for (const days of [7, 14, 30, 90]) {
    options.push([days + ' derniers jours', daysPeriod(days, today)])
  }
  options.push(
    ['Ce mois-ci', monthPeriod(year, month, today)],
    ['Mois dernier', monthPeriod(year, month - 1, today)],
    ['Ce trimestre', { from: iso(year, quarter, 1), to: today }],
    ['Trimestre précédent', { from: iso(year, quarter - 3, 1), to: iso(year, quarter, 0) }],
    ['Cette année', { from: iso(year, 0, 1), to: today }],
    ['Année dernière', { from: iso(year - 1, 0, 1), to: iso(year, 0, 0) }],
  )
  return options
}

const calendar = new Intl.DateTimeFormat('fr-FR', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
})

export function periodLabel({ from, to }: Period) {
  if (!from && !to) return 'Toute période'
  if (!to) return 'Depuis le ' + calendar.format(new Date(from))
  if (!from) return 'Jusqu’au ' + calendar.format(new Date(to))
  return calendar.formatRange(new Date(from), new Date(to))
}
