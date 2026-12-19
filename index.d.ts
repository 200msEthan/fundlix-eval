export * from './core.js';
export function scoreFundlix(casesFile: string, manifestFile: string, v2CasesFile?: string,
  selectionFile?: string): Promise<{ resultJson: string; provenanceJson: string; markdown: string }>;
