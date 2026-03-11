import { Notice, Plugin, TAbstractFile, TFile, WorkspaceLeaf } from "obsidian";
import { createBlankRetroSheet, serializeRetroSheet } from "./model";
import { RetroSheetSettingTab, DEFAULT_SETTINGS, RetroSheetSettings } from "./settings";
import { RetroSheetView } from "./retroSheetView";

export const RETRO_SHEET_VIEW_TYPE = "retro-sheet-view";
const RETRO_SHEET_EXTENSION = "rsheet";

export default class RetroSheetPlugin extends Plugin {
	settings: RetroSheetSettings;
	private views = new Set<RetroSheetView>();

	async onload(): Promise<void> {
		await this.loadSettings();

		this.registerView(RETRO_SHEET_VIEW_TYPE, (leaf) => new RetroSheetView(leaf, this));
		this.registerExtensions([RETRO_SHEET_EXTENSION], RETRO_SHEET_VIEW_TYPE);

		this.addCommand({
			id: "new-retro-sheet",
			name: "Retro Sheet: New sheet",
			callback: () => {
				void this.createAndOpenSheet();
			},
		});

		this.addRibbonIcon("table", "New Retro Sheet", () => {
			void this.createAndOpenSheet();
		});

		this.addSettingTab(new RetroSheetSettingTab(this.app, this));

		this.registerEvent(this.app.vault.on("modify", (file) => {
			void this.forwardModify(file);
		}));
		this.registerEvent(this.app.vault.on("delete", (file) => {
			this.views.forEach((view) => view.onVaultDelete(file));
		}));
		this.registerEvent(this.app.vault.on("rename", (file, oldPath) => {
			this.views.forEach((view) => view.onVaultRename(file, oldPath));
		}));
	}

	onunload(): void {
		this.views.forEach((view) => {
			void view.flushPendingSave();
		});
		this.app.workspace.getLeavesOfType(RETRO_SHEET_VIEW_TYPE).forEach((leaf) => leaf.detach());
	}

	async loadSettings(): Promise<void> {
		this.settings = Object.assign({}, DEFAULT_SETTINGS, (await this.loadData()) as Partial<RetroSheetSettings>);
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}

	trackView(view: RetroSheetView): void {
		this.views.add(view);
	}

	untrackView(view: RetroSheetView): void {
		this.views.delete(view);
	}

	refreshAllViews(): void {
		this.views.forEach((view) => view.refreshFromSettings());
	}

	async createAndOpenSheet(): Promise<void> {
		const targetFolder = this.resolveTargetFolder();
		const filePath = this.getUniqueSheetPath(targetFolder, "New Retro Sheet");
		const blank = createBlankRetroSheet(
			this.settings.defaultRows,
			this.settings.defaultCols,
			this.settings.defaultColumnWidth,
		);
		const file = await this.app.vault.create(filePath, serializeRetroSheet(blank));
		await this.openSheetInLeaf(file);
		new Notice(`Retro Sheet created: ${file.basename}`);
	}

	private resolveTargetFolder(): string {
		const activeFile = this.app.workspace.getActiveFile();
		if (activeFile?.parent?.path) {
			return activeFile.parent.path;
		}
		return "";
	}

	private getUniqueSheetPath(folderPath: string, baseName: string): string {
		const prefix = folderPath ? `${folderPath}/` : "";
		for (let i = 0; i < 1000; i++) {
			const suffix = i === 0 ? "" : ` ${i}`;
			const candidate = `${prefix}${baseName}${suffix}.${RETRO_SHEET_EXTENSION}`;
			if (!this.app.vault.getAbstractFileByPath(candidate)) {
				return candidate;
			}
		}
		throw new Error("Unable to create a unique .rsheet filename.");
	}

	private async openSheetInLeaf(file: TFile): Promise<void> {
		const leaf: WorkspaceLeaf = this.app.workspace.getLeaf(true);
		await leaf.setViewState({
			type: RETRO_SHEET_VIEW_TYPE,
			state: { file: file.path },
			active: true,
		});
		await this.app.workspace.revealLeaf(leaf);
	}

	private async forwardModify(file: TAbstractFile): Promise<void> {
		for (const view of this.views) {
			await view.onVaultModify(file);
		}
	}
}
