import { describe, expect, test } from "vitest";
import {
  previewReadModelFromSource,
  staticPreviewReadModel,
} from "./preview-model";
import { createDefaultTrackProperties } from "./properties";
import type { ClipNode, Project } from "./types";

describe("previewReadModel", () => {
  test("staticPreviewReadModel exposes the provided snapshot", () => {
    const model = staticPreviewReadModel({
      playing: true,
      transportEpoch: 3,
      timelineFps: 24,
      activeObjects: [],
    });
    expect(model.playing).toBe(true);
    expect(model.transportEpoch).toBe(3);
    expect(model.timelineFps).toBe(24);
    expect(model.activeObjects).toEqual([]);
  });

  test("previewReadModelFromSource derives active objects and fps", () => {
    const clip: ClipNode = {
      properties: new Map<string, unknown>([
        ["path", "blob:video"],
        ["name", "clip.mp4"],
        ["objectType", "video"],
        ["durationFrames", 30],
      ]),
    };
    const project: Project = {
      info: { fps: 30 },
      tracks: [
        {
          items: [clip],
          properties: createDefaultTrackProperties(),
        },
      ],
    };
    const source = {
      project,
      playheadFrame: 0,
      playing: false,
      transportEpoch: 1,
    };
    const model = previewReadModelFromSource(source);
    expect(model.timelineFps).toBe(30);
    expect(model.transportEpoch).toBe(1);
    expect(model.activeObjects).toHaveLength(1);
    expect(model.activeObjects[0]?.path).toBe("blob:video");

    source.playing = true;
    source.transportEpoch = 2;
    expect(model.playing).toBe(true);
    expect(model.transportEpoch).toBe(2);
  });
});
