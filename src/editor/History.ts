/**
 * Snapshot undo/redo for a JSON document. Pure: no DOM, no Three.js.
 *
 * Each edit records the document as it was before the change. Snapshots of a
 * small JSON level (tens of KB) are cheap and can't drift the way hand-written
 * inverse commands can. Any editor document (the level now, sequences later)
 * can use it.
 */
export class History {
  private undoStack: string[] = [];
  private redoStack: string[] = [];

  constructor(private limit = 200) {}

  /** Call before changing the document, with its current snapshot. */
  record(before: string): void {
    this.undoStack.push(before);
    if (this.undoStack.length > this.limit) this.undoStack.shift();
    this.redoStack.length = 0;
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  /** Step back: returns the snapshot to restore, or null. `current` goes on the redo stack. */
  undo(current: string): string | null {
    const prev = this.undoStack.pop();
    if (prev === undefined) return null;
    this.redoStack.push(current);
    return prev;
  }

  redo(current: string): string | null {
    const next = this.redoStack.pop();
    if (next === undefined) return null;
    this.undoStack.push(current);
    return next;
  }

  clear(): void {
    this.undoStack.length = 0;
    this.redoStack.length = 0;
  }
}
