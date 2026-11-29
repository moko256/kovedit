import { cloneTrackItems, pushUndoEntry, type HistoryEntry } from "./history";
import { clonePropertyLayer, type PropertyLayer } from "./properties";
import {
  restoreClipProperties,
  restoreTrackProperties,
  type EditorSelection,
  type Project,
  type TrackItem,
} from "./types";

export type HistoryDocumentHost = {
  getProject(): Project;
  setProject(project: Project): void;
  setSelection(selection: EditorSelection | null): void;
  onAfterApply(): void;
};

export type DocumentHistoryApi = {
  push(entry: HistoryEntry): void;
  undo(): boolean;
  redo(): boolean;
  get canUndo(): boolean;
  get canRedo(): boolean;
  get undoStack(): readonly HistoryEntry[];
  get redoStack(): readonly HistoryEntry[];
};

export class DocumentHistory implements DocumentHistoryApi {
  #host: HistoryDocumentHost;
  #undoStack: HistoryEntry[] = [];
  #redoStack: HistoryEntry[] = [];

  constructor(host: HistoryDocumentHost) {
    this.#host = host;
  }

  get canUndo(): boolean {
    return this.#undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.#redoStack.length > 0;
  }

  get undoStack(): readonly HistoryEntry[] {
    return this.#undoStack;
  }

  get redoStack(): readonly HistoryEntry[] {
    return this.#redoStack;
  }

  push = (entry: HistoryEntry): void => {
    this.#undoStack = pushUndoEntry(this.#undoStack, entry);
    this.#redoStack = [];
  };

  undo = (): boolean => {
    if (this.#undoStack.length === 0) {
      return false;
    }
    const entry = this.#undoStack[this.#undoStack.length - 1];
    this.#undoStack = this.#undoStack.slice(0, -1);
    this.#redoStack = [...this.#redoStack, entry];
    this.#apply(
      entry.identity.trackIndex,
      entry.before,
      entry,
      entry.clipPropertiesBefore,
      entry.trackPropertiesBefore,
    );
    return true;
  };

  redo = (): boolean => {
    if (this.#redoStack.length === 0) {
      return false;
    }
    const entry = this.#redoStack[this.#redoStack.length - 1];
    this.#redoStack = this.#redoStack.slice(0, -1);
    this.#undoStack = pushUndoEntry(this.#undoStack, entry);
    this.#apply(
      entry.identity.trackIndex,
      entry.after,
      entry,
      entry.clipPropertiesAfter,
      entry.trackPropertiesAfter,
    );
    return true;
  };

  #apply = (
    trackIndex: number,
    items: TrackItem[],
    entry: HistoryEntry,
    clipProperties?: Map<string, unknown>,
    trackProperties?: PropertyLayer,
  ): void => {
    const project = this.#host.getProject();
    if (trackIndex < 0 || trackIndex >= project.tracks.length) {
      return;
    }
    const track = project.tracks[trackIndex];
    if (!track) {
      return;
    }
    if (clipProperties && entry.identity.clip) {
      restoreClipProperties(entry.identity.clip, clipProperties);
    }
    if (trackProperties) {
      restoreTrackProperties(track, trackProperties);
    }
    const nextItems = cloneTrackItems(items);
    const tracks = [...project.tracks];
    tracks[trackIndex] = {
      items: nextItems,
      properties: clonePropertyLayer(track.properties),
    };
    this.#host.setProject({ ...project, tracks });

    if (entry.identity.clip) {
      const itemIndex = nextItems.indexOf(entry.identity.clip);
      if (itemIndex >= 0) {
        this.#host.setSelection({ type: "clip", trackIndex, itemIndex });
      }
    } else {
      this.#host.setSelection({ type: "track", trackIndex });
    }

    this.#host.onAfterApply();
  };
}
