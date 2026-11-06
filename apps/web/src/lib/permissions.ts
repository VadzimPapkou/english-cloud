/** Known permission keys. Add new ones here + in `scripts/sql` catalog. */
export const Permission = {
  AdminAccess: "admin.access",
  WordsSeed: "words.seed",
} as const;

export type PermissionKey = (typeof Permission)[keyof typeof Permission];

export function isPermissionKey(value: string): value is PermissionKey {
  return (Object.values(Permission) as string[]).includes(value);
}
