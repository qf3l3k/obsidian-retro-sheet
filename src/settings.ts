import { App, PluginSettingTab, Setting } from "obsidian";
import type RetroSheetPlugin from "./main";
import { DEFAULT_COLUMN_WIDTH, MAX_COLS, MAX_COLUMN_WIDTH, MIN_COLS, MIN_COLUMN_WIDTH, MIN_ROWS } from "./model";

export type RetroTheme = "green" | "amber" | "vga-blue" | "quattro-pro" | "mono";

export interface RetroSheetSettings {
	defaultRows: number;
	defaultCols: number;
	defaultColumnWidth: number;
	theme: RetroTheme;
	useMonospaceOverride: boolean;
}

export const DEFAULT_SETTINGS: RetroSheetSettings = {
	defaultRows: 50,
	defaultCols: 26,
	defaultColumnWidth: DEFAULT_COLUMN_WIDTH,
	theme: "green",
	useMonospaceOverride: true,
};

export class RetroSheetSettingTab extends PluginSettingTab {
	plugin: RetroSheetPlugin;

	constructor(app: App, plugin: RetroSheetPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		new Setting(containerEl)
			.setName("Default rows")
			.setDesc("Rows for newly created .rsheet files.")
			.addText((text) =>
				text
					.setPlaceholder("50")
					.setValue(String(this.plugin.settings.defaultRows))
					.onChange(async (value) => {
						const parsed = Number(value);
						if (!Number.isFinite(parsed)) {
							return;
						}
						this.plugin.settings.defaultRows = Math.max(MIN_ROWS, Math.floor(parsed));
						await this.plugin.saveSettings();
						this.plugin.refreshAllViews();
					})
			);

		new Setting(containerEl)
			.setName("Default cols")
			.setDesc("Columns for newly created .rsheet files (max 26).")
			.addText((text) =>
				text
					.setPlaceholder("26")
					.setValue(String(this.plugin.settings.defaultCols))
					.onChange(async (value) => {
						const parsed = Number(value);
						if (!Number.isFinite(parsed)) {
							return;
						}
						const bounded = Math.max(MIN_COLS, Math.min(MAX_COLS, Math.floor(parsed)));
						this.plugin.settings.defaultCols = bounded;
						await this.plugin.saveSettings();
						this.plugin.refreshAllViews();
					})
			);

		new Setting(containerEl)
			.setName("Default column width")
			.setDesc(`Column width for newly created .rsheet files (${MIN_COLUMN_WIDTH}-${MAX_COLUMN_WIDTH}px).`)
			.addText((text) =>
				text
					.setPlaceholder(String(DEFAULT_COLUMN_WIDTH))
					.setValue(String(this.plugin.settings.defaultColumnWidth))
					.onChange(async (value) => {
						const parsed = Number(value);
						if (!Number.isFinite(parsed)) {
							return;
						}
						const bounded = Math.max(MIN_COLUMN_WIDTH, Math.min(MAX_COLUMN_WIDTH, Math.floor(parsed)));
						this.plugin.settings.defaultColumnWidth = bounded;
						await this.plugin.saveSettings();
						this.plugin.refreshAllViews();
					})
			);

		new Setting(containerEl)
			.setName("Theme")
			.setDesc("Retro color scheme for Retro Sheet views.")
			.addDropdown((dropdown) =>
				dropdown
					.addOption("green", "Green")
					.addOption("amber", "Amber")
					.addOption("vga-blue", "VGA Blue")
					.addOption("quattro-pro", "Quattro Pro")
					.addOption("mono", "Mono")
					.setValue(this.plugin.settings.theme)
					.onChange(async (value) => {
						this.plugin.settings.theme = value as RetroTheme;
						await this.plugin.saveSettings();
						this.plugin.refreshAllViews();
					})
			);

		new Setting(containerEl)
			.setName("Use monospace font override")
			.setDesc("Force a DOS-like monospace stack in the sheet view.")
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.useMonospaceOverride)
					.onChange(async (value) => {
						this.plugin.settings.useMonospaceOverride = value;
						await this.plugin.saveSettings();
						this.plugin.refreshAllViews();
					})
			);
	}
}
