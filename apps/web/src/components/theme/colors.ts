/**
 * The page background in each theme (the `--background` tokens), for the browser's toolbar color.
 * Lives outside the client component so the root layout's server-side metadata can read the values.
 */
export const THEME_COLORS = { light: '#ffffff', dark: '#0a0b0e' } as const;
