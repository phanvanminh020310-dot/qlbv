/** Stable-enough snapshot for the JSON-compatible values used by shared CRUD forms. */
export function snapshotCrudForm(value: Record<string, unknown>): string {
  return JSON.stringify(value);
}

export function hasUnsavedCrudChanges(value: Record<string, unknown>, initialSnapshot: string): boolean {
  return snapshotCrudForm(value) !== initialSnapshot;
}
