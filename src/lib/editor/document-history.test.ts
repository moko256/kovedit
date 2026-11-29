import { describe, expect, test } from "vitest";
import { DocumentHistory, type HistoryDocumentHost } from "./document-history";
import type { HistoryEntry } from "./history";
import { createDefaultTrackProperties } from "./properties";
import type { ClipNode, EditorSelection, Project } from "./types";

function clip(name: string): ClipNode {
  return {
    properties: new Map<string, unknown>([
      ["path", `blob:${name}`],
      ["name", name],
      ["durationFrames", 10],
    ]),
  };
}

function createHost(project: Project): HistoryDocumentHost & {
  selection: EditorSelection | null;
  afterApplyCount: number;
} {
  const host = {
    selection: null as EditorSelection | null,
    afterApplyCount: 0,
    getProject() {
      return project;
    },
    setProject(next: Project) {
      project = next;
    },
    setSelection(selection: EditorSelection | null) {
      host.selection = selection;
    },
    onAfterApply() {
      host.afterApplyCount += 1;
    },
  };
  return host;
}

describe("DocumentHistory", () => {
  test("push/undo/redo restores track items and selection", () => {
    const video = clip("a.mp4");
    let project: Project = {
      info: { fps: 30 },
      tracks: [
        {
          items: [video],
          properties: createDefaultTrackProperties(),
        },
      ],
    };
    const host = createHost(project);
    const history = new DocumentHistory(host);

    const afterItems = [{ space: 12 }, video];
    const entry: HistoryEntry = {
      identity: { trackIndex: 0, itemIndex: 1, clip: video },
      before: [video],
      after: afterItems,
    };
    history.push(entry);
    project = {
      ...project,
      tracks: [
        {
          items: afterItems,
          properties: createDefaultTrackProperties(),
        },
      ],
    };
    host.setProject(project);

    expect(history.canUndo).toBe(true);
    expect(history.undo()).toBe(true);
    expect(host.getProject().tracks[0].items).toEqual([video]);
    expect(host.selection).toEqual({
      type: "clip",
      trackIndex: 0,
      itemIndex: 0,
    });
    expect(host.afterApplyCount).toBe(1);

    expect(history.redo()).toBe(true);
    expect(host.getProject().tracks[0].items[0]).toEqual({ space: 12 });
    expect(host.getProject().tracks[0].items[1]).toBe(video);
    expect(host.afterApplyCount).toBe(2);
  });

  test("push clears the redo stack", () => {
    const video = clip("a.mp4");
    let project: Project = {
      info: { fps: 30 },
      tracks: [
        {
          items: [video],
          properties: createDefaultTrackProperties(),
        },
      ],
    };
    const host = createHost(project);
    const history = new DocumentHistory(host);
    const first: HistoryEntry = {
      identity: { trackIndex: 0, itemIndex: 0, clip: video },
      before: [video],
      after: [{ space: 4 }, video],
    };
    history.push(first);
    project = {
      ...project,
      tracks: [
        {
          items: [{ space: 4 }, video],
          properties: createDefaultTrackProperties(),
        },
      ],
    };
    host.setProject(project);
    history.undo();
    expect(history.canRedo).toBe(true);

    history.push({
      identity: { trackIndex: 0, itemIndex: 0, clip: video },
      before: [video],
      after: [{ space: 8 }, video],
    });
    expect(history.canRedo).toBe(false);
    expect(history.undoStack).toHaveLength(1);
  });

  test("undo/redo return false on empty stacks", () => {
    const project: Project = {
      info: { fps: 30 },
      tracks: [{ items: [], properties: createDefaultTrackProperties() }],
    };
    const history = new DocumentHistory(createHost(project));
    expect(history.undo()).toBe(false);
    expect(history.redo()).toBe(false);
  });
});
