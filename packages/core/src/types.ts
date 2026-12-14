export type DataType = 'email' | 'phone' | 'sin' | 'postal' | 'name';

/** A fake personal value planted in a flow, as the user types it. */
export type Canary = { type: DataType; value: string };

/** A string to search for: one rendering of one form of a canary. */
export type Needle = { canaryType: DataType; form: string; text: string };
