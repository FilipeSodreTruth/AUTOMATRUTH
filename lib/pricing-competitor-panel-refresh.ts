type EventTargetLike = Pick<EventTarget, "addEventListener" | "removeEventListener">;

type SubscribeOptions = {
  windowTarget: EventTargetLike;
  documentTarget: EventTargetLike;
  getVisibilityState: () => string;
  onReturn: () => void | Promise<void>;
};

export function subscribeToCompetitorWorkflowReturn({
  windowTarget,
  documentTarget,
  getVisibilityState,
  onReturn
}: SubscribeOptions) {
  let inFlight = false;

  const refresh = () => {
    if (getVisibilityState() !== "visible" || inFlight) return;
    inFlight = true;
    Promise.resolve(onReturn()).finally(() => {
      inFlight = false;
    });
  };

  windowTarget.addEventListener("focus", refresh);
  documentTarget.addEventListener("visibilitychange", refresh);

  return () => {
    windowTarget.removeEventListener("focus", refresh);
    documentTarget.removeEventListener("visibilitychange", refresh);
  };
}
