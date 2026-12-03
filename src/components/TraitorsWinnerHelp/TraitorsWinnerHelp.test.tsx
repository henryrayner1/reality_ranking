import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import TraitorsWinnerHelp from "./TraitorsWinnerHelp";

describe("TraitorsWinnerHelp", () => {
  beforeEach(() => localStorage.clear());

  it("starts open", () => {
    const { container } = render(<TraitorsWinnerHelp />);
    expect(container.querySelector("details")).toHaveAttribute("open");
    expect(screen.getByText(/Rank each team in its own card/)).toBeInTheDocument();
  });

  it("remembers being collapsed", async () => {
    const user = userEvent.setup();
    const { container, unmount } = render(<TraitorsWinnerHelp />);
    await user.click(screen.getByText("How Winner rankings work on The Traitors"));
    expect(container.querySelector("details")).not.toHaveAttribute("open");
    unmount();
    const again = render(<TraitorsWinnerHelp />);
    expect(again.container.querySelector("details")).not.toHaveAttribute("open");
  });
});
