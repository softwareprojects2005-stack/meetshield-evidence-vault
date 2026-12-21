export function parseNullSeparatedNames(output: string | Buffer | null | undefined): string[];
export function normalizeChangedPath(value: string): string;
export function mergeChangedPaths(...groups: Array<string[] | undefined>): string[];
export function isGeneratedChangedFile(file: string): boolean;
export function isLintableChangedFile(file: string): boolean;
export function isPrettierChangedFile(file: string): boolean;
