<script module>
  import { defineMeta } from "@storybook/addon-svelte-csf";
  import PreviewPane from "./PreviewPane.svelte";
  import PreviewTransport from "./PreviewTransport.svelte";
  import { staticPreviewReadModel } from "#lib/editor/preview-model.js";
  import {
    COMPOSITION_HEIGHT,
    COMPOSITION_WIDTH,
  } from "#lib/editor/composition.js";
  import { createDefaultTrackProperties } from "#lib/editor/properties.js";
  import type { ActiveSceneObject } from "#lib/editor/render/index.js";

  const { Story } = defineMeta({
    title: "Editor/PreviewPane",
    component: PreviewPane,
  });

  const textObject: ActiveSceneObject = {
    trackIndex: 0,
    itemIndex: 0,
    objectType: "text",
    path: "",
    text: "Storybook",
    mediaTimeSeconds: 0,
    localFrame: 0,
    durationFrames: 90,
    transform: {
      x: COMPOSITION_WIDTH / 2,
      y: COMPOSITION_HEIGHT / 2,
      width: 320,
      height: 80,
      opacity: 1,
      rotation: 0,
      anchor: "middle-center",
      left: COMPOSITION_WIDTH / 2 - 160,
      top: COMPOSITION_HEIGHT / 2 - 40,
      originX: 0.5,
      originY: 0.5,
    },
    trackProperties: createDefaultTrackProperties(),
    objectProperties: {},
    clipStartPlayhead: 0,
    clipEndPlayhead: 180,
    drawable: true,
  };
</script>

<script lang="ts">
  const idleModel = staticPreviewReadModel({
    playing: false,
    transportEpoch: 0,
    timelineFps: 30,
    activeObjects: [textObject],
  });
</script>

<Story name="TextObject">
  <div style="height: 28rem; display: flex; flex-direction: column;">
    <PreviewPane model={idleModel}>
      {#snippet transport()}
        <PreviewTransport
          playing={false}
          seekFrame={0}
          maxFrame={180}
          seekStep={1}
          transportLabel="Play"
          frameLabel={0}
          onTogglePlay={() => {}}
          onSeek={() => {}}
        />
      {/snippet}
    </PreviewPane>
  </div>
</Story>

<Story name="Empty">
  <div style="height: 20rem; display: flex; flex-direction: column;">
    <PreviewPane model={staticPreviewReadModel({})} />
  </div>
</Story>
