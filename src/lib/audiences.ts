/** Built-in message audiences that update themselves (used by Communications). */
export const BUILT_IN_AUDIENCES = { care_leaders: 'All care leaders', staff: 'All staff and pastors' } as const
export type BuiltInAudience = keyof typeof BUILT_IN_AUDIENCES
