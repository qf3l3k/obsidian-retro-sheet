import { RetroSheetDocument } from "./model";

type EvalResult =
	| { kind: "ok"; value: string | number }
	| { kind: "err"; code: "ERR" | "CYCLE" };

export function getDisplayValue(doc: RetroSheetDocument, address: string): string {
	const result = evaluateCell(doc, address, new Set<string>());
	if (result.kind === "err") {
		return `#${result.code}`;
	}
	return String(result.value);
}

function evaluateCell(doc: RetroSheetDocument, address: string, visited: Set<string>): EvalResult {
	const cell = doc.cells[address];
	if (!cell) {
		return { kind: "ok", value: "" };
	}

	if (cell.type === "text" || cell.type === "number") {
		return { kind: "ok", value: cell.value };
	}

	if (visited.has(address)) {
		return { kind: "err", code: "CYCLE" };
	}

	visited.add(address);
	const result = evaluateFormula(String(cell.value), doc, visited);
	visited.delete(address);
	return result;
}

function evaluateFormula(formulaRaw: string, doc: RetroSheetDocument, visited: Set<string>): EvalResult {
	if (!formulaRaw.startsWith("=")) {
		return { kind: "err", code: "ERR" };
	}

	const expr = formulaRaw.slice(1).trim();
	if (!expr.length) {
		return { kind: "err", code: "ERR" };
	}

	const plusMatch = expr.match(/^(.+)\+(.+)$/);
	if (plusMatch) {
		const leftToken = plusMatch[1];
		const rightToken = plusMatch[2];
		if (!leftToken || !rightToken) {
			return { kind: "err", code: "ERR" };
		}
		const left = evaluateOperand(leftToken.trim(), doc, visited);
		if (left.kind === "err") {
			return left;
		}
		const right = evaluateOperand(rightToken.trim(), doc, visited);
		if (right.kind === "err") {
			return right;
		}
		if (typeof left.value !== "number" || typeof right.value !== "number") {
			return { kind: "err", code: "ERR" };
		}
		return { kind: "ok", value: left.value + right.value };
	}

	if (isCellRef(expr)) {
		return evaluateCell(doc, expr, visited);
	}

	if (isNumberLiteral(expr)) {
		return { kind: "ok", value: Number(expr) };
	}

	return { kind: "err", code: "ERR" };
}

function evaluateOperand(token: string, doc: RetroSheetDocument, visited: Set<string>): EvalResult {
	if (isCellRef(token)) {
		return evaluateCell(doc, token, visited);
	}
	if (isNumberLiteral(token)) {
		return { kind: "ok", value: Number(token) };
	}
	return { kind: "err", code: "ERR" };
}

function isNumberLiteral(value: string): boolean {
	return /^-?\d+(\.\d+)?$/.test(value);
}

function isCellRef(value: string): boolean {
	return /^[A-Z]+[1-9]\d*$/.test(value);
}
