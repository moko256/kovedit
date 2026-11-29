import { PLAYHEAD_FPS } from "./fps";

export type TransportHost = {
  get playheadFrame(): number;
  setPlayheadFrame(frame: number): void;
  get playing(): boolean;
  setPlaying(playing: boolean): void;
  bumpTransportEpoch(): void;
  maxPlayheadFrames(): number;
};

export class TransportClock {
  #host: TransportHost;
  #timer: ReturnType<typeof setInterval> | null = null;
  #playOriginMs = 0;
  #playOriginFrame = 0;

  constructor(host: TransportHost) {
    this.#host = host;
  }

  seek = (playheadFrame: number): void => {
    const max = this.#host.maxPlayheadFrames();
    const next = Math.max(0, Math.floor(playheadFrame));
    this.#host.setPlayheadFrame(max > 0 ? Math.min(next, max) : 0);
    if (this.#host.playing) {
      this.#playOriginMs = performance.now();
      this.#playOriginFrame = this.#host.playheadFrame;
      this.#host.bumpTransportEpoch();
    }
  };

  nudgePlayhead = (deltaFrames: number): void => {
    this.seek(this.#host.playheadFrame + deltaFrames);
  };

  play = (): void => {
    const max = this.#host.maxPlayheadFrames();
    if (max <= 0) {
      return;
    }
    if (this.#host.playheadFrame >= max) {
      this.#host.setPlayheadFrame(0);
    }
    this.#host.setPlaying(true);
    this.#host.bumpTransportEpoch();
    this.#startTimer();
  };

  stop = (): void => {
    this.#host.setPlaying(false);
    this.#clearTimer();
  };

  togglePlay = (): void => {
    if (this.#host.playing) {
      this.stop();
      return;
    }
    this.play();
  };

  clampToMax = (): void => {
    const max = this.#host.maxPlayheadFrames();
    if (this.#host.playheadFrame > max) {
      this.#host.setPlayheadFrame(max);
    }
  };

  #startTimer = (): void => {
    this.#clearTimer();
    this.#playOriginMs = performance.now();
    this.#playOriginFrame = this.#host.playheadFrame;
    this.#timer = setInterval(() => {
      this.#tick();
    }, 1000 / PLAYHEAD_FPS);
  };

  #clearTimer = (): void => {
    if (this.#timer === null) {
      return;
    }
    clearInterval(this.#timer);
    this.#timer = null;
  };

  #tick = (): void => {
    if (!this.#host.playing) {
      return;
    }
    const max = this.#host.maxPlayheadFrames();
    if (max <= 0) {
      this.stop();
      return;
    }
    const elapsedSeconds = (performance.now() - this.#playOriginMs) / 1000;
    const next =
      this.#playOriginFrame + Math.floor(elapsedSeconds * PLAYHEAD_FPS);
    if (next >= max) {
      this.#host.setPlayheadFrame(max);
      this.stop();
      return;
    }
    this.#host.setPlayheadFrame(next);
  };
}
