export type RetroCellType = "text" | "number" | "formula";

export interface RetroCell {
	type: RetroCellType;
	value: string | number;
}

export interface RetroSheetMeta {
	created: string;
	updated: string;
}

export interface RetroSheetGrid {
	rows: number;
	cols: number;
	columnWidth: number;
}

export interface RetroSheetDocument {
	version: 1;
	meta: RetroSheetMeta;
	grid: RetroSheetGrid;
	cells: Record<string, RetroCell>;
}

export const MAX_COLS = 26;
export const MIN_ROWS = 1;
export const MIN_COLS = 1;
export const MIN_COLUMN_WIDTH = 48;
export const MAX_COLUMN_WIDTH = 240;
export const DEFAULT_COLUMN_WIDTH = 88;

export function clampRows(value: number): number {
	return Math.max(MIN_ROWS, Math.floor(value));
}

export function clampCols(value: number): number {
	return Math.max(MIN_COLS, Math.min(MAX_COLS, Math.floor(value)));
}

export function clampColumnWidth(value: number): number {
	return Math.max(MIN_COLUMN_WIDTH, Math.min(MAX_COLUMN_WIDTH, Math.floor(value)));
}

export function createBlankRetroSheet(rows: number, cols: number, columnWidth = DEFAULT_COLUMN_WIDTH): RetroSheetDocument {
	const now = new Date().toISOString();
	return {
		version: 1,
		meta: {
			created: now,
			updated: now,
		},
		grid: {
			rows: clampRows(rows),
			cols: clampCols(cols),
			columnWidth: clampColumnWidth(columnWidth),
		},
		cells: {},
	};
}

export function parseRetroSheet(raw: string): RetroSheetDocument {
	const parsed = JSON.parse(raw) as Partial<RetroSheetDocument>;
	if (parsed.version !== 1 || !parsed.meta || !parsed.grid || !parsed.cells) {
		throw new Error("Missing required Retro Sheet fields.");
	}

	const created = typeof parsed.meta.created === "string" ? parsed.meta.created : new Date().toISOString();
	const updated = typeof parsed.meta.updated === "string" ? parsed.meta.updated : created;
	const rows = clampRows(Number(parsed.grid.rows));
	const cols = clampCols(Number(parsed.grid.cols));
	const columnWidth = clampColumnWidth(Number(parsed.grid.columnWidth ?? DEFAULT_COLUMN_WIDTH));

	const cells: Record<string, RetroCell> = {};
	for (const [address, value] of Object.entries(parsed.cells)) {
		if (!isValidCellAddress(address)) {
			continue;
		}
		if (
			typeof value === "object" &&
			value !== null &&
			("type" in value) &&
			("value" in value) &&
			((value as RetroCell).type === "text" || (value as RetroCell).type === "number" || (value as RetroCell).type === "formula")
		) {
			const typed = value as RetroCell;
			if (typed.type === "number" && typeof typed.value !== "number") {
				continue;
			}
			if ((typed.type === "text" || typed.type === "formula") && typeof typed.value !== "string") {
				continue;
			}
			cells[address] = typed;
		}
	}

	return {
		version: 1,
		meta: { created, updated },
		grid: { rows, cols, columnWidth },
		cells,
	};
}

export function serializeRetroSheet(doc: RetroSheetDocument): string {
	return JSON.stringify(doc, null, 2);
}

export function getCellAddress(rowIndex: number, colIndex: number): string {
	return `${String.fromCharCode(65 + colIndex)}${rowIndex + 1}`;
}

export function isValidCellAddress(address: string): boolean {
	return /^[A-Z]+[1-9]\d*$/.test(address);
}

export function parseCellAddress(address: string): { rowIndex: number; colIndex: number } | null {
	const match = address.match(/^([A-Z]+)([1-9]\d*)$/);
	if (!match) {
		return null;
	}

	const [, colLabel, rowLabel] = match;
	if (!colLabel || !rowLabel) {
		return null;
	}
	const colIndex = colLabel.charCodeAt(0) - 65;
	const rowIndex = Number(rowLabel) - 1;
	if (colIndex < 0 || colIndex >= MAX_COLS || rowIndex < 0) {
		return null;
	}
	return { rowIndex, colIndex };
}

export function getCellRawValue(doc: RetroSheetDocument, address: string): string {
	const cell = doc.cells[address];
	if (!cell) {
		return "";
	}
	if (cell.type === "formula") {
		return String(cell.value);
	}
	return String(cell.value);
}

export function setCellFromInput(doc: RetroSheetDocument, address: string, input: string): boolean {
	const trimmed = input.trim();
	if (!trimmed.length) {
		if (doc.cells[address]) {
			delete doc.cells[address];
			return true;
		}
		return false;
	}

	let nextCell: RetroCell;
	if (trimmed.startsWith("=")) {
		nextCell = {
			type: "formula",
			value: trimmed,
		};
	} else if (/^-?\d+(\.\d+)?$/.test(trimmed)) {
		nextCell = {
			type: "number",
			value: Number(trimmed),
		};
	} else {
		nextCell = {
			type: "text",
			value: input,
		};
	}

	const current = doc.cells[address];
	if (current && current.type === nextCell.type && current.value === nextCell.value) {
		return false;
	}
	doc.cells[address] = nextCell;
	return true;
}

export function touchUpdatedMeta(doc: RetroSheetDocument): void {
	doc.meta.updated = new Date().toISOString();
}

export function setSheetColumnWidth(doc: RetroSheetDocument, width: number): boolean {
	const nextWidth = clampColumnWidth(width);
	if (doc.grid.columnWidth === nextWidth) {
		return false;
	}
	doc.grid.columnWidth = nextWidth;
	touchUpdatedMeta(doc);
	return true;
}

export function insertRow(doc: RetroSheetDocument, rowIndex: number): boolean {
	if (rowIndex < 0 || rowIndex > doc.grid.rows) {
		return false;
	}

	const nextCells: Record<string, RetroCell> = {};
	for (const [address, cell] of Object.entries(doc.cells)) {
		const parsed = parseCellAddress(address);
		if (!parsed) {
			continue;
		}
		const nextRow = parsed.rowIndex >= rowIndex ? parsed.rowIndex + 1 : parsed.rowIndex;
		nextCells[getCellAddress(nextRow, parsed.colIndex)] = cell;
	}

	doc.grid.rows += 1;
	doc.cells = nextCells;
	touchUpdatedMeta(doc);
	return true;
}

export function deleteRow(doc: RetroSheetDocument, rowIndex: number): boolean {
	if (doc.grid.rows <= MIN_ROWS || rowIndex < 0 || rowIndex >= doc.grid.rows) {
		return false;
	}

	const nextCells: Record<string, RetroCell> = {};
	for (const [address, cell] of Object.entries(doc.cells)) {
		const parsed = parseCellAddress(address);
		if (!parsed) {
			continue;
		}
		if (parsed.rowIndex === rowIndex) {
			continue;
		}
		const nextRow = parsed.rowIndex > rowIndex ? parsed.rowIndex - 1 : parsed.rowIndex;
		nextCells[getCellAddress(nextRow, parsed.colIndex)] = cell;
	}

	doc.grid.rows -= 1;
	doc.cells = nextCells;
	touchUpdatedMeta(doc);
	return true;
}

export function insertColumn(doc: RetroSheetDocument, colIndex: number): boolean {
	if (doc.grid.cols >= MAX_COLS || colIndex < 0 || colIndex > doc.grid.cols) {
		return false;
	}

	const nextCells: Record<string, RetroCell> = {};
	for (const [address, cell] of Object.entries(doc.cells)) {
		const parsed = parseCellAddress(address);
		if (!parsed) {
			continue;
		}
		const nextCol = parsed.colIndex >= colIndex ? parsed.colIndex + 1 : parsed.colIndex;
		nextCells[getCellAddress(parsed.rowIndex, nextCol)] = cell;
	}

	doc.grid.cols += 1;
	doc.cells = nextCells;
	touchUpdatedMeta(doc);
	return true;
}

export function deleteColumn(doc: RetroSheetDocument, colIndex: number): boolean {
	if (doc.grid.cols <= MIN_COLS || colIndex < 0 || colIndex >= doc.grid.cols) {
		return false;
	}

	const nextCells: Record<string, RetroCell> = {};
	for (const [address, cell] of Object.entries(doc.cells)) {
		const parsed = parseCellAddress(address);
		if (!parsed) {
			continue;
		}
		if (parsed.colIndex === colIndex) {
			continue;
		}
		const nextCol = parsed.colIndex > colIndex ? parsed.colIndex - 1 : parsed.colIndex;
		nextCells[getCellAddress(parsed.rowIndex, nextCol)] = cell;
	}

	doc.grid.cols -= 1;
	doc.cells = nextCells;
	touchUpdatedMeta(doc);
	return true;
}
