import { projectFps, timelineFramesToPlayhead } from "./fps";
import { cloneTrackItems, trackItemsEqual, type HistoryEntry } from "./history";
import { DocumentHistory } from "./document-history";
import { durationFramesForFile } from "./media";
import type { MainStore } from "./MainStore.svelte";
import { maxPlayheadFrames } from "./playhead";
import { exportProjectToMp4, registerMediaAsset } from "./render/index.js";
import {
  moveObjectPropertyKeyframe,
  moveObjectPropertyKeyframeAtIndex,
  moveTrackPropertyKeyframe,
  moveTrackPropertyKeyframeAtIndex,
  setObjectPropertyAnimationEnabled,
  setObjectPropertyInterpolation,
  setObjectPropertyValue,
  setTrackPropertyAnimationEnabled,
  setTrackPropertyInterpolation,
  setTrackPropertyValue,
  type PropertyMutationHost,
} from "./main-action-properties";
import {
  clonePropertyLayer,
  propertyLayersEqual,
  type ChannelValueMap,
  type Interpolation,
  type PropertyChannelId,
  type PropertyLayer,
} from "./properties";
import { TransportClock, type TransportHost } from "./transport";
import {
  insertClipAtFrame,
  itemStartFrame,
  moveClipToFrame,
} from "./track-layout";
import {
  clipDurationFrames,
  clipPlaybackRate,
  clipTextContent,
  cloneClipProperties,
  cloneTrackProperties,
  createMediaClip,
  createTextClip,
  createTrack,
  isClipNode,
  setClipPlaybackRate,
  setClipTextContent,
  type ClipNode,
  type ClipSelection,
  type EditorSelection,
  type Track,
  type TrackItem,
} from "./types";

type PendingClipDrag = {
  trackIndex: number;
  clip: ClipNode;
  before: TrackItem[];
};

type PendingKeyframeDrag = {
  selection: EditorSelection;
  clip: ClipNode | null;
  clipPropertiesBefore: Map<string, unknown> | undefined;
  trackPropertiesBefore: PropertyLayer | undefined;
  itemsBefore: TrackItem[];
};

function transportHostFromStore(store: MainStore): TransportHost {
  return {
    get playheadFrame() {
      return store.playheadFrame;
    },
    setPlayheadFrame(frame) {
      store.playheadFrame = frame;
    },
    get playing() {
      return store.playing;
    },
    setPlaying(playing) {
      store.playing = playing;
    },
    bumpTransportEpoch() {
      store.transportEpoch += 1;
    },
    maxPlayheadFrames() {
      return maxPlayheadFrames(store.project);
    },
  };
}

export class MainAction {
  #store: MainStore;
  #transport: TransportClock;
  #history: DocumentHistory;
  #pendingClipDrag: PendingClipDrag | null = null;
  #pendingKeyframeDrag: PendingKeyframeDrag | null = null;
  #exporting = false;

  constructor(store: MainStore) {
    this.#store = store;
    this.#transport = new TransportClock(transportHostFromStore(store));
    this.#history = new DocumentHistory({
      getProject: () => this.#store.project,
      setProject: (project) => {
        this.#store.project = project;
      },
      setSelection: (selection) => {
        this.#store.selection = selection;
      },
      onAfterApply: () => {
        this.#transport.clampToMax();
      },
    });
  }

  #propertyHost = (): PropertyMutationHost => ({
    store: this.#store,
    isKeyframeDragPending: () => this.#pendingKeyframeDrag !== null,
    pushHistory: (entry) => this.#pushHistory(entry),
  });

  get exporting(): boolean {
    return this.#exporting;
  }

  get history(): DocumentHistory {
    return this.#history;
  }

  selectClip = (selection: Omit<ClipSelection, "type"> | null): void => {
    if (!selection) {
      this.#store.selection = null;
      return;
    }
    this.#store.selection = { type: "clip", ...selection };
  };

  selectTrack = (trackIndex: number): void => {
    this.#store.selection = { type: "track", trackIndex };
  };

  ensureTrack = (): void => {
    if (this.#store.project.tracks.length > 0) {
      return;
    }
    this.#store.project = {
      ...this.#store.project,
      tracks: [createTrack()],
    };
  };

  ensureVideoTrack = (): void => {
    this.ensureTrack();
  };

  dropVideoFile = async (
    file: File,
    trackIndex: number,
    frame: number,
  ): Promise<void> => {
    await this.dropMediaFile(file, "video", trackIndex, frame);
  };

  dropAudioFile = async (
    file: File,
    trackIndex: number,
    frame: number,
  ): Promise<void> => {
    await this.dropMediaFile(file, "audio", trackIndex, frame);
  };

  dropMediaFile = async (
    file: File,
    objectType: "video" | "audio",
    trackIndex: number,
    frame: number,
  ): Promise<void> => {
    this.ensureTrack();
    const project = this.#store.project;
    const tracks = [...project.tracks];
    let index = trackIndex;
    if (index < 0 || index >= tracks.length) {
      index = 0;
    }
    const track = tracks[index];
    if (!track) {
      return;
    }

    const sourceDurationFrames = await durationFramesForFile(
      file,
      project.info,
    );
    const path = URL.createObjectURL(file);
    registerMediaAsset(path, file);
    const clip = createMediaClip({
      objectType,
      path,
      name: file.name,
      sourceDurationFrames,
    });

    this.#commitInsertedClip(tracks, index, track, clip, frame);
  };

  exportProject = async (): Promise<void> => {
    if (this.#exporting) {
      return;
    }
    this.#exporting = true;
    try {
      await exportProjectToMp4({
        project: this.#store.project,
        download: true,
      });
    } finally {
      this.#exporting = false;
    }
  };

  insertTextObject = (trackIndex: number, frame: number): void => {
    this.ensureTrack();
    const project = this.#store.project;
    const tracks = [...project.tracks];
    let index = trackIndex;
    if (index < 0 || index >= tracks.length) {
      index = 0;
    }
    const track = tracks[index];
    if (!track) {
      return;
    }
    const clip = createTextClip();
    this.#commitInsertedClip(tracks, index, track, clip, frame);
  };

  beginClipDrag = (trackIndex: number, itemIndex: number): void => {
    const project = this.#store.project;
    if (trackIndex < 0 || trackIndex >= project.tracks.length) {
      return;
    }
    const track = project.tracks[trackIndex];
    if (!track) {
      return;
    }
    if (itemIndex < 0 || itemIndex >= track.items.length) {
      return;
    }
    const clip = track.items[itemIndex];
    if (!isClipNode(clip)) {
      return;
    }
    this.#pendingClipDrag = {
      trackIndex,
      clip,
      before: cloneTrackItems(track.items),
    };
  };

  moveClip = (
    trackIndex: number,
    itemIndex: number,
    newStartFrame: number,
  ): void => {
    const project = this.#store.project;
    if (trackIndex < 0 || trackIndex >= project.tracks.length) {
      return;
    }
    const track = project.tracks[trackIndex];
    if (!track) {
      return;
    }
    if (itemIndex < 0 || itemIndex >= track.items.length) {
      return;
    }

    const clip = track.items[itemIndex];
    const items = moveClipToFrame(
      track.items,
      itemIndex,
      Math.max(0, newStartFrame),
    );
    if (items === track.items) {
      return;
    }
    const tracks = [...project.tracks];
    tracks[trackIndex] = {
      items,
      properties: clonePropertyLayer(track.properties),
    };
    this.#store.project = { ...project, tracks };

    const nextIndex = items.indexOf(clip);
    if (nextIndex >= 0) {
      this.#store.selection = {
        type: "clip",
        trackIndex,
        itemIndex: nextIndex,
      };
    }
  };

  endClipDrag = (): void => {
    const pending = this.#pendingClipDrag;
    this.#pendingClipDrag = null;
    if (!pending) {
      return;
    }
    const project = this.#store.project;
    const track = project.tracks[pending.trackIndex];
    if (!track) {
      return;
    }
    const after = cloneTrackItems(track.items);
    if (trackItemsEqual(pending.before, after)) {
      return;
    }
    const itemIndex = after.indexOf(pending.clip);
    if (itemIndex < 0) {
      return;
    }
    this.#pushHistory({
      identity: {
        trackIndex: pending.trackIndex,
        itemIndex,
        clip: pending.clip,
      },
      before: pending.before,
      after,
    });
  };

  setPlaybackRate = (rate: number): void => {
    if (this.#pendingClipDrag) {
      return;
    }
    const selection = this.#store.selection;
    if (!selection || selection.type !== "clip") {
      return;
    }
    const project = this.#store.project;
    const track = project.tracks[selection.trackIndex];
    if (!track) {
      return;
    }
    const item = track.items[selection.itemIndex];
    if (!item || !isClipNode(item)) {
      return;
    }
    const beforeRate = clipPlaybackRate(item);
    const beforeDuration = clipDurationFrames(item);
    const before = cloneTrackItems(track.items);
    const clipPropertiesBefore = cloneClipProperties(item);
    setClipPlaybackRate(item, rate);
    if (
      clipPlaybackRate(item) === beforeRate &&
      clipDurationFrames(item) === beforeDuration
    ) {
      return;
    }
    const tracks = [...project.tracks];
    tracks[selection.trackIndex] = {
      items: [...track.items],
      properties: clonePropertyLayer(track.properties),
    };
    this.#store.project = { ...project, tracks };
    this.#pushHistory({
      identity: {
        trackIndex: selection.trackIndex,
        itemIndex: selection.itemIndex,
        clip: item,
      },
      before,
      after: cloneTrackItems(tracks[selection.trackIndex].items),
      clipPropertiesBefore,
      clipPropertiesAfter: cloneClipProperties(item),
    });
    this.#transport.clampToMax();
  };

  setTextContent = (text: string): void => {
    if (this.#pendingClipDrag) {
      return;
    }
    const selection = this.#store.selection;
    if (!selection || selection.type !== "clip") {
      return;
    }
    const project = this.#store.project;
    const track = project.tracks[selection.trackIndex];
    if (!track) {
      return;
    }
    const item = track.items[selection.itemIndex];
    if (!item || !isClipNode(item)) {
      return;
    }
    const beforeText = clipTextContent(item);
    const before = cloneTrackItems(track.items);
    const clipPropertiesBefore = cloneClipProperties(item);
    setClipTextContent(item, text);
    if (clipTextContent(item) === beforeText) {
      return;
    }
    const tracks = [...project.tracks];
    tracks[selection.trackIndex] = {
      items: [...track.items],
      properties: clonePropertyLayer(track.properties),
    };
    this.#store.project = { ...project, tracks };
    this.#pushHistory({
      identity: {
        trackIndex: selection.trackIndex,
        itemIndex: selection.itemIndex,
        clip: item,
      },
      before,
      after: cloneTrackItems(tracks[selection.trackIndex].items),
      clipPropertiesBefore,
      clipPropertiesAfter: cloneClipProperties(item),
    });
  };

  setPropertyValue = <K extends PropertyChannelId>(
    id: K,
    value: ChannelValueMap[K],
    frame: number,
  ): void => {
    if (this.#pendingClipDrag) {
      return;
    }
    const selection = this.#store.selection;
    if (!selection) {
      return;
    }
    if (selection.type === "track") {
      setTrackPropertyValue(this.#propertyHost(), selection, id, value, frame);
      return;
    }
    setObjectPropertyValue(this.#propertyHost(), selection, id, value, frame);
  };

  setPropertyInterpolation = (
    id: PropertyChannelId,
    interpolation: Interpolation,
  ): void => {
    if (this.#pendingClipDrag) {
      return;
    }
    const selection = this.#store.selection;
    if (!selection) {
      return;
    }
    if (selection.type === "track") {
      setTrackPropertyInterpolation(
        this.#propertyHost(),
        selection,
        id,
        interpolation,
      );
      return;
    }
    setObjectPropertyInterpolation(
      this.#propertyHost(),
      selection,
      id,
      interpolation,
    );
  };

  setPropertyAnimationEnabled = (
    id: PropertyChannelId,
    enabled: boolean,
    durationFrames?: number,
  ): void => {
    if (this.#pendingClipDrag) {
      return;
    }
    const selection = this.#store.selection;
    if (!selection) {
      return;
    }
    if (selection.type === "track") {
      setTrackPropertyAnimationEnabled(
        this.#propertyHost(),
        selection,
        id,
        enabled,
        durationFrames,
      );
      return;
    }
    setObjectPropertyAnimationEnabled(
      this.#propertyHost(),
      selection,
      id,
      enabled,
      durationFrames,
    );
  };

  movePropertyKeyframe = (
    id: PropertyChannelId,
    fromFrame: number,
    toFrame: number,
  ): void => {
    if (this.#pendingClipDrag) {
      return;
    }
    const selection = this.#store.selection;
    if (!selection) {
      return;
    }
    if (selection.type === "track") {
      moveTrackPropertyKeyframe(
        this.#propertyHost(),
        selection,
        id,
        fromFrame,
        toFrame,
      );
      return;
    }
    moveObjectPropertyKeyframe(
      this.#propertyHost(),
      selection,
      id,
      fromFrame,
      toFrame,
    );
  };

  movePropertyKeyframeAtIndex = (
    id: PropertyChannelId,
    index: number,
    toFrame: number,
  ): void => {
    if (this.#pendingClipDrag) {
      return;
    }
    const selection = this.#store.selection;
    if (!selection) {
      return;
    }
    if (selection.type === "track") {
      moveTrackPropertyKeyframeAtIndex(
        this.#propertyHost(),
        selection,
        id,
        index,
        toFrame,
      );
      return;
    }
    moveObjectPropertyKeyframeAtIndex(
      this.#propertyHost(),
      selection,
      id,
      index,
      toFrame,
    );
  };

  beginKeyframeDrag = (): void => {
    if (this.#pendingClipDrag || this.#pendingKeyframeDrag) {
      return;
    }
    const selection = this.#store.selection;
    if (!selection) {
      return;
    }
    const track = this.#store.project.tracks[selection.trackIndex];
    if (!track) {
      return;
    }
    if (selection.type === "track") {
      this.#pendingKeyframeDrag = {
        selection,
        clip: null,
        clipPropertiesBefore: undefined,
        trackPropertiesBefore: cloneTrackProperties(track),
        itemsBefore: cloneTrackItems(track.items),
      };
      return;
    }
    const item = track.items[selection.itemIndex];
    if (!item || !isClipNode(item)) {
      return;
    }
    this.#pendingKeyframeDrag = {
      selection,
      clip: item,
      clipPropertiesBefore: cloneClipProperties(item),
      trackPropertiesBefore: undefined,
      itemsBefore: cloneTrackItems(track.items),
    };
  };

  endKeyframeDrag = (): void => {
    const pending = this.#pendingKeyframeDrag;
    this.#pendingKeyframeDrag = null;
    if (!pending) {
      return;
    }
    const project = this.#store.project;
    const track = project.tracks[pending.selection.trackIndex];
    if (!track) {
      return;
    }
    if (pending.selection.type === "track") {
      if (
        pending.trackPropertiesBefore &&
        propertyLayersEqual(pending.trackPropertiesBefore, track.properties)
      ) {
        return;
      }
      this.#pushHistory({
        identity: {
          trackIndex: pending.selection.trackIndex,
          itemIndex: -1,
          clip: null,
        },
        before: pending.itemsBefore,
        after: cloneTrackItems(track.items),
        trackPropertiesBefore: pending.trackPropertiesBefore,
        trackPropertiesAfter: clonePropertyLayer(track.properties),
      });
      return;
    }
    if (!pending.clip || !pending.clipPropertiesBefore) {
      return;
    }
    const afterProps = cloneClipProperties(pending.clip);
    if (
      JSON.stringify([...pending.clipPropertiesBefore.entries()]) ===
      JSON.stringify([...afterProps.entries()])
    ) {
      return;
    }
    const itemIndex = track.items.indexOf(pending.clip);
    this.#pushHistory({
      identity: {
        trackIndex: pending.selection.trackIndex,
        itemIndex,
        clip: pending.clip,
      },
      before: pending.itemsBefore,
      after: cloneTrackItems(track.items),
      clipPropertiesBefore: pending.clipPropertiesBefore,
      clipPropertiesAfter: afterProps,
    });
  };

  undo = (): void => {
    if (this.#pendingClipDrag) {
      return;
    }
    this.#history.undo();
  };

  redo = (): void => {
    if (this.#pendingClipDrag) {
      return;
    }
    this.#history.redo();
  };

  seek = (playheadFrame: number): void => {
    this.#transport.seek(playheadFrame);
  };

  nudgePlayhead = (deltaFrames: number): void => {
    this.#transport.nudgePlayhead(deltaFrames);
  };

  play = (): void => {
    this.#transport.play();
  };

  stop = (): void => {
    this.#transport.stop();
  };

  togglePlay = (): void => {
    this.#transport.togglePlay();
  };

  #commitInsertedClip = (
    tracks: Track[],
    index: number,
    track: Track,
    clip: ClipNode,
    frame: number,
  ): void => {
    const items = insertClipAtFrame(track.items, clip, frame);
    if (items === null) {
      return;
    }
    const project = this.#store.project;
    tracks[index] = {
      items,
      properties: clonePropertyLayer(track.properties),
    };
    this.#store.project = { ...project, tracks };

    const itemIndex = items.indexOf(clip);
    if (itemIndex >= 0) {
      this.#store.selection = { type: "clip", trackIndex: index, itemIndex };
      const startFrame = itemStartFrame(items, itemIndex);
      this.#transport.seek(
        timelineFramesToPlayhead(startFrame, projectFps(project.info)),
      );
    }
  };

  #pushHistory = (entry: HistoryEntry): void => {
    this.#history.push(entry);
  };
}

export type { EditorSelection };
