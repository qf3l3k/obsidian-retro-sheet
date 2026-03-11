import { ItemView, Menu, Notice, TAbstractFile, TFile, ViewStateResult, WorkspaceLeaf } from "obsidian";
import { getDisplayValue } from "./formulas";
import {
	createBlankRetroSheet,
	DEFAULT_COLUMN_WIDTH,
	deleteColumn,
	deleteRow,
	getCellAddress,
	getCellRawValue,
	insertColumn,
	insertRow,
	parseRetroSheet,
	RetroSheetDocument,
	serializeRetroSheet,
	setCellFromInput,
	setSheetColumnWidth,
	touchUpdatedMeta,
} from "./model";
import type RetroSheetPlugin from "./main";
import { RETRO_SHEET_VIEW_TYPE } from "./main";

type ViewMode = "NAV" | "EDIT";

interface RetroSheetViewState extends Record<string, unknown> {
	file?: string;
}

export class RetroSheetView extends ItemView {
	plugin: RetroSheetPlugin;
	file: TFile | null = null;
	doc: RetroSheetDocument | null = null;
	openMenuLabel: string | null = null;
	mode: ViewMode = "NAV";
	activeRow = 0;
	activeCol = 0;
	editBuffer = "";
	parseError: string | null = null;
	dirty = false;
	saveTimer: number | null = null;
	suppressNextModify = false;
	keyboardRoot: HTMLDivElement | null = null;
	editInput: HTMLInputElement | null = null;

	constructor(leaf: WorkspaceLeaf, plugin: RetroSheetPlugin) {
		super(leaf);
		this.plugin = plugin;
	}

	getViewType(): string {
		return RETRO_SHEET_VIEW_TYPE;
	}

	getDisplayText(): string {
		return this.file?.basename ?? "Retro Sheet";
	}

	getIcon(): string {
		return "table";
	}

	async onOpen(): Promise<void> {
		this.plugin.trackView(this);
		this.registerDomEvent(this.contentEl, "keydown", (evt) => this.handleRootKeydown(evt));
		this.registerDomEvent(this.contentEl, "click", () => {
			this.focusKeyboardRoot();
		});
		this.render();
	}

	async onClose(): Promise<void> {
		await this.flushPendingSave();
		this.plugin.untrackView(this);
		this.clearSaveTimer();
	}

	async setState(state: unknown, result: ViewStateResult): Promise<void> {
		await super.setState(state, result);
		const nextState = (state ?? {}) as RetroSheetViewState;
		if (!nextState.file) {
			this.file = null;
			this.doc = null;
			this.parseError = null;
			this.render();
			return;
		}

		const abs = this.app.vault.getAbstractFileByPath(nextState.file);
		if (!(abs instanceof TFile)) {
			this.file = null;
			this.doc = null;
			this.parseError = `File not found: ${nextState.file}`;
			this.render();
			return;
		}

		if (this.file?.path !== abs.path) {
			this.file = abs;
			await this.loadFile();
		} else if (!this.doc && !this.parseError) {
			await this.loadFile();
		}
	}

	getState(): RetroSheetViewState {
		return {
			file: this.file?.path,
		};
	}

	refreshFromSettings(): void {
		this.render();
	}

	async onVaultModify(file: TAbstractFile): Promise<void> {
		if (!(file instanceof TFile) || !this.file || file.path !== this.file.path) {
			return;
		}
		if (this.suppressNextModify) {
			this.suppressNextModify = false;
			return;
		}
		await this.loadFile();
	}

	onVaultDelete(file: TAbstractFile): void {
		if (!(file instanceof TFile) || !this.file || file.path !== this.file.path) {
			return;
		}
		this.file = null;
		this.doc = null;
		this.parseError = "This sheet file was deleted.";
		this.render();
	}

	onVaultRename(file: TAbstractFile, oldPath: string): void {
		if (!(file instanceof TFile) || !this.file || oldPath !== this.file.path) {
			return;
		}
		this.file = file;
		this.render();
	}

	private async loadFile(): Promise<void> {
		if (!this.file) {
			this.doc = null;
			this.parseError = null;
			this.dirty = false;
			this.clearSaveTimer();
			this.render();
			return;
		}

		try {
			const raw = await this.app.vault.read(this.file);
			this.doc = parseRetroSheet(raw);
			this.parseError = null;
			this.dirty = false;
			this.clearSaveTimer();
			this.mode = "NAV";
			this.activeRow = Math.min(this.activeRow, Math.max(0, this.doc.grid.rows - 1));
			this.activeCol = Math.min(this.activeCol, Math.max(0, this.doc.grid.cols - 1));
			this.editBuffer = getCellRawValue(this.doc, this.getActiveAddress());
		} catch (error) {
			this.doc = null;
			this.parseError = error instanceof Error ? error.message : "Failed to parse this .rsheet file.";
			this.dirty = false;
			this.clearSaveTimer();
		}

		this.render();
	}

	private render(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass("retro-sheet-view");
		contentEl.toggleClass("retro-sheet-font-override", this.plugin.settings.useMonospaceOverride);

		const root = contentEl.createDiv({ cls: `retro-sheet theme-${this.plugin.settings.theme}` });
		this.keyboardRoot = root.createDiv({ cls: "retro-sheet-root" });
		this.keyboardRoot.tabIndex = 0;

		if (this.parseError) {
			this.renderError(this.keyboardRoot);
			return;
		}

		if (!this.doc) {
			this.keyboardRoot.createDiv({ cls: "retro-sheet-empty", text: "Open a .rsheet file to begin." });
			return;
		}

		this.renderLotusChrome(this.keyboardRoot);
		this.renderEditorBar(this.keyboardRoot);
		this.renderGrid(this.keyboardRoot, this.doc);
		this.renderStatusBar(this.keyboardRoot, this.doc);

		if (this.mode !== "EDIT") {
			window.setTimeout(() => {
				this.focusKeyboardRoot();
			}, 0);
		}
	}

	private renderLotusChrome(container: HTMLElement): void {
		const titleBar = container.createDiv({ cls: "retro-sheet-titlebar" });
		titleBar.createSpan({
			cls: "retro-sheet-titlebar-left",
			text: `${this.getActiveAddress()}: ${this.mode === "EDIT" ? this.editBuffer : this.getActiveRawValue() || "''"}`,
		});
		titleBar.createSpan({
			cls: "retro-sheet-titlebar-right",
			text: this.file?.basename ?? "Retro Sheet",
		});

		const menuBar = container.createDiv({ cls: "retro-sheet-menubar" });
		this.renderClickableBar(menuBar, [
			{ label: "Worksheet", onClick: (evt) => this.openWorksheetMenu(evt) },
			{ label: "Range", onClick: (evt) => this.openRangeMenu(evt) },
			{ label: "Copy", onClick: () => this.showNotImplemented("Copy") },
			{ label: "Move", onClick: () => this.showNotImplemented("Move") },
			{ label: "File", onClick: (evt) => this.openFileMenu(evt) },
			{ label: "Print", onClick: () => this.showNotImplemented("Print") },
			{ label: "Graph", onClick: () => this.showNotImplemented("Graph") },
			{ label: "Data", onClick: () => this.showNotImplemented("Data") },
			{ label: "System", onClick: (evt) => this.openSystemMenu(evt) },
			{ label: "Quit", onClick: () => this.leaf.detach() },
		]);

		const actionBar = container.createDiv({ cls: "retro-sheet-actionbar" });
		this.renderClickableBar(actionBar, [
			{ label: "Global", onClick: () => this.focusKeyboardRoot() },
			{ label: "Insert row", onClick: () => this.insertActiveRow() },
			{ label: "Delete row", onClick: () => this.deleteActiveRow() },
			{ label: "Column +", onClick: () => this.insertActiveColumn() },
			{ label: "Column -", onClick: () => this.deleteActiveColumn() },
			{ label: "Erase", onClick: () => this.eraseActiveCell() },
			{ label: "Titles", onClick: () => this.showNotImplemented("Titles") },
			{ label: "Window", onClick: () => this.focusKeyboardRoot() },
			{ label: "Status", onClick: () => this.showStatusNotice() },
			{ label: "Page", onClick: () => this.showNotImplemented("Page") },
			{ label: "Hide", onClick: () => this.showNotImplemented("Hide") },
		]);
	}

	private renderClickableBar(
		container: HTMLElement,
		items: Array<{ label: string; onClick: (evt: MouseEvent) => void }>,
	): void {
		items.forEach((item) => {
			const button = container.createSpan({
				cls: "retro-sheet-menuitem",
				text: item.label,
				title: item.label,
			});
			button.toggleClass("is-open", this.openMenuLabel === item.label);
			button.tabIndex = 0;
			button.setAttr("role", "button");
			button.addEventListener("click", (evt) => {
				evt.preventDefault();
				evt.stopPropagation();
				item.onClick(evt);
			});
			button.addEventListener("keydown", (evt) => {
				if (evt.key === "Enter" || evt.key === " ") {
					evt.preventDefault();
					evt.stopPropagation();
					item.onClick(evt as unknown as MouseEvent);
				}
			});
		});
	}

	private renderError(container: HTMLElement): void {
		const errorEl = container.createDiv({ cls: "retro-sheet-error" });
		errorEl.createDiv({ cls: "retro-sheet-error-title", text: "Invalid .rsheet file" });
		errorEl.createDiv({
			cls: "retro-sheet-error-details",
			text: this.parseError ?? "Unknown parsing error.",
		});
		const resetButton = errorEl.createEl("button", { text: "Reset to blank", cls: "retro-sheet-button" });
		resetButton.addEventListener("click", () => {
			void this.resetToBlank();
		});
	}

	private renderEditorBar(container: HTMLElement): void {
		const bar = container.createDiv({ cls: "retro-sheet-editor-bar" });
		bar.createSpan({ cls: "retro-sheet-editor-label", text: "Cell" });
		bar.createSpan({ cls: "retro-sheet-editor-address", text: this.getActiveAddress() });
		const input = bar.createEl("input", {
			type: "text",
			cls: "retro-sheet-editor-input",
			value: this.mode === "EDIT" ? this.editBuffer : getCellRawValue(this.doc as RetroSheetDocument, this.getActiveAddress()),
		});
		input.readOnly = this.mode !== "EDIT";
		this.editInput = input;

		input.addEventListener("input", () => {
			this.editBuffer = input.value;
		});

		input.addEventListener("keydown", (evt) => {
			if (evt.key === "Enter") {
				evt.preventDefault();
				void this.commitEdit("down");
				return;
			}
			if (evt.key === "Tab") {
				evt.preventDefault();
				void this.commitEdit(evt.shiftKey ? "left" : "right");
				return;
			}
			if (evt.key === "Escape") {
				evt.preventDefault();
				this.cancelEdit();
				return;
			}
			if ((evt.ctrlKey || evt.metaKey) && evt.key.toLowerCase() === "s") {
				evt.preventDefault();
				void this.saveNow();
			}
		});

		input.addEventListener("focus", () => {
			if (this.mode !== "EDIT") {
				this.startEdit();
			}
		});

		if (this.mode === "EDIT") {
			window.setTimeout(() => {
				this.editInput?.focus();
				const length = this.editInput?.value.length ?? 0;
				this.editInput?.setSelectionRange(length, length);
			}, 0);
		}
	}

	private renderGrid(container: HTMLElement, doc: RetroSheetDocument): void {
		const wrapper = container.createDiv({ cls: "retro-sheet-grid-wrapper" });
		const table = wrapper.createEl("table", { cls: "retro-sheet-grid" });
		table.style.setProperty("--rs-col-width", `${doc.grid.columnWidth}px`);
		const thead = table.createEl("thead");
		const headerRow = thead.createEl("tr");
		headerRow.createEl("th", { cls: "retro-sheet-corner", text: "#" });
		for (let c = 0; c < doc.grid.cols; c++) {
			headerRow.createEl("th", { text: String.fromCharCode(65 + c) });
		}

		const tbody = table.createEl("tbody");
		for (let r = 0; r < doc.grid.rows; r++) {
			const row = tbody.createEl("tr");
			row.createEl("th", { text: String(r + 1) });

			for (let c = 0; c < doc.grid.cols; c++) {
				const address = getCellAddress(r, c);
				const td = row.createEl("td", { text: getDisplayValue(doc, address) });
				td.addClass("retro-sheet-cell");
				const cellType = doc.cells[address]?.type;
				if (cellType) {
					td.addClass(`is-${cellType}`);
				}
				if (r === this.activeRow && c === this.activeCol) {
					td.addClass("is-active");
					if (this.mode === "EDIT") {
						td.addClass("is-editing");
					}
				}
				td.addEventListener("click", () => {
					this.activeRow = r;
					this.activeCol = c;
					this.mode = "NAV";
					this.editBuffer = getCellRawValue(this.doc as RetroSheetDocument, this.getActiveAddress());
					this.render();
					this.focusKeyboardRoot();
				});
				td.addEventListener("dblclick", () => {
					this.activeRow = r;
					this.activeCol = c;
					this.startEdit();
				});
			}
		}
	}

	private renderStatusBar(container: HTMLElement, doc: RetroSheetDocument): void {
		const status = container.createDiv({ cls: "retro-sheet-status" });
		status.createSpan({ text: this.file?.path ?? "No file" });
		status.createSpan({ text: `Cell ${this.getActiveAddress()}` });
		status.createSpan({ text: `Mode ${this.mode}` });
		status.createSpan({
			text: "Enter Edit  Esc Cancel  Ctrl+S Save  F1 Help",
		});
		status.createSpan({
			text: `${doc.grid.rows}x${doc.grid.cols}  W:${doc.grid.columnWidth}px${this.dirty ? "  UNSAVED" : ""}`,
		});
	}

	private openWorksheetMenu(evt: MouseEvent): void {
		const menu = new Menu().setNoIcon().setUseNativeMenu(false);
		menu
			.addItem((item) => item.setTitle("New sheet").onClick(() => void this.plugin.createAndOpenSheet()))
			.addItem((item) => item.setTitle("Insert row above").onClick(() => this.insertActiveRow()))
			.addItem((item) => item.setTitle("Delete current row").onClick(() => this.deleteActiveRow()))
			.addItem((item) => item.setTitle("Insert column left").onClick(() => this.insertActiveColumn()))
			.addItem((item) => item.setTitle("Delete current column").onClick(() => this.deleteActiveColumn()))
			.addSeparator()
			.addItem((item) => item.setTitle("Narrower columns").onClick(() => this.adjustColumnWidth(-8)))
			.addItem((item) => item.setTitle("Wider columns").onClick(() => this.adjustColumnWidth(8)))
			.addItem((item) => item.setTitle("Reset column width").onClick(() => this.resetColumnWidthToDefault()));
		this.showStyledMenu(menu, evt, "Worksheet");
	}

	private openRangeMenu(evt: MouseEvent): void {
		const menu = new Menu().setNoIcon().setUseNativeMenu(false);
		menu
			.addItem((item) => item.setTitle("Erase active cell").onClick(() => this.eraseActiveCell()))
			.addItem((item) => item.setTitle("Edit active cell").onClick(() => this.startEdit()))
			.addItem((item) => item.setTitle("Show formula help").onClick(() => this.showFormulaHelp()));
		this.showStyledMenu(menu, evt, "Range");
	}

	private openFileMenu(evt: MouseEvent): void {
		const menu = new Menu().setNoIcon().setUseNativeMenu(false);
		menu
			.addItem((item) => item.setTitle("Save now").onClick(() => void this.saveNow()))
			.addItem((item) => item.setTitle("New sheet").onClick(() => void this.plugin.createAndOpenSheet()))
			.addItem((item) => item.setTitle("Reset to blank").onClick(() => void this.resetToBlank()));
		this.showStyledMenu(menu, evt, "File");
	}

	private openSystemMenu(evt: MouseEvent): void {
		const menu = new Menu().setNoIcon().setUseNativeMenu(false);
		menu
			.addItem((item) => item.setTitle("Status").onClick(() => this.showStatusNotice()))
			.addItem((item) => item.setTitle("Formula help").onClick(() => this.showFormulaHelp()))
			.addItem((item) => item.setTitle("Close view").onClick(() => this.leaf.detach()));
		this.showStyledMenu(menu, evt, "System");
	}

	private handleRootKeydown(evt: KeyboardEvent): void {
		if (this.parseError || !this.doc) {
			return;
		}

		if ((evt.ctrlKey || evt.metaKey) && evt.key.toLowerCase() === "s") {
			evt.preventDefault();
			void this.saveNow();
			return;
		}

		if (this.mode === "EDIT") {
			return;
		}

		if (evt.key === "Tab") {
			evt.preventDefault();
			this.moveActiveCell(evt.shiftKey ? "left" : "right");
			this.render();
			this.focusKeyboardRoot();
			return;
		}

		if (evt.key === "Backspace" || evt.key === "Delete") {
			evt.preventDefault();
			this.startEditWithSeed("");
			return;
		}

		if (this.isPrintableKey(evt)) {
			evt.preventDefault();
			this.startEditWithSeed(evt.key);
			return;
		}

		switch (evt.key) {
			case "ArrowUp":
				evt.preventDefault();
				this.moveActiveCell("up");
				this.render();
				this.focusKeyboardRoot();
				break;
			case "ArrowDown":
				evt.preventDefault();
				this.moveActiveCell("down");
				this.render();
				this.focusKeyboardRoot();
				break;
			case "ArrowLeft":
				evt.preventDefault();
				this.moveActiveCell("left");
				this.render();
				this.focusKeyboardRoot();
				break;
			case "ArrowRight":
				evt.preventDefault();
				this.moveActiveCell("right");
				this.render();
				this.focusKeyboardRoot();
				break;
			case "Enter":
				evt.preventDefault();
				this.startEdit();
				break;
			case "F1":
				evt.preventDefault();
				new Notice("Retro Sheet: Enter to edit, Esc to cancel, Ctrl+S to save.");
				break;
		}
	}

	private startEdit(): void {
		if (!this.doc) {
			return;
		}
		this.mode = "EDIT";
		this.editBuffer = getCellRawValue(this.doc, this.getActiveAddress());
		this.render();
	}

	private startEditWithSeed(seed: string): void {
		if (!this.doc) {
			return;
		}
		this.mode = "EDIT";
		this.editBuffer = seed;
		this.render();
	}

	private cancelEdit(): void {
		if (!this.doc) {
			return;
		}
		this.mode = "NAV";
		this.editBuffer = getCellRawValue(this.doc, this.getActiveAddress());
		this.render();
		this.focusKeyboardRoot();
	}

	private async commitEdit(nextMove?: "down" | "right" | "left"): Promise<void> {
		if (!this.doc) {
			return;
		}
		const changed = setCellFromInput(this.doc, this.getActiveAddress(), this.editBuffer);
		if (changed) {
			touchUpdatedMeta(this.doc);
			this.dirty = true;
			this.scheduleSave();
		}
		this.mode = "NAV";
		if (nextMove) {
			this.moveActiveCell(nextMove);
		}
		this.render();
		this.focusKeyboardRoot();
	}

	private markDirtyAndRender(): void {
		if (!this.doc) {
			return;
		}
		this.dirty = true;
		this.mode = "NAV";
		this.editBuffer = getCellRawValue(this.doc, this.getActiveAddress());
		this.scheduleSave();
		this.render();
		this.focusKeyboardRoot();
	}

	private scheduleSave(): void {
		this.clearSaveTimer();
		this.saveTimer = window.setTimeout(() => {
			void this.saveNow();
		}, 500);
	}

	private async saveNow(): Promise<void> {
		if (!this.file || !this.doc) {
			return;
		}
		this.clearSaveTimer();
		if (!this.dirty) {
			return;
		}
		try {
			this.suppressNextModify = true;
			await this.app.vault.modify(this.file, serializeRetroSheet(this.doc));
			this.dirty = false;
		} catch (error) {
			new Notice(`Retro Sheet: failed to save (${error instanceof Error ? error.message : "unknown"}).`);
		}
	}

	async flushPendingSave(): Promise<void> {
		await this.saveNow();
	}

	private async resetToBlank(): Promise<void> {
		if (!this.file) {
			return;
		}
		this.doc = createBlankRetroSheet(
			this.plugin.settings.defaultRows,
			this.plugin.settings.defaultCols,
			this.plugin.settings.defaultColumnWidth,
		);
		this.parseError = null;
		this.mode = "NAV";
		this.activeRow = 0;
		this.activeCol = 0;
		this.editBuffer = "";
		this.dirty = false;
		this.clearSaveTimer();
		try {
			this.suppressNextModify = true;
			await this.app.vault.modify(this.file, serializeRetroSheet(this.doc));
			this.render();
		} catch (error) {
			new Notice(`Retro Sheet: failed to reset (${error instanceof Error ? error.message : "unknown"}).`);
		}
	}

	private clearSaveTimer(): void {
		if (this.saveTimer !== null) {
			window.clearTimeout(this.saveTimer);
			this.saveTimer = null;
		}
	}

	private getActiveAddress(): string {
		return getCellAddress(this.activeRow, this.activeCol);
	}

	private getActiveRawValue(): string {
		if (!this.doc) {
			return "";
		}
		return getCellRawValue(this.doc, this.getActiveAddress());
	}

	private moveActiveCell(direction: "up" | "down" | "left" | "right"): void {
		if (!this.doc) {
			return;
		}
		switch (direction) {
			case "up":
				this.activeRow = Math.max(0, this.activeRow - 1);
				break;
			case "down":
				this.activeRow = Math.min(this.doc.grid.rows - 1, this.activeRow + 1);
				break;
			case "left":
				this.activeCol = Math.max(0, this.activeCol - 1);
				break;
			case "right":
				this.activeCol = Math.min(this.doc.grid.cols - 1, this.activeCol + 1);
				break;
		}
	}

	private isPrintableKey(evt: KeyboardEvent): boolean {
		return evt.key.length === 1 && !evt.ctrlKey && !evt.metaKey && !evt.altKey;
	}

	private eraseActiveCell(): void {
		if (!this.doc) {
			return;
		}
		const changed = setCellFromInput(this.doc, this.getActiveAddress(), "");
		if (!changed) {
			return;
		}
		touchUpdatedMeta(this.doc);
		this.markDirtyAndRender();
	}

	private insertActiveRow(): void {
		if (!this.doc) {
			return;
		}
		if (!insertRow(this.doc, this.activeRow)) {
			new Notice("Retro Sheet: could not insert row.");
			return;
		}
		this.markDirtyAndRender();
	}

	private deleteActiveRow(): void {
		if (!this.doc) {
			return;
		}
		if (!deleteRow(this.doc, this.activeRow)) {
			new Notice("Retro Sheet: could not delete row.");
			return;
		}
		this.activeRow = Math.min(this.activeRow, this.doc.grid.rows - 1);
		this.markDirtyAndRender();
	}

	private insertActiveColumn(): void {
		if (!this.doc) {
			return;
		}
		if (!insertColumn(this.doc, this.activeCol)) {
			new Notice("Retro Sheet: could not insert column.");
			return;
		}
		this.markDirtyAndRender();
	}

	private deleteActiveColumn(): void {
		if (!this.doc) {
			return;
		}
		if (!deleteColumn(this.doc, this.activeCol)) {
			new Notice("Retro Sheet: could not delete column.");
			return;
		}
		this.activeCol = Math.min(this.activeCol, this.doc.grid.cols - 1);
		this.markDirtyAndRender();
	}

	private showFormulaHelp(): void {
		new Notice("Formulas: =A1, =A1+B2, =1+2, =A1+2");
	}

	private showStatusNotice(): void {
		if (!this.doc) {
			return;
		}
		new Notice(
			`Retro Sheet: ${this.file?.basename ?? "no file"}, ${this.doc.grid.rows}x${this.doc.grid.cols}, width ${this.doc.grid.columnWidth}px, active ${this.getActiveAddress()}`,
		);
	}

	private showNotImplemented(label: string): void {
		new Notice(`Retro Sheet: ${label} is not implemented yet.`);
	}

	private showStyledMenu(menu: Menu, evt: MouseEvent, label: string): void {
		this.openMenuLabel = label;
		this.render();
		menu.onHide(() => {
			this.openMenuLabel = null;
			this.render();
		});
		menu.showAtMouseEvent(evt);
		this.styleLatestOpenMenu();
	}

	private styleLatestOpenMenu(): void {
		window.setTimeout(() => {
			const menus = Array.from(document.querySelectorAll(".menu"));
			const menuEl = menus.at(-1);
			if (!(menuEl instanceof HTMLElement)) {
				return;
			}
			menuEl.addClass("retro-sheet-dropdown");
		}, 0);
	}

	private adjustColumnWidth(delta: number): void {
		if (!this.doc) {
			return;
		}
		if (!setSheetColumnWidth(this.doc, this.doc.grid.columnWidth + delta)) {
			return;
		}
		this.markDirtyAndRender();
	}

	private resetColumnWidthToDefault(): void {
		if (!this.doc) {
			return;
		}
		const defaultWidth = this.plugin.settings.defaultColumnWidth ?? DEFAULT_COLUMN_WIDTH;
		if (!setSheetColumnWidth(this.doc, defaultWidth)) {
			return;
		}
		this.markDirtyAndRender();
	}

	private focusKeyboardRoot(): void {
		this.keyboardRoot?.focus();
	}
}
