export function formatRole(value: string) {
  return (
    {
      manager: 'Gestionnaire',
      employee: 'Employé',
      partner: 'Partenaire',
    }[value] ?? value
  )
}
