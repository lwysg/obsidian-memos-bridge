import { Visibility, MemoState } from "./api/types";

export interface MemosBridgeSettings {
	memosAPIURL: string;
	memosAPIToken: string;
	syncFolder: string;
	attachmentFolder: string;
	syncIntervalSeconds: number;
	syncOnStartup: boolean;
	defaultVisibility: Visibility;
	defaultState: MemoState;
	deleteLocalOnRemoteDelete: boolean;
	conflictStrategy: "remote_wins" | "local_wins" | "manual";
}

export const DEFAULT_SETTINGS: MemosBridgeSettings = {
	memosAPIURL: "https://usememos.com",
	memosAPIToken: "",
	syncFolder: "Memos",
	attachmentFolder: "Memos/.attachments",
	syncIntervalSeconds: 300,
	syncOnStartup: true,
	defaultVisibility: "PRIVATE",
	defaultState: "NORMAL",
	deleteLocalOnRemoteDelete: false,
	conflictStrategy: "remote_wins",
};