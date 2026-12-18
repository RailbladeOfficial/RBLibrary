// Types for vite/docs.mjs. See that file for what each one does.
import type { Plugin } from "vite";

export const DEFAULT_DOC_FILES: string[];
export function docContentType(file: string): string;
export function docFileFor(url: string, root: string, files?: string[]): string | null;
export function listDocFiles(root: string, files?: string[]): { fileName: string; file: string }[];
export function rblibraryDocs(options?: { root?: string; files?: string[] }): Plugin;
