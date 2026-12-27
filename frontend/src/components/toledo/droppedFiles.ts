const readEntry = async (entry: FileSystemEntry): Promise<File[]> => {
    if (entry.isFile) {
        return new Promise((resolve) => {
            (entry as FileSystemFileEntry).file((file) => resolve([file]), () => resolve([]));
        });
    }
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    const files: File[] = [];
    // A directory hands out its entries in batches of at most a hundred, until an empty one.
    for (;;) {
        const batch = await new Promise<FileSystemEntry[]>((resolve) => reader.readEntries(resolve, () => resolve([])));
        if (batch.length === 0) return files;
        for (const child of batch) files.push(...await readEntry(child));
    }
};

/** Everything dropped, with the contents of dropped folders; hidden files (.DS_Store) left out. */
export async function droppedFiles(transfer: DataTransfer): Promise<File[]> {
    // Read before the first await: the browser empties the transfer once the event is over.
    const plain = Array.from(transfer.files);
    const entries = Array.from(transfer.items ?? [])
        .map((item) => item.webkitGetAsEntry?.())
        .filter((entry): entry is FileSystemEntry => Boolean(entry));
    const files = entries.length > 0 ? (await Promise.all(entries.map(readEntry))).flat() : plain;

    return files.filter((file) => !file.name.startsWith('.'));
}
