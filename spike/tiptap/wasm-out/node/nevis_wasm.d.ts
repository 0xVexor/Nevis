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
