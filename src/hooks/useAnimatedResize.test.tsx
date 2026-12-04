import { render } from "@testing-library/react";
import { useRef } from "react";
import { useAnimatedResize } from "./useAnimatedResize";

// jsdom has no layout or Web Animations: the box reports the size in its
// data-w/data-h attributes, and animate() is a stub we can inspect.
const Box = ({ showId, w, h = 100 }: { showId: string; w: number; h?: number }) => {
  const ref = useRef<HTMLDivElement>(null);
  useAnimatedResize(ref, showId);
  return <div ref={ref} data-testid="box" data-w={w} data-h={h} style={{ minWidth: "300px" }} />;
};

describe("useAnimatedResize", () => {
  let animate: ReturnType<typeof vi.fn>;
  let animation: { pause: () => void; play: () => void; cancel: () => void; playState: string; onfinish: (() => void) | null };

  beforeEach(() => {
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      const el = this as HTMLElement;
      const width = Number(el.dataset.w ?? 0);
      const height = Number(el.dataset.h ?? 0);
      return { width, height, top: 0, left: 0, right: width, bottom: height, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
    });
    animation = { pause: vi.fn(), play: vi.fn(), cancel: vi.fn(), playState: "paused", onfinish: null };
    animate = vi.fn(() => animation);
    (Element.prototype as unknown as { animate: unknown }).animate = animate;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    delete (Element.prototype as unknown as { animate?: unknown }).animate;
  });

  it("doesn't animate the first render", () => {
    render(<Box showId="a" w={200} />);
    expect(animate).not.toHaveBeenCalled();
  });

  it("animates from the old size to the new one when the key changes", () => {
    const { rerender, getByTestId } = render(<Box showId="a" w={200} h={100} />);
    rerender(<Box showId="b" w={500} h={300} />);
    expect(animate).toHaveBeenCalledTimes(1);
    const [frames] = animate.mock.calls[0];
    expect(frames[0]).toMatchObject({ width: "200px", height: "100px" });
    expect(frames[1]).toMatchObject({ width: "500px", height: "300px" });

    // Its own min-width is lifted while animating, then restored.
    const box = getByTestId("box");
    expect(box.style.minWidth).toBe("0px");
    expect(box).toHaveClass("is-resizing");
    animation.onfinish?.();
    expect(box.style.minWidth).toBe("300px");
    expect(box).not.toHaveClass("is-resizing");
  });

  it("doesn't animate a re-render with the same key", () => {
    const { rerender } = render(<Box showId="a" w={200} />);
    rerender(<Box showId="a" w={400} />);
    expect(animate).not.toHaveBeenCalled();
  });

  it("doesn't animate a key change that keeps the size", () => {
    const { rerender } = render(<Box showId="a" w={200} />);
    rerender(<Box showId="b" w={200} />);
    expect(animate).not.toHaveBeenCalled();
  });
});
