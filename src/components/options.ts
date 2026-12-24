/** A budget list for a select. Kept apart from the form fields so pages can use it too. */
export const budgetOptions = (choices: { id: string; name: string }[]): [string, string][] => [["", "No budget"], ...choices.map((c): [string, string] => [c.id, c.name])];
