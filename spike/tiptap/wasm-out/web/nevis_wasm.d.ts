/* tslint:disable */
/* eslint-disable */

/**
 * The bytes the sync stores for a JSON file.
 */
export function canonical_json(text: string): Uint8Array;

/**
 * Lower-case hex MD5 of some bytes.
 */
export function md5_hex(bytes: Uint8Array | number[]): string;

/**
 * `{"merged": page, "losers": [page, ...]}`.
 */
export function merge_db_pages(a: string, b: string): string;

/**
 * `{"merged": record, "losers": [record, ...]}`.
 */
export function merge_db_records(a: string, b: string): string;

/**
 * Block-by-block three-way merge of a page; the result JSON, or `undefined` when the old rule must decide.
 */
export function merge_page_blocks(base: string, local: string, remote: string): string | undefined;

/**
 * Checks that a blob is a well-formed state of `page_id` (errors as `PAGE_STATE:...`).
 */
export function page_state_check(page_id: string, blob: Uint8Array | number[]): void;

/**
 * A new page state (NVPS blob) from a page JSON.
 */
export function page_state_from_page(page_id: string, page: string): Uint8Array;

/**
 * Applies the change `from` -> `to` (page JSON) to a state and returns the new blob.
 */
export function page_state_ingest(blob: Uint8Array | number[], from: string, to: string): Uint8Array;

/**
 * Merges two states of one page; the same result for either order.
 */
export function page_state_merge(local: Uint8Array | number[], remote: Uint8Array | number[]): Uint8Array;

/**
 * The page JSON a state projects to.
 */
export function page_state_project(blob: Uint8Array | number[]): string;

export function page_state_same_genesis(a: Uint8Array | number[], b: Uint8Array | number[]): boolean;

/**
 * `{local, remote, base, unknown, resurrected}` (JSON) -> `[{"action": "upload", "path": "..."}, ...]`.
 */
export function sync_plan(input: string): string;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly canonical_json: (a: number, b: number, c: number) => void;
    readonly md5_hex: (a: number, b: number, c: number) => void;
    readonly merge_db_pages: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly merge_db_records: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly merge_page_blocks: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => void;
    readonly page_state_check: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly page_state_from_page: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly page_state_ingest: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => void;
    readonly page_state_merge: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly page_state_project: (a: number, b: number, c: number) => void;
    readonly page_state_same_genesis: (a: number, b: number, c: number, d: number) => number;
    readonly sync_plan: (a: number, b: number, c: number) => void;
    readonly __wbindgen_export: (a: number) => void;
    readonly __wbindgen_export2: () => number;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_add_to_stack_pointer: (a: number) => number;
    readonly __wbindgen_export3: (a: number, b: number) => number;
    readonly __wbindgen_export4: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_export5: (a: number, b: number, c: number) => void;
    readonly __wbindgen_export6: (a: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
