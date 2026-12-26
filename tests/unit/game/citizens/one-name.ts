/* Citizens, and what the birth record has of them, as they were saved before there were last names. */

export function oneName({ firstName, ...saved }: { firstName: string | null }): Record<string, unknown> {
  return { ...Object.fromEntries(Object.entries(saved).filter(([attribute]) => !['lastName', 'birthLastName'].includes(attribute))), name: firstName };
}
