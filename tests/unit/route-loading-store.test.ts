import { beforeEach, describe, expect, it, vi } from "vitest";

describe("route loading store", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("counts mounted loading boundaries and notifies listeners", async () => {
    const store = await import("@/lib/navigation/route-loading-store");
    const listener = vi.fn();
    const unsubscribe = store.subscribeRouteLoading(listener);

    const doneA = store.beginRouteLoading();
    const doneB = store.beginRouteLoading();
    expect(store.getRouteLoadingCount()).toBe(2);

    doneA();
    expect(store.getRouteLoadingCount()).toBe(1);
    doneB();
    expect(store.getRouteLoadingCount()).toBe(0);
    expect(listener).toHaveBeenCalledTimes(4);

    unsubscribe();
    store.beginRouteLoading();
    expect(listener).toHaveBeenCalledTimes(4);
  });

  it("ignores a second call to the same done callback", async () => {
    const store = await import("@/lib/navigation/route-loading-store");
    const done = store.beginRouteLoading();
    store.beginRouteLoading();
    done();
    done();
    expect(store.getRouteLoadingCount()).toBe(1);
  });
});
