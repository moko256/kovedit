import { afterEach, describe, expect, test, vi } from "vitest";
import { TransportClock, type TransportHost } from "./transport";

function createHost(max = 120): TransportHost & {
  state: {
    playheadFrame: number;
    playing: boolean;
    transportEpoch: number;
  };
} {
  const state = {
    playheadFrame: 0,
    playing: false,
    transportEpoch: 0,
  };
  return {
    state,
    get playheadFrame() {
      return state.playheadFrame;
    },
    setPlayheadFrame(frame) {
      state.playheadFrame = frame;
    },
    get playing() {
      return state.playing;
    },
    setPlaying(playing) {
      state.playing = playing;
    },
    bumpTransportEpoch() {
      state.transportEpoch += 1;
    },
    maxPlayheadFrames() {
      return max;
    },
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("TransportClock", () => {
  test("seek clamps to max and ignores negative frames", () => {
    const host = createHost(60);
    const clock = new TransportClock(host);
    clock.seek(999);
    expect(host.state.playheadFrame).toBe(60);
    clock.seek(-4);
    expect(host.state.playheadFrame).toBe(0);
  });

  test("nudgePlayhead steps relative to the current playhead", () => {
    const host = createHost(120);
    const clock = new TransportClock(host);
    clock.seek(80);
    clock.nudgePlayhead(-1);
    expect(host.state.playheadFrame).toBe(79);
    clock.nudgePlayhead(1);
    expect(host.state.playheadFrame).toBe(80);
  });

  test("togglePlay starts and stops without mutating document host fields", () => {
    vi.useFakeTimers();
    vi.spyOn(performance, "now").mockReturnValue(0);
    const host = createHost(60);
    const clock = new TransportClock(host);

    clock.togglePlay();
    expect(host.state.playing).toBe(true);
    expect(host.state.transportEpoch).toBe(1);
    clock.togglePlay();
    expect(host.state.playing).toBe(false);
  });

  test("seek while playing resets the play origin via epoch bump", () => {
    vi.useFakeTimers();
    const now = vi.spyOn(performance, "now");
    now.mockReturnValue(0);
    const host = createHost(120);
    const clock = new TransportClock(host);

    clock.play();
    const epoch = host.state.transportEpoch;
    now.mockReturnValue(1000);
    clock.seek(40);
    expect(host.state.playheadFrame).toBe(40);
    expect(host.state.transportEpoch).toBe(epoch + 1);
    expect(host.state.playing).toBe(true);
  });

  test("clampToMax only adjusts playhead when past the end", () => {
    const host = createHost(30);
    const clock = new TransportClock(host);
    host.state.playheadFrame = 20;
    clock.clampToMax();
    expect(host.state.playheadFrame).toBe(20);
    host.state.playheadFrame = 50;
    clock.clampToMax();
    expect(host.state.playheadFrame).toBe(30);
  });

  test("play is a no-op when the timeline has no frames", () => {
    const host = createHost(0);
    const clock = new TransportClock(host);
    clock.play();
    expect(host.state.playing).toBe(false);
    expect(host.state.transportEpoch).toBe(0);
  });
});
