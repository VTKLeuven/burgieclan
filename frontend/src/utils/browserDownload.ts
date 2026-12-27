/**
 * Hand a signed link to the browser's own download handling.
 *
 * The link answers with Content-Disposition: attachment, so following it saves the file
 * under the name the backend chose and leaves the current page where it is. The file
 * streams straight from storage to disk instead of through this page's memory.
 */
export function startBrowserDownload(url: string): void {
    clickLink(url);
}

/** Saves text made in the browser as a file. */
export function saveTextFile(name: string, text: string): void {
    // The byte order mark tells Windows editors it is UTF-8, so accents survive.
    const url = URL.createObjectURL(new Blob(['\uFEFF', text], { type: 'text/plain;charset=utf-8' }));
    clickLink(url, name);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function clickLink(url: string, download?: string): void {
    const link = window.document.createElement('a');
    link.href = url;
    link.rel = 'noopener';
    if (download !== undefined) link.download = download;
    window.document.body.appendChild(link);
    link.click();
    window.document.body.removeChild(link);
}
