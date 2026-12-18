export interface SpacerInput {
  viewportHeight: number;
  userMessageHeight: number;
  replyHeight: number;
}

export function spacerHeight(input: SpacerInput): number {
  const { viewportHeight, userMessageHeight, replyHeight } = input;
  const remaining = viewportHeight - userMessageHeight - replyHeight;
  return Number.isFinite(remaining) && remaining > 0 ? Math.round(remaining) : 0;
}

export interface ScrollGeometry {
  scrollTop: number;
  clientHeight: number;
  scrollHeight: number;
}

export function isAtLatest(geometry: ScrollGeometry, threshold = 48): boolean {
  const distance = geometry.scrollHeight - geometry.clientHeight - geometry.scrollTop;
  return distance <= threshold;
}

export interface PushUpTargetInput {
  scrollerTop: number;
  messageTop: number;
  scrollTop: number;
  paddingTop?: number;
}

export function pushUpTarget(input: PushUpTargetInput): number {
  const offset = input.messageTop - input.scrollerTop - (input.paddingTop ?? 0);
  const target = input.scrollTop + offset;
  return target > 0 ? Math.round(target) : 0;
}

export function compensateForResize(
  scrollTop: number,
  previousContentHeight: number,
  nextContentHeight: number,
): number {
  const delta = nextContentHeight - previousContentHeight;
  const next = scrollTop + (delta > 0 ? 0 : delta);
  return next > 0 ? Math.round(next) : 0;
}

export function shrinkSpacer(
  previousSpacer: number,
  previousReplyHeight: number,
  nextReplyHeight: number,
): number {
  const growth = nextReplyHeight - previousReplyHeight;
  const next = previousSpacer - (growth > 0 ? growth : 0);
  return next > 0 ? Math.round(next) : 0;
}
