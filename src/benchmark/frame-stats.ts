/* Collects per-frame numbers during the fly-through and sums them up. */

export interface FrameSample {
  /** Time since the previous frame started. */
  frameMilliseconds: number;
  /** Our own work this frame on the main thread: model sync, chunk building, animation. */
  workMilliseconds: number;
  /** Handing the frame to the GPU (and, with a software renderer, drawing it). */
  renderMilliseconds: number;
  drawCalls: number;
  triangles: number;
}

export interface FrameSummary {
  frames: number;
  averageFps: number;
  averageFrameMilliseconds: number;
  /** 95% of frames were at least this quick. */
  p95FrameMilliseconds: number;
  longestFrameMilliseconds: number;
  longestWorkMilliseconds: number;
  longestRenderMilliseconds: number;
  /** Frames whose own work took longer than one 60 fps frame. */
  framesOverBudget: number;
  averageDrawCalls: number;
  maxDrawCalls: number;
  maxTriangles: number;
}

/** One 60 fps frame. */
export const FRAME_BUDGET_MS = 1000 / 60;

export class FrameStats {
  private readonly samples: FrameSample[] = [];

  record(sample: FrameSample): void {
    this.samples.push(sample);
  }

  get count(): number {
    return this.samples.length;
  }

  summary(): FrameSummary {
    const frames = this.samples.length;
    if (!frames) {
      return { frames: 0, averageFps: 0, averageFrameMilliseconds: 0, p95FrameMilliseconds: 0, longestFrameMilliseconds: 0, longestWorkMilliseconds: 0, longestRenderMilliseconds: 0, framesOverBudget: 0, averageDrawCalls: 0, maxDrawCalls: 0, maxTriangles: 0 };
    }
    const frameTimes = this.samples.map((sample) => sample.frameMilliseconds).sort((first, second) => first - second);
    const total = frameTimes.reduce((sum, time) => sum + time, 0);
    const averageFrame = total / frames;
    return {
      frames,
      averageFps: averageFrame > 0 ? 1000 / averageFrame : 0,
      averageFrameMilliseconds: averageFrame,
      p95FrameMilliseconds: frameTimes[Math.min(frames - 1, Math.floor(frames * 0.95))] ?? 0,
      longestFrameMilliseconds: frameTimes[frames - 1] ?? 0,
      longestWorkMilliseconds: Math.max(...this.samples.map((sample) => sample.workMilliseconds)),
      longestRenderMilliseconds: Math.max(...this.samples.map((sample) => sample.renderMilliseconds)),
      framesOverBudget: this.samples.filter((sample) => sample.workMilliseconds > FRAME_BUDGET_MS).length,
      averageDrawCalls: this.samples.reduce((sum, sample) => sum + sample.drawCalls, 0) / frames,
      maxDrawCalls: Math.max(...this.samples.map((sample) => sample.drawCalls)),
      maxTriangles: Math.max(...this.samples.map((sample) => sample.triangles)),
    };
  }
}
