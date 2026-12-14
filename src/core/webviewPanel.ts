import * as crypto from 'node:crypto';
import * as vscode from 'vscode';
import type {
	ExtensionToWebviewMessage,
	WebviewToExtensionMessage,
} from './types';

/**
 * Manages the singleton CodeMap Webview panel and extension <-> webview messaging.
 */
export class CodeMapPanel {
	public static readonly viewType = 'codemap.architectureMap';
	private static currentPanel: CodeMapPanel | undefined;

	private readonly panel: vscode.WebviewPanel;
	private readonly extensionUri: vscode.Uri;
	private readonly disposables: vscode.Disposable[] = [];
	private readonly messageHandler: (message: WebviewToExtensionMessage) => void;
	private readonly onDisposeCallback?: () => void;

	private constructor(
		panel: vscode.WebviewPanel,
		extensionUri: vscode.Uri,
		onMessage: (message: WebviewToExtensionMessage) => void,
		onDispose?: () => void
	) {
		this.panel = panel;
		this.extensionUri = extensionUri;
		this.messageHandler = onMessage;
		this.onDisposeCallback = onDispose;

		this.panel.webview.html = this.buildHtml(this.panel.webview);

		this.panel.onDidDispose(() => this.dispose(), null, this.disposables);
		this.panel.webview.onDidReceiveMessage(
			(message: WebviewToExtensionMessage) => this.messageHandler(message),
			null,
			this.disposables
		);
	}

	/**
	 * Opens the CodeMap panel or reveals the existing instance.
	 */
	public static createOrShow(
		extensionUri: vscode.Uri,
		onMessage: (message: WebviewToExtensionMessage) => void,
		onDispose?: () => void
	): CodeMapPanel {
		const column = vscode.window.activeTextEditor?.viewColumn ?? vscode.ViewColumn.One;

		if (CodeMapPanel.currentPanel) {
			CodeMapPanel.currentPanel.panel.reveal(column);
			return CodeMapPanel.currentPanel;
		}

		const webviewDistUri = vscode.Uri.joinPath(extensionUri, 'webview-ui', 'dist');
		const panel = vscode.window.createWebviewPanel(
			CodeMapPanel.viewType,
			'CodeMap',
			column,
			{
				enableScripts: true,
				retainContextWhenHidden: true,
				localResourceRoots: [webviewDistUri],
			}
		);

		CodeMapPanel.currentPanel = new CodeMapPanel(panel, extensionUri, onMessage, onDispose);
		return CodeMapPanel.currentPanel;
	}

	/**
	 * Posts a typed message to the Webview UI.
	 */
	public postMessage(message: ExtensionToWebviewMessage): Thenable<boolean> {
		return this.panel.webview.postMessage(message);
	}

	/**
	 * Cleans up panel resources and resets the singleton reference.
	 */
	public dispose(): void {
		CodeMapPanel.currentPanel = undefined;
		this.onDisposeCallback?.();
		this.panel.dispose();

		while (this.disposables.length > 0) {
			const disposable = this.disposables.pop();
			disposable?.dispose();
		}
	}

	private buildHtml(webview: vscode.Webview): string {
		const distUri = vscode.Uri.joinPath(this.extensionUri, 'webview-ui', 'dist');
		const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(distUri, 'assets', 'index.js'));
		const styleUri = webview.asWebviewUri(vscode.Uri.joinPath(distUri, 'assets', 'index.css'));
		const nonce = crypto.randomBytes(16).toString('hex');

		const csp = [
			"default-src 'none'",
			`style-src ${webview.cspSource} 'unsafe-inline'`,
			`script-src 'nonce-${nonce}'`,
			`img-src ${webview.cspSource} data:`,
			`font-src ${webview.cspSource}`,
		].join('; ');

		return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta http-equiv="Content-Security-Policy" content="${csp}" />
    <title>CodeMap</title>
    <link rel="stylesheet" href="${styleUri}" />
  </head>
  <body>
    <div id="root"></div>
    <script type="module" nonce="${nonce}" src="${scriptUri}"></script>
  </body>
</html>`;
	}
}
