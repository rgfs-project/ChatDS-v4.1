import { describe, expect, it } from "vitest";
import {
  compensateForResize,
  isAtLatest,
  pushUpTarget,
  shrinkSpacer,
  spacerHeight,
} from "~/lib/scroll";

describe("push-up scroll model", () => {
  it("fills the viewport below a short conversation", () => {
    expect(spacerHeight({ viewportHeight: 800, userMessageHeight: 0, replyHeight: 0 })).toBe(800);
  });

  it("leaves exactly the viewport filled once a message is pinned to the top", () => {
    const viewport = 800;
    const userMessageHeight = 120;
    expect(spacerHeight({ viewportHeight: viewport, userMessageHeight, replyHeight: 0 })).toBe(680);
  });

  it("never returns a negative spacer", () => {
    expect(spacerHeight({ viewportHeight: 400, userMessageHeight: 500, replyHeight: 300 })).toBe(0);
  });

  it("keeps the transcript height constant while the reply grows", () => {
    const viewport = 800;
    const userMessageHeight = 120;
    let spacer = spacerHeight({ viewportHeight: viewport, userMessageHeight, replyHeight: 0 });
    let replyHeight = 0;

    for (const growth of [40, 120, 260]) {
      spacer = shrinkSpacer(spacer, replyHeight, replyHeight + growth);
      replyHeight += growth;
      expect(userMessageHeight + replyHeight + spacer).toBe(viewport);
    }
  });

  it("stops shrinking the spacer once the reply is taller than the viewport", () => {
    const spacer = shrinkSpacer(0, 0, 200);
    expect(spacer).toBe(0);
  });

  it("computes the scroll offset that puts a message at the top", () => {
    const target = pushUpTarget({
      scrollerTop: 100,
      messageTop: 420,
      scrollTop: 0,
      paddingTop: 24,
    });
    expect(target).toBe(296);
  });

  it("clamps the scroll offset at zero", () => {
    const target = pushUpTarget({ scrollerTop: 400, messageTop: 100, scrollTop: 0 });
    expect(target).toBe(0);
  });

  it("treats a viewport within the threshold of the end as at latest", () => {
    expect(isAtLatest({ scrollTop: 500, clientHeight: 400, scrollHeight: 900 })).toBe(true);
    expect(isAtLatest({ scrollTop: 300, clientHeight: 400, scrollHeight: 900 })).toBe(false);
  });

  it("compensates for content that grows above the viewport", () => {
    expect(compensateForResize(200, 1000, 1240)).toBe(200);
    expect(compensateForResize(200, 1000, 880)).toBe(80);
  });
});
