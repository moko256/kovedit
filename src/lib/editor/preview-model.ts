import { projectFps } from "./fps";
import {
  activeObjectsAtPlayhead,
  type ActiveSceneObject,
} from "./render/scene";
import type { Project } from "./types";

export type PreviewReadModel = {
  readonly playing: boolean;
  readonly transportEpoch: number;
  readonly timelineFps: number;
  readonly activeObjects: readonly ActiveSceneObject[];
};

export type PreviewReadModelSource = {
  project: Project;
  playheadFrame: number;
  playing: boolean;
  transportEpoch: number;
};

export function previewReadModelFromSource(
  source: PreviewReadModelSource,
): PreviewReadModel {
  return {
    get playing() {
      return source.playing;
    },
    get transportEpoch() {
      return source.transportEpoch;
    },
    get timelineFps() {
      return projectFps(source.project.info);
    },
    get activeObjects() {
      return activeObjectsAtPlayhead(source.project, source.playheadFrame);
    },
  };
}

export function staticPreviewReadModel(input: {
  playing?: boolean;
  transportEpoch?: number;
  timelineFps?: number;
  activeObjects?: readonly ActiveSceneObject[];
}): PreviewReadModel {
  const playing = input.playing ?? false;
  const transportEpoch = input.transportEpoch ?? 0;
  const timelineFps = input.timelineFps ?? 30;
  const activeObjects = input.activeObjects ?? [];
  return {
    get playing() {
      return playing;
    },
    get transportEpoch() {
      return transportEpoch;
    },
    get timelineFps() {
      return timelineFps;
    },
    get activeObjects() {
      return activeObjects;
    },
  };
}
